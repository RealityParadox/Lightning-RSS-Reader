// Lightning RSS Reader server. One process, zero dependencies:
// - serves the app files (WWW_DIR)
// - proxies /api/ to FreshRSS, so the browser sees the app and the API on the same origin (no CORS)
// - options backup (/sync/): two option profiles (desktop, mobile) per FreshRSS user
// - push notifier (/push/): periodically checks FreshRSS for new unread articles and sends Web Push notifications.
//   Payload encryption (RFC 8291) and VAPID (RFC 8292) are done with node:crypto.
'use strict';
const http = require('node:http'), https = require('node:https'), crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'),
  net = require('node:net'), dns = require('node:dns'), { pipeline } = require('node:stream');

const env = process.env;
const UP = (env.FRESHRSS_URL || env.FRESHRSS_UPSTREAM || '').replace(/\/+$/, '');
const PORT = +env.PORT || 3000;
const WWW = path.resolve(env.WWW_DIR || path.join(__dirname, 'www'));
const DATA = env.DATA_DIR || '/data';
const NOTIFY = !/^(0|false|no|off)$/i.test(env.NOTIFICATIONS || '');
const SUBJECT = env.VAPID_SUBJECT || 'mailto:admin@example.com';
const MIN_INTERVAL = 5, MAX_INTERVAL = 1440, MAX_SUBS = 50, TICK = 60_000;
if (!UP) { console.error('FRESHRSS_URL is not set (e.g. http://freshrss:80)'); process.exit(1); }
const upstream = new URL(UP);
const API = UP + '/api/greader.php/reader/api/0/';

const b64u = b => Buffer.from(b).toString('base64url');
const unb64u = s => Buffer.from(s, 'base64url');
const log = (...a) => console.log(new Date().toISOString(), ...a);

/* ---------- static files ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
/* Content-Security-Policy of the page: only its own inline scripts run (their hashes are computed from the file), so a script
   slipped into an article is refused by the browser even if the app's cleanup missed it. Articles load images, media and
   https players from anywhere; google-analytics: usage statistics, if accepted */
