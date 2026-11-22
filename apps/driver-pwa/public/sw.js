const cacheName = 'shramik-driver-v1'
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName)
  const index = await fetch('/', {cache:'reload'})
  if (!index.ok) throw new Error('Unable to cache the application shell')
  const html = await index.clone().text()
  const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css|webmanifest))"/g)].map(match => match[1])
  await cache.addAll(['/icon.svg', ...assets])
  await cache.put('/', index)
})()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('shramik-driver-') && key !== cacheName) await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(async () => (await (await caches.open(cacheName)).match('/')) ?? Response.error()))
    return
  }
  if (!url.pathname.startsWith('/assets/')) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    const hit = await cache.match(event.request)
    if (hit) return hit
    const result = await fetch(event.request)
    if (result.ok) await cache.put(event.request, result.clone())
    return result
  })())
})
