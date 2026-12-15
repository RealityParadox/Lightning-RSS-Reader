/* Service worker: only used for push notifications (no offline cache, no fetch handler). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

let last = 0;
self.addEventListener('push', e => e.waitUntil((async () => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch {}
  /* the app is on screen: it keeps the badge and the list up to date itself, no notification */
  const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (cs.some(c => c.visibilityState == 'visible')) return;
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
   Kept in a cache, because the service worker is stopped between events. { apps: client ids, phoneApp: last used on a
   phone as the installed app } */
const KEY = 'windows';
const readState = async () => {
  try { const r = await (await caches.open('state')).match(KEY); if (r) return await r.json(); } catch {}
  return { apps: [], phoneApp: false };
};
let queue = Promise.resolve();
self.addEventListener('message', e => {
  if (!e.data || e.data.type != 'window' || !e.source) return;
  const id = e.source.id, { app, touch } = e.data;
  queue = queue.then(async () => {
    const s = await readState(), live = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).map(c => c.id);
    s.apps = s.apps.filter(x => x != id && live.includes(x));
    if (app) s.apps.push(id);
    s.phoneApp = !!(app && touch);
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
       app; on a computer it would open one more tab, so use the existing one */
    const c = app || (s.phoneApp ? null : cs[0]);
    if (c) try { return await c.focus(); } catch {}
    return self.clients.openWindow(e.notification.data && e.notification.data.url || './');
  })());
});