let cspTag, csp;
function pageCsp(f, etag) {
  if (cspTag == etag) return csp;
  const hashes = [...fs.readFileSync(f, 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
  csp = ["default-src 'self'", `script-src 'self' ${hashes.join(' ')}`, "style-src 'self' 'unsafe-inline'", 'img-src * data: blob:', 'media-src * data: blob:',
    'frame-src https:', "connect-src 'self' https://region1.google-analytics.com", "object-src 'none'", "base-uri 'none'", "form-action 'self'"].join('; ');
  cspTag = etag;
  return csp;
}
function serveStatic(q, res) {
  if (q.method != 'GET' && q.method != 'HEAD') { res.writeHead(405); return res.end(); }
  let p;
  try { p = decodeURIComponent(q.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (p.includes('\0')) { res.writeHead(400); return res.end(); }   /* fs.stat() throws on it */
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(WWW, path.normalize(p));
  if (!f.startsWith(WWW + path.sep) || /[\\/]\./.test(p)) { res.writeHead(404); return res.end(); }
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    /* always revalidate (stale app files were a problem in the past); the ETag keeps it cheap */
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const h = { ETag: etag, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    if (f.endsWith('.html')) try { h['Content-Security-Policy'] = pageCsp(f, etag); } catch (e) { log('page not readable:', e.message); res.writeHead(500); return res.end(); }
    if (q.headers['if-none-match'] == etag) { res.writeHead(304, h); return res.end(); }
    res.writeHead(200, { ...h, 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size });
    if (q.method == 'HEAD') return res.end();
    pipeline(fs.createReadStream(f), res, () => {});
  });
}

/* ---------- FreshRSS API proxy ---------- */
const HOP = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer'];
/* only the API the app uses: no other FreshRSS page through the reader's address, which may be more exposed than FreshRSS.
   '..' would leave the folder once FreshRSS's web server resolves it (a label name in the path may contain %2F) */
function apiPath(url) {
  let p;
  try { p = decodeURIComponent(url.split('?')[0]); } catch { return false; }
  return /^\/api\/greader\.php(\/|$)/.test(p) && !/[\0\\]/.test(p) && !p.split('/').some(x => x == '..' || x == '.');
}
function proxy(q, res) {
  if (!apiPath(q.url)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
  const h = { ...q.headers };
  HOP.forEach(k => delete h[k]);
  h.host = upstream.host;
  h['x-forwarded-for'] = (h['x-forwarded-for'] ? h['x-forwarded-for'] + ', ' : '') + q.socket.remoteAddress;
  h['x-forwarded-proto'] = h['x-forwarded-proto'] || 'https';
  const r = (upstream.protocol == 'https:' ? https : http).request({
    protocol: upstream.protocol, hostname: upstream.hostname, port: upstream.port, method: q.method,
    path: upstream.pathname.replace(/\/+$/, '') + q.url, headers: h, timeout: 60_000,
  }, up => {
    const rh = { ...up.headers }; HOP.forEach(k => delete rh[k]);
    /* API answers are data: never a page running on the app's address */
    rh['x-content-type-options'] = 'nosniff'; rh['content-security-policy'] = "default-src 'none'; sandbox";
    res.writeHead(up.statusCode, rh); pipeline(up, res, () => {});
  });
  r.on('timeout', () => r.destroy(new Error('timeout')));
  r.on('error', e => { log('proxy error:', e.message); if (res.headersSent) return res.destroy(); res.writeHead(502); res.end(); });
  res.on('close', () => r.destroy());   /* the browser gave up */
  q.pipe(r);
}

/* ---------- push notifier ---------- */
const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const writeJson = (f, v) => { fs.writeFileSync(f + '.tmp', JSON.stringify(v), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); };
let vapid, vapidKey, subs = {}, active = false;
/* one notifier per data folder: two containers sharing it (e.g. a second install pointing to the same appdata folder)
   overwrote each other's subscriptions and sent every notification twice. The instance holding a fresh lock
   (its hostname = container id, refreshed every minute) runs; another one leaves notifications alone and takes over
   (reloading the subscriptions) once the lock is stale */
const LOCK = DATA + '/notifier.lock', ME = os.hostname();
let warned = false;
function lockOk() {
  const l = readJson(LOCK, null), now = Date.now();
  if (l && l.host != ME && now - l.t < 3 * TICK) {
    if (active || !warned) log(`another instance (${l.host}) uses ${DATA}: notifications paused here. Give each container its own data folder`);
    active = false; warned = true; return false;
  }
  if (!active) { if (warned) { subs = readJson(SUBS, {}); log('taking over the notifications'); } active = true; warned = false; }
  writeJson(LOCK, { host: ME, t: now });
  return true;
}
const SUBS = DATA + '/subscriptions.json';
const save = () => writeJson(SUBS, subs);

if (NOTIFY) {
  fs.mkdirSync(DATA, { recursive: true });
  /* VAPID key pair, generated on first start and kept in the data volume */
  vapid = readJson(DATA + '/vapid.json', null);
  if (!vapid) {
    const jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    vapid = { jwk, pub: b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)])) };
    writeJson(DATA + '/vapid.json', vapid);
    log('generated VAPID keys');
  }
  vapidKey = crypto.createPrivateKey({ key: vapid.jwk, format: 'jwk' });
  /* subscriptions, keyed by push endpoint:
     { sub:{endpoint,keys}, auth, interval (min), next (ms), max (newest article id seen),
       seen (newest article id when the app was last opened), bad } */
  subs = readJson(SUBS, {});
  lockOk();
  setInterval(tick, TICK);
  /* docker stop: release the data folder at once, so a recreated container (update) takes over without waiting */
  process.on('SIGTERM', () => { try { if (active) fs.unlinkSync(LOCK); } catch {} process.exit(0); });
}

