// Receives what other apps share to Wasl. The files never leave the device here:
// they wait in a cache until the page picks them up (src/lib/shared.ts).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/share') return;
  event.respondWith((async () => {
    const form = await request.formData();
    await caches.delete('wasl-shared');
    const cache = await caches.open('wasl-shared');
    const files = form.getAll('files').filter(file => file instanceof File);
    await Promise.all(files.map((file, i) => cache.put(`/shared/${i}`, new Response(file, {
      headers: { 'Content-Type': file.type, 'X-Name': encodeURIComponent(file.name) },
    }))));
    // Apps disagree on which field holds a link, and some repeat it.
    const parts = ['text', 'url'].map(key => form.get(key)).filter(Boolean);
    const text = [...new Set(parts)].join('\n') || (files.length ? '' : form.get('title') ?? '');
    if (text) await cache.put('/shared/text', new Response(text));
    return Response.redirect('/?shared', 303);
  })());
});

// Tapping a notification returns to the page that sent it.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window' });
    const page = pages.find(p => p.url === event.notification.data) ?? pages[0];
    if (page) await page.focus();
    else await self.clients.openWindow('/');
  })());
});
