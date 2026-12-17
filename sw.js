/* Service worker: only used for push notifications (no offline cache, no fetch handler). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

let last = 0;
self.addEventListener('push', e => e.waitUntil((async () => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch {}
  /* the app is in use: it keeps the badge and the list up to date itself, no notification. Same rule as inApp() in the page:
     on a computer the window must have the focus, as one left behind others can stay "visible" (always on Linux) */
  const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const phone = /Android/.test(self.navigator.userAgent);
  if (cs.some(c => c.visibilityState == 'visible' && (phone || c.focused))) return;
  /* total unread count on the installed app icon (Badging API, where supported) */
  if (typeof d.unread == 'number' && 'setAppBadge' in self.navigator) {
    try { await (d.unread ? self.navigator.setAppBadge(d.unread) : self.navigator.clearAppBadge()); } catch {}
  }
  /* several pushes in a row (e.g. queued while the browser was closed): replace the notification silently */
  const now = Date.now(), loud = now - last > 5000; last = now;
  await self.registration.showNotification(d.title || 'New articles', {
    body: d.body || '', tag: 'unread', renotify: loud, silent: !loud, icon: 'icon-192.png', data: { url: './' },
  });
})()));

/* Which windows are the installed app and which are browser tabs: only the page knows, so it says so (pushSeen()).
   Kept in a cache, because the service worker is stopped between events. { apps: client ids, phoneApp: when the
   installed app was last used on a phone, 0 = never } */
const KEY = 'windows';
const readState = async () => {
  try { const r = await (await caches.open('state')).match(KEY); if (r) return await r.json(); } catch {}
  return { apps: [], phoneApp: 0 };
};
let queue = Promise.resolve();
self.addEventListener('message', e => {
  if (!e.data || e.data.type != 'window' || !e.source) return;
  const id = e.source.id, { app, touch } = e.data;
  queue = queue.then(async () => {
    const s = await readState(), live = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).map(c => c.id);
    s.apps = s.apps.filter(x => x != id && live.includes(x));
    if (app) s.apps.push(id);
    /* only the app sets it, a tab never clears it: one notification opened in a tab by accident made all the next ones
       open that tab again */
    if (app && touch) s.phoneApp = Date.now();
    await (await caches.open('state')).put(KEY, new Response(JSON.stringify(s)));
  }).catch(() => {});
  e.waitUntil(queue);
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const s = await readState(), cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = cs.find(c => s.apps.includes(c.id));
    /* the app's window first. With only a browser tab left: on a phone where the app is installed, openWindow() starts the
       app; on a computer it would open one more tab, so use the existing one. 10 days: after that, Chromium on Android no
       longer starts an installed app that is not a WebAPK (Vivaldi), it opens a tab */
    const c = app || (Date.now() - s.phoneApp < 864e6 ? null : cs[0]);
    /* for the server's log: what the tap should open; the page then says what it is (push/seen) */
    self.registration.pushManager.getSubscription().then(p => p && fetch('push/click', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: p.endpoint, how: app ? 'app window' : c ? 'tab' : 'new window', windows: cs.length }),
    })).catch(() => {});
    if (c) try { return await c.focus(); } catch {}
    return self.clients.openWindow(e.notification.data && e.notification.data.url || './');
  })());
});
