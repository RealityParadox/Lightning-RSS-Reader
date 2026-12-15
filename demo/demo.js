/* Online demo: plays the role of FreshRSS inside the page, so that the real index.html runs without any server.
   Loaded before the app's own script (see build.sh). It answers the Google Reader API calls the app makes, from the
   sample feeds below. Everything stays in memory: reloading the page starts over (options are kept, as in the app). */
(() => {
const READ = 'user/-/state/com.google/read', STAR = 'user/-/state/com.google/starred', UNREAD = 'user/-/state/com.google/unread';
const ALL = 'user/-/state/com.google/reading-list', LBL = 'user/-/label/', DEFCAT = LBL + 'Uncategorized';
const REPO = 'https://github.com/RealityParadox/Lightning-RSS-Reader';
localStorage.auth = 'demo';      /* signed in from the start, and again after "Sign out" */
delete localStorage.pending;     /* read marks of a previous visit: the articles are new ones */

/* [key, title, category, icon letter, color] */
const FEEDS = [
  ['app', 'Lightning RSS Reader', 'Technology', '⚡', '#0b7285'],
  ['bits', 'Bits & Bolts', 'Technology', 'B', '#3b5bdb'],
  ['home', 'Tiny Homelab', 'Technology', 'H', '#7048e8'],
  ['sky', 'Night Sky Notes', 'Science', 'N', '#1c3d6e'],
  ['field', 'Field Journal', 'Science', 'F', '#2b8a3e'],
  ['fork', 'Slow Fork', 'Life', 'S', '#d9480f'],
  ['rail', 'Window Seat', 'Life', 'W', '#c2255c'],
];
/* [feed, title, picture (theme or ''), paragraphs (HTML), extra: {read, star, label}] */
const ARTICLES = [
  ['app', 'Welcome to the demo', 'waves', ['This is the real app, running with <b>made-up feeds and articles</b> instead of a FreshRSS server. Nothing you do here is sent anywhere, and reloading the page starts over.',
    '<b>On a phone</b>, swipe an article of the list right to star it or left to label it, long press it to mark it as read or unread, and pull the list down to refresh. In an article, swipe left or right to change article, and pull past the end to close it.',
    '<b>On a computer</b>, try <code>J</code> and <code>K</code> to move between articles, <code>S</code> to star, <code>M</code> for read or unread, <code>N</code> for the feeds panel and <code>/</code> to search.',
    'The gear icon opens the options: themes, fonts, toolbars, gestures, shortcuts and more. Notifications and the server backup of the options need the Docker container, so they are not available here.',
    'A new article arrives every minute or so, to give you something to refresh. Ready to use it with your own feeds? See the <a href="' + REPO + '#installation">installation guide</a>.']],
  ['bits', 'Why plain text files outlive every app', 'hills', ['Formats come and go, but a text file written forty years ago still opens today. It needs no license, no account and no converter.',
    'The trick is to keep the structure simple: one idea per file, a clear name, and a date at the top. Search tools do the rest.', '<blockquote>The best archive is the one you can read without the program that made it.</blockquote>'], { label: 'To read' }],
  ['sky', 'How to find Polaris without an app', 'night', ['Start with the Big Dipper. Take the two stars at the end of its bowl, draw a line through them, and extend it about five times their distance. The star you reach is Polaris.',
    'It is not the brightest star of the sky, far from it. What makes it special is that it barely moves: the whole northern sky seems to turn around it.']],
  ['fork', 'The case for resting your dough overnight', 'sun', ['Time does much of the work that kneading does. Left in the fridge overnight, a wet dough develops its gluten by itself and gains a deeper flavor.',
    '<ul><li>500 g of flour</li><li>375 g of water</li><li>10 g of salt</li><li>2 g of dry yeast</li></ul>', 'Mix, cover, wait 12 to 18 hours in the fridge, shape, let it rise again, then bake in a very hot oven.'], { label: 'Recipes' }],
  ['home', 'Label your cables today, thank yourself later', 'circuit', ['Every cable is obvious on the day you plug it in. Two years later, behind a dusty shelf, none of them is.',
    'A strip of tape at each end with the same number is enough. Keep the list of numbers next to the rack, on paper.']],
  ['field', 'What a hedgerow does for a field', 'forest', ['A hedge slows the wind, holds the soil in place and shelters the insects and birds that feed on pests. It also keeps some moisture in the ground around it.',
    'The older the hedge, the more species it tends to hold. Cutting it every two or three years instead of every year leaves more flowers and berries.']],
  ['rail', 'Crossing the mountains at walking pace', 'hills', ['The slow train stops everywhere, and that is the point. Between two tunnels, the valley opens for a few seconds, then closes again.',
    'Sit on the side facing the valley, bring something to eat, and leave the headphones in the bag for the first hour.'], { star: true }],
  ['bits', 'Regular expressions: five patterns worth knowing', 'circuit', ['You rarely need more than a handful of patterns. These five cover most everyday searches:',
    '<pre>^\\s*$         empty lines\n\\bword\\b      a whole word\n\\d{4}-\\d{2}   a year and a month\n[^,]+         everything up to a comma\n(.+)\\n\\1      a repeated line</pre>', 'Test them on a copy first. A pattern that matches too much is harder to notice than one that matches nothing.']],
  ['sky', 'Why the Moon looks larger near the horizon', 'moon', ['Hold a coin at arm’s length and compare: the Moon has the same size at the horizon and high in the sky. The difference is in our head.',
    'Near the horizon we see it next to trees and houses, and our brain treats it as a distant, therefore large, object. High up, it has nothing to be compared with.']],
  ['home', 'A backup you never restored is only a hope', '', ['Backups fail quietly: a full disk, a changed password, a folder that was never included. The only way to know is to restore something.',
    'Pick one file at random each month and bring it back. It takes five minutes, and it finds most problems long before you need the backup for real.'], { label: 'To read' }],
  ['fork', 'Five uses for stale bread', 'sun', ['Stale bread is an ingredient, not waste. Toast it into croutons, blend it into breadcrumbs, or soak it in milk and eggs for a sweet breakfast.',
    'It also thickens soups, and cut into cubes with ripe tomatoes, olive oil and basil, it makes a fine summer salad.'], { label: 'Recipes' }],
  ['field', 'Reading animal tracks after the first snow', 'snow', ['Fresh snow is a logbook. Look first at the pattern, then at the prints: a fox leaves an almost straight line, a hare groups its long hind feet in front of its small front ones.',
    'Go early. By noon the sun has enlarged the prints, and a cat becomes a lynx.']],
  ['bits', 'The quiet return of the RSS feed', 'waves', ['No algorithm, no account, no endless scroll: a feed is a list of what was published, in the order it was published. When you have read it, you are done.',
    'That last part may be the most valuable one. A list with an end gives you your time back.'], { star: true }],
  ['rail', 'Packing for a week in one small bag', '', ['Lay out everything you want to take, then put a third of it back. Choose clothes that all go together, and wear the heaviest pair of shoes.',
    'What you carry less in weight, you gain in freedom: no luggage belt, no lift to look for, no reason not to walk.']],
  ['home', 'What idle really costs: measuring a small server', 'circuit', ['A device that draws 20 watts all year uses about 175 kWh. Multiply by your price per kWh, and you know what it costs you to keep it running.',
    '<table><tr><th>Idle power</th><th>Per year</th></tr><tr><td>5 W</td><td>44 kWh</td></tr><tr><td>20 W</td><td>175 kWh</td></tr><tr><td>60 W</td><td>526 kWh</td></tr></table>', 'A plug-in power meter is cheap and often surprising.']],
  ['sky', 'Shooting stars: when and where to look', 'night', ['Meteor showers come back every year at the same dates, when the Earth crosses the same trails of dust. The Perseids in August and the Geminids in December are among the richest.',
    'Choose a dark place, lie down, and give your eyes twenty minutes to adapt. No telescope: you want to see as much sky as possible.']],
  ['field', 'A pond the size of a washbasin', 'water', ['Even a very small pond brings life to a garden. Sink a watertight basin in the ground, add stones so that animals can climb out, fill it with rainwater and wait.',
    'Insects often find it within days. Do not add fish: they eat everything else.']],
  ['fork', 'Salt early, taste often', '', ['Salt added at the start has time to spread through the food; salt added at the end stays on the surface. Both have their place, and tasting tells you which one is missing.',
    'If a dish still tastes flat once it is salted enough, try a few drops of lemon juice.'], { read: true }],
  ['bits', 'Keyboard shortcuts are a kindness to your wrists', '', ['Learn one shortcut a week, and use it until you stop thinking about it. After a few months, your hand hardly leaves the keyboard.'], { read: true }],
  ['rail', 'Night trains, and how to sleep in them', 'night', ['Take the middle of the carriage, away from the doors and the wheels. Earplugs, a scarf over the eyes, and water within reach.',
    'You fall asleep in one city and wake up in another, with breakfast passing by the window.'], { read: true, star: true }],
  ['field', 'Why leaves change color', 'forest', ['In autumn, trees stop renewing their chlorophyll. As the green fades, the yellow and orange pigments that were there all along become visible.',
    'Reds are different: many trees produce them in autumn, most of all when days are sunny and nights are cool.'], { read: true }],
  ['home', 'One service, one folder', '', ['Keep each service in its own folder, with its configuration and its data side by side. Moving it to another machine becomes a copy, and removing it becomes a deletion.'], { read: true }],
  ['sky', 'Saturn’s rings are thinner than you think', 'moon', ['The main rings span some 280,000 kilometers, yet in most places they are only tens of meters thick. At the scale of a sheet of paper, the sheet would have to be kilometers wide.'], { read: true }],
];
/* articles arriving one by one while the demo is open */
const LATER = [
  ['fork', 'Soup is better the next day', 'sun', ['Overnight, the flavors spread and settle. Make twice as much as you need, and tomorrow’s dinner is already the better one.']],
  ['bits', 'Name your files for the person you will be in a year', 'waves', ['Start with the date, year first, then what it is, then the version. Sorting by name becomes sorting by time.']],
  ['sky', 'Venus, the star that is not a star', 'night', ['Very bright, low in the west after sunset or in the east before sunrise, and it does not twinkle: you are looking at Venus.']],
  ['field', 'The birds that stay for the winter', 'snow', ['Robins, tits and wrens spend the cold months here. A little water that is not frozen helps them as much as seeds do.']],
  ['rail', 'The small pleasure of a paper map', 'hills', ['A screen shows where you are. A map shows everything you could reach from there.']],
  ['home', 'Write down what you changed', 'circuit', ['One line per change, with the date. When something breaks, the answer is nearly always in the last three lines.']],
];

/* pictures: small drawings made here, so the demo loads nothing from other sites */
const blob = svg => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
const SKY = { hills: ['#ffd8a8', '#74c0fc'], night: ['#1b2a52', '#0a1024'], sun: ['#ffe8cc', '#ffa94d'], circuit: ['#12343b', '#0b7285'], forest: ['#d3f9d8', '#69db7c'],
  moon: ['#2b3a67', '#131a33'], snow: ['#e7f5ff', '#a5d8ff'], water: ['#c5f6fa', '#3bc9db'], waves: ['#15aabf', '#0b4f6c'] };
function picture(kind, n) {
  let s = n * 7919 + 17;
  const rnd = (a, b) => { s = (s * 16807) % 2147483647; return Math.round(a + (b - a) * s / 2147483647) };
  const ridge = (y, h, c) => { let d = 'M0 450V' + y; for (let x = 0; x <= 800; x += 100) d += ' L' + x + ' ' + rnd(y - h, y + h); return '<path d="' + d + ' V450Z" fill="' + c + '"/>' };
  const stars = () => Array.from({ length: 70 }, () => '<circle cx="' + rnd(0, 800) + '" cy="' + rnd(0, 330) + '" r="' + rnd(1, 3) + '" fill="#fff" opacity=".8"/>').join('');
  const trees = c => Array.from({ length: 16 }, (_, i) => { const x = i * 54 + rnd(-12, 12), h = rnd(110, 230); return '<path d="M' + x + ' ' + (430 - h) + 'l42 ' + h + 'h-84z" fill="' + c + '"/>' }).join('');
  const art = {
    hills: () => '<circle cx="' + rnd(150, 650) + '" cy="130" r="48" fill="#fff3bf"/>' + ridge(250, 60, '#748ffc') + ridge(320, 40, '#4263eb') + ridge(390, 25, '#2b3f8c'),
    night: () => stars() + ridge(370, 35, '#060a17'),
    sun: () => '<circle cx="400" cy="235" r="120" fill="#fff"/><circle cx="400" cy="235" r="95" fill="#f76707"/><circle cx="' + rnd(360, 440) + '" cy="215" r="34" fill="#ffd43b"/>',
    circuit: () => Array.from({ length: 11 }, (_, i) => { const y = 30 + i * 39, x = rnd(150, 600); return '<path d="M0 ' + y + 'H' + x + 'l30 24H800" fill="none" stroke="#4cc9d8" stroke-width="4" opacity=".6"/><circle cx="' + x + '" cy="' + y + '" r="9" fill="#ffd43b"/>' }).join(''),
    forest: () => trees('#2b8a3e') + ridge(420, 10, '#1b5e2a'),
    moon: () => stars() + '<circle cx="' + rnd(300, 500) + '" cy="210" r="115" fill="#f1f3f5"/><circle cx="395" cy="180" r="18" fill="#ced4da"/><circle cx="430" cy="245" r="26" fill="#ced4da"/>',
    snow: () => trees('#5c7cfa') + ridge(400, 20, '#fff'),
    water: () => [270, 320, 370, 420].map((y, i) => ridge(y, 12, ['#22b8cf', '#1098ad', '#0c8599', '#0b7285'][i])).join(''),
    waves: () => [90, 170, 250, 330].map(r => '<circle cx="120" cy="400" r="' + r + '" fill="none" stroke="#fff" stroke-width="26" opacity=".55"/>').join('') + '<circle cx="120" cy="400" r="34" fill="#ffd43b"/>',
  }[kind]();
  const [a, b] = SKY[kind];
  return blob('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><linearGradient id="g" x2="0" y2="1"><stop stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient><rect width="800" height="450" fill="url(#g)"/>' + art + '</svg>');
}
const icon = (l, c) => blob('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="' + c + '"/><text x="32" y="45" font-size="36" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="#fff">' + l + '</text></svg>');

const feeds = FEEDS.map(([k, title, cat, l, c]) => ({ id: 'feed/' + k, title, cat: LBL + cat, url: 'https://example.com/' + k + '/feed.xml', htmlUrl: k == 'app' ? REPO : 'https://example.com/' + k, iconUrl: icon(l, c) }));
const tags = new Set([LBL + 'To read', LBL + 'Recipes']);
const items = [];
function add([k, title, pic, body, x = {}], time) {
  const n = items.length, id = BigInt(Math.floor(time / 1000)) * 1000000n + BigInt(n);
  const tagsOf = new Set(); if (x.read) tagsOf.add(READ); if (x.star) tagsOf.add(STAR); if (x.label) tagsOf.add(LBL + x.label);
  items.push({ id, feed: 'feed/' + k, title, time, tags: tagsOf, url: k == 'app' ? REPO : 'https://example.com/' + k + '/' + n,
    html: (pic ? '<p><img src="' + picture(pic, n + 1) + '" alt="" width="800" height="450"></p>' : '') + body.map(p => /^<(ul|pre|table|blockquote)/.test(p) ? p : '<p>' + p + '</p>').join('\n') });
}
const t0 = Date.now();
ARTICLES.forEach((a, i) => add(a, t0 - 120000 - i * 47 * 60000 - (i % 3) * 11 * 60000));
let later = 0;
function arrivals() { while (later < LATER.length && Date.now() - t0 > (later + 1) * 60000) { add(LATER[later], t0 + (later + 1) * 60000); later++ } }

const feedOf = it => feeds.find(f => f.id == it.feed);
const inStream = (it, s) => { const f = feedOf(it); return !!f && (s == ALL || s == it.feed || s == f.cat || it.tags.has(s)) };
const num = x => { const t = x.replace(/^.*\//, ''); return BigInt(/^[0-9a-f]{16}$/i.test(t) ? '0x' + t : t) };
const out = it => { const f = feedOf(it); return {
  id: 'tag:google.com,2005:reader/item/' + it.id.toString(16).padStart(16, '0'), title: it.title, published: Math.floor(it.time / 1000), crawlTimeMsec: String(it.time), timestampUsec: String(it.id),
  canonical: [{ href: it.url }], alternate: [{ href: it.url, type: 'text/html' }], origin: { streamId: f.id, title: f.title, htmlUrl: f.htmlUrl },
  categories: [ALL, f.cat, ...it.tags], summary: { content: it.html } } };
function select(s, q) {
  const xt = q.get('xt'), n = +q.get('n') || 20, from = +q.get('c') || 0;
  const l = items.filter(it => inStream(it, s) && !(xt == READ && it.tags.has(READ)) && !(xt == UNREAD && !it.tags.has(READ)));
  l.sort((a, b) => (a.id < b.id ? 1 : -1) * (q.get('r') == 'o' ? -1 : 1));
  return { l: l.slice(from, from + n), next: l.length > from + n ? String(from + n) : undefined };
}
const json = o => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } }), ok = () => new Response('OK');
const cats = () => [...new Set(feeds.map(f => f.cat))];

function answer(path, q, b) {
  arrivals();
  if (path == 'token') return new Response('demo');
  if (path == 'user-info') return json({ userId: 'demo', userName: 'demo' });
  if (path == 'tag/list') return json({ tags: [{ id: STAR }, ...cats().map(id => ({ id, type: 'folder' })), ...[...tags].map(id => ({ id, type: 'tag' }))] });
  if (path == 'subscription/list') return json({ subscriptions: feeds.map(f => ({ ...f, cat: undefined, categories: [{ id: f.cat, label: f.cat.slice(LBL.length) }] })) });
  if (path == 'unread-count') return json({ max: 1000, unreadcounts: [ALL, ...cats(), ...tags, ...feeds.map(f => f.id)].map(id => ({ id, count: items.filter(it => inStream(it, id) && !it.tags.has(READ)).length })) });
  if (path == 'stream/items/ids') return json({ itemRefs: select(q.get('s'), q).l.map(it => ({ id: String(it.id) })) });
  if (path.startsWith('stream/contents/')) {
    let s = decodeURIComponent(path.slice(16)); if (s == 'reading-list') s = ALL;
    const { l, next } = select(s, q); return json({ id: s, items: l.map(out), continuation: next });
  }
  if (!b) return null;
  const s = b.get('s');
  if (path == 'edit-tag') {
    const ids = b.getAll('i').map(num);
    for (const it of items) if (ids.includes(it.id)) {
      b.getAll('a').forEach(t => { it.tags.add(t); if (t.startsWith(LBL)) tags.add(t) });
      b.getAll('r').forEach(t => it.tags.delete(t));
    }
    return ok();
  }
  if (path == 'mark-all-as-read') { const ts = b.get('ts'); items.forEach(it => { if (inStream(it, s) && (!ts || it.id <= BigInt(ts))) it.tags.add(READ) }); return ok() }
  if (path == 'subscription/quickadd') {
    const u = b.get('quickadd'); let h; try { h = new URL(u).hostname.replace(/^www\./, '') } catch { return json({ numResults: 0, error: 'No feed found at this address' }) }
    const k = 'new' + Date.now();
    feeds.push({ id: 'feed/' + k, title: h, cat: DEFCAT, url: u, htmlUrl: u, iconUrl: icon('+', '#6b7a88') });
    add([k, 'Added in the demo: ' + h, '', ['In the demo, a feed you add only gets this sample article. With FreshRSS, the articles of the site appear here.']], Date.now());
    return json({ numResults: 1, query: u, streamId: 'feed/' + k, streamName: h });
  }
  if (path == 'subscription/edit') {
    const i = feeds.findIndex(f => f.id == s); if (i < 0) return null;
    if (b.get('ac') == 'unsubscribe') feeds.splice(i, 1);
    else { if (b.get('t')) feeds[i].title = b.get('t'); if (b.get('a')) feeds[i].cat = b.get('a') }
    return ok();
  }
  if (path == 'rename-tag') {
    const d = b.get('dest'); feeds.forEach(f => { if (f.cat == s) f.cat = d });
    if (tags.delete(s)) { tags.add(d); items.forEach(it => { if (it.tags.delete(s)) it.tags.add(d) }) }
    return ok();
  }
  if (path == 'disable-tag') { feeds.forEach(f => { if (f.cat == s) f.cat = DEFCAT }); tags.delete(s); items.forEach(it => it.tags.delete(s)); return ok() }
  return null;
}

const realFetch = window.fetch.bind(window), none = () => new Response('Not in the demo', { status: 404 });
window.fetch = async (url, o = {}) => {
  const u = new URL(url, location.href), m = u.pathname.match(/\/api\/greader\.php\/(.*)$/);
  if (m) {
    await new Promise(r => setTimeout(r, 120));   /* about what a server takes: the loading bar shows */
    if (m[1] == 'accounts/ClientLogin') return new Response('SID=demo\nAuth=demo\n');
    return answer(m[1].replace(/^reader\/api\/0\//, ''), u.searchParams, o.body ? new URLSearchParams(o.body) : null) || none();
  }
  /* container features (notifications, options on the server) */
  if (/\/(push|sync)\/[\w/]*$/.test(u.pathname)) return none();
  return realFetch(url, o);
};
})();