function vapidAuth(endpoint) {
  const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const c = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT }));
  const sig = crypto.sign('sha256', Buffer.from(h + '.' + c), { key: vapidKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${h}.${c}.${b64u(sig)}, k=${vapid.pub}`;
}
const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));
/* aes128gcm content encoding, single record (RFC 8188 + RFC 8291) */
function encrypt(keys, text) {
  const ua = unb64u(keys.p256dh), secret = unb64u(keys.auth);
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const as = ecdh.getPublicKey(), shared = ecdh.computeSecret(ua);
  const ikm = hkdf(shared, secret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const salt = crypto.randomBytes(16);
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const ci = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([ci.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), ci.final(), ci.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head, 0); head.writeUInt32BE(4096, 16); head[20] = as.length;
  return Buffer.concat([head, as, body]);
}
/* Urgency high: Android delivers it at once, also in Doze (normal priority messages wait for a maintenance window,
   sometimes for hours). Every push shows a notification (unless the app is on screen), as high priority requires */
/* subscriptions give the address to call: public servers only, not this machine or its network */
const PRIVATE = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) PRIVATE.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVATE.addSubnet(a, n, 'ipv6');
async function publicHost(url) {
  const l = await dns.promises.lookup(new URL(url).hostname.replace(/^\[|\]$/g, ''), { all: true });
  return l.length > 0 && l.every(({ address, family }) => {
    const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (/^::ffff:/i.test(address) && !v4) return false;
    return !PRIVATE.check(v4 ? v4[1] : address, v4 || family == 4 ? 'ipv4' : 'ipv6');
  });
}
async function push(sub, msg) {
  if (!(await publicHost(sub.endpoint))) throw new Error('push address not allowed');
  const r = await fetch(sub.endpoint, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(30_000),
    /* Topic: the push service keeps only the latest message not delivered yet (browser closed, device offline), instead of
     delivering a whole night of pushes at once when the browser starts (dozens of notifications in a burst crashed Vivaldi) */
    headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high', Topic: 'unread', Authorization: vapidAuth(sub.endpoint) },
    body: encrypt(sub.keys, JSON.stringify(msg)),
  });
  return r.status;
}

const fresh = (auth, p, body) => fetch(API + p, { method: body ? 'POST' : 'GET', body, headers: { Authorization: 'GoogleLogin auth=' + auth }, signal: AbortSignal.timeout(30_000) });
const idNum = x => { try { return BigInt(String(x).includes('/') ? '0x' + String(x).replace(/^.*\//, '') : x); } catch { return 0n; } };

/* notification title per app language (sent by the app when it subscribes): new articles, total unread */
const TEXTS = {
  en: (n, u) => `${n} new article${n > 1 ? 's' : ''} · ${u} unread`,
  fr: (n, u) => `${n} ${n > 1 ? 'nouveaux articles' : 'nouvel article'} · ${u} non lu${u == '1' ? '' : 's'}`,
};
const textFor = lang => (Object.hasOwn(TEXTS, lang || '') ? TEXTS[lang] : TEXTS.en);

async function check(endpoint, s) {
  const r = await fresh(s.auth, 'stream/items/ids?output=json&n=1000&s=user/-/state/com.google/reading-list&xt=user/-/state/com.google/read');
  if (r.status == 401 || r.status == 403) { s.bad = true; log('token rejected, waiting for the app to re-subscribe'); return; }
  if (!r.ok) { log('FreshRSS returned', r.status); return; }
  const ids = ((await r.json()).itemRefs || []).map(x => x.id);
  const max = ids.reduce((m, i) => { const n = idNum(i); return n > m ? n : m; }, 0n);
  /* FreshRSS ids grow with insertion time: "new" = newer than anything seen before (first check only sets the baseline) */
  const prev = s.max ? BigInt(s.max) : null;
  if (prev == null || max > prev) s.max = String(max);
  if (prev == null) return;
  if (!ids.some(i => idNum(i) > prev)) return;
  /* new = still unread and newer than what the app showed when last opened: never more than the unread articles
     (counting additions since then included articles read elsewhere, and grew to hundreds overnight) */
  if (!s.seen) s.seen = String(prev);
  const seen = BigInt(s.seen), added = ids.filter(i => idNum(i) > seen).sort((a, b) => (idNum(b) > idNum(a) ? 1 : -1));
  delete s.acc;

  let titles = [];
  try {
    const q = new URLSearchParams(); added.slice(0, 5).forEach(i => q.append('i', i));
    const c = await fresh(s.auth, 'stream/items/contents?output=json', q);
    if (c.ok) titles = ((await c.json()).items || []).map(it => ((it.origin && it.origin.title) ? it.origin.title + ': ' : '') + (it.title || '')).map(t => t.slice(0, 140));
  } catch {}
  /* n = new since the app was last opened; the title also gives the total unread, which is what the app will show */
  const n = added.length, u = ids.length >= 1000 ? '1000+' : String(ids.length);
  const st = await push(s.sub, { title: textFor(s.lang)(n, u), body: titles.join('\n'), unread: ids.length });
  log('push:', n, 'new,', u, 'unread, push service', st);
  if (st == 404 || st == 410) { delete subs[endpoint]; log('subscription expired, removed'); }
  else if (st >= 400) log('push service returned', st);
}

let running = false;
async function tick() {
  if (running || !lockOk()) return;
  running = true;
  try {
    const now = Date.now();
    for (const [e, s] of Object.entries(subs)) {
      if (s.bad || now < (s.next || 0)) continue;
      s.next = now + s.interval * 60_000;
      try { await check(e, s); } catch (err) { log('check failed:', err.message); }
    }
    save();
  } catch (err) { log('tick failed:', err.message); } finally { running = false; }
}

function readBody(q) {
  return new Promise((ok, ko) => {
    let d = '';
    q.on('data', c => { d += c; if (d.length > 16384) { ko(new Error('too large')); q.destroy(); } });
    q.on('end', () => { try { const v = d ? JSON.parse(d) : {}; ok(v && typeof v == 'object' ? v : {}); } catch (e) { ko(e); } });
    q.on('error', ko);
  });
}
const clicks = new Map();   /* endpoint -> time of the last notification tap */
async function pushApi(q, res) {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj || {})); };
  if (!NOTIFY) return send(404, { error: 'notifications disabled' });
  try {
    const p = q.url.split('?')[0].replace(/^\/push/, '');
    if (q.method == 'GET' && p == '/key') return send(200, { key: vapid.pub });
    if (q.method != 'POST') return send(404);
    if (!active) return send(503, { error: 'another instance handles the notifications' });
    const b = await readBody(q);
    if (p == '/subscribe') {
      const { sub, auth, interval, lang } = b;
      if (!sub || typeof sub.endpoint != 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || typeof sub.keys.p256dh != 'string' || typeof sub.keys.auth != 'string' || typeof auth != 'string') return send(400);
      /* only accept subscriptions carrying a valid FreshRSS token */
      if (!(await fresh(auth, 'user-info?output=json')).ok) return send(401);
      if (!(await publicHost(sub.endpoint).catch(() => false))) return send(400, { error: 'push address not allowed' });
      const old = subs[sub.endpoint];
      if (!old && Object.keys(subs).length >= MAX_SUBS) return send(429);
      const iv = Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, Math.round(+interval) || 10));
      const same = old && old.auth == auth;
      subs[sub.endpoint] = {
        ...(same ? old : {}),
        sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
        auth, interval: iv, lang: Object.hasOwn(TEXTS, String(lang)) ? String(lang) : 'en', bad: false,
        next: same ? Math.min(old.next || 0, Date.now() + iv * 60_000) : Date.now(),
      };
      save(); if (!old) log('new subscription, every', iv, 'min');
      return send(200);
    }
    if (p == '/unsubscribe') { if (Object.hasOwn(subs, b.endpoint)) { delete subs[b.endpoint]; save(); log('subscription removed'); } return send(200); }
    /* notification taps, logged to find out when one opens a browser tab instead of the installed app: what sw.js chose,
       then what the page that came on screen says it is */
    if (p == '/click') {
      if (Object.hasOwn(subs, b.endpoint)) {
        clicks.set(b.endpoint, Date.now());
        log('tap:', ['app window', 'tab', 'new window'].includes(b.how) ? b.how : '?', 'chosen,', Math.round(+b.windows) || 0, 'open, device', String(b.endpoint).slice(-6));
      }
      return send(200);
    }
    if (p == '/seen') {
      if (clicks.has(b.endpoint) && typeof b.app == 'boolean') {
        if (Date.now() - clicks.get(b.endpoint) < 30_000) log('tap: opened', b.app ? 'the app,' : 'a browser tab,', 'device', String(b.endpoint).slice(-6));
        clicks.delete(b.endpoint);
      }
      const s = subs[b.endpoint]; if (s && s.max && s.seen != s.max) { s.seen = s.max; save(); } return send(200);
    }
    send(404);
  } catch (e) { log('request failed:', e.message); if (!res.headersSent) send(500, { error: 'server error' }); }
}

/* ---------- options backup ----------
   GET /sync/opts -> { desktop: {opts, lw, saved}, mobile: {...} } for the FreshRSS user owning the token;
   PUT /sync/opts/<desktop|mobile> with {opts, lw}. The token (same Authorization header as the API) is checked
   against FreshRSS user-info, which also gives the user name; results are cached for a few minutes.
   Stored in /data/options.json, keyed by a hash of the user name */
const OPTS = DATA + '/options.json', PROFILES = ['desktop', 'mobile'], who = new Map();
async function syncUser(q) {
  const m = /^GoogleLogin auth=(\S+)$/.exec(q.headers.authorization || '');
  if (!m) return null;
  const c = who.get(m[1]);
  if (c && c.until > Date.now()) return c.user;
  const r = await fresh(m[1], 'user-info?output=json');
  if (!r.ok) return null;
  const name = (await r.json()).userName;
  if (!name) return null;
  const user = crypto.createHash('sha256').update(String(name)).digest('hex');
  if (who.size > 100) who.clear();
  who.set(m[1], { user, until: Date.now() + 10 * 60_000 });
  return user;
}
async function syncApi(q, res) {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj || {})); };
  try {
    const p = q.url.split('?')[0].replace(/^\/sync/, ''), user = await syncUser(q);
    if (!user) return send(401);
    const all = readJson(OPTS, {});
    if (q.method == 'GET' && p == '/opts') return send(200, all[user] || {});
    const m = /^\/opts\/(\w+)$/.exec(p);
    if (q.method == 'PUT' && m && PROFILES.includes(m[1])) {
      const b = await readBody(q);
      if (!b.opts || typeof b.opts != 'object' || Array.isArray(b.opts)) return send(400);
      all[user] = { ...all[user], [m[1]]: { opts: b.opts, lw: +b.lw || undefined, saved: Date.now() } };
      fs.mkdirSync(DATA, { recursive: true });
      writeJson(OPTS, all);
      log('options saved:', m[1], 'profile');
      return send(200, all[user][m[1]]);
    }
    send(404);
  } catch (e) { log('request failed:', e.message); if (!res.headersSent) send(500, { error: 'server error' }); }
}

/* ---------- routing ---------- */
const route = (q, res) => {
  if (q.url == '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (q.url.startsWith('/api/')) return proxy(q, res);
  if (q.url.startsWith('/push/')) return pushApi(q, res);
  if (q.url.startsWith('/sync/')) return syncApi(q, res);
  serveStatic(q, res);
};
/* an unexpected request must not stop the server */
http.createServer((q, res) => {
  try { route(q, res); } catch (e) { log('request failed:', e.message); if (res.headersSent) return res.destroy(); res.writeHead(400); res.end(); }
}).listen(PORT, () => log(`listening on ${PORT}, FreshRSS at ${UP}, notifications ${NOTIFY ? 'on' : 'off'}`));
