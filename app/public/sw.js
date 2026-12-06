const SHELL = 'messages-shell-v19'
const AVATARS = 'messages-avatars-v1'
const baseUrl = new URL('./', self.location.href)
const base = baseUrl.pathname

function isAvatarRequest(url) {
  if (url.hostname === 'image.pollinations.ai' && url.pathname.startsWith('/prompt/') && url.searchParams.get('avatar') === '1') return true
  return url.origin === self.location.origin && url.pathname.startsWith(`${base}avatars/`) && url.pathname.endsWith('.webp')
}

async function cacheFirstAvatar(request) {
  const cache = await caches.open(AVATARS)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok) cache.put(request, response.clone()).catch(() => {})
  return response
}

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll([
    base,
    `${base}index.html`,
    `${base}manifest.webmanifest`,
    `${base}favicon.svg`,
  ]).catch(() => {})))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => key !== SHELL && key !== AVATARS && key !== 'share-inbox').map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

// Android share sheet: files and text shared into the app land in a cache
// and the Import screen picks them up.
async function receiveShare(request) {
  const form = await request.formData()
  const cache = await caches.open('share-inbox')
  let n = 0
  for (const file of form.getAll('files')) {
    if (!(file instanceof File)) continue
    await cache.put(`${base}share-inbox/${Date.now()}-${n++}`, new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-name': encodeURIComponent(file.name) } }))
  }
  const text = [form.get('title'), form.get('text'), form.get('url')].filter(Boolean).join('\n')
  if (text) await cache.put(`${base}share-inbox/${Date.now()}-${n++}`, new Response(text, { headers: { 'content-type': 'text/plain', 'x-kind': 'text' } }))
  return Response.redirect(`${base}#/import?shared=1`, 303)
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method === 'POST' && url.pathname === `${base}share-target`) {
    event.respondWith(receiveShare(event.request))
    return
  }
  if (event.request.method !== 'GET') return
  if (isAvatarRequest(url)) {
    event.respondWith(cacheFirstAvatar(event.request).catch(() => Response.error()))
    return
  }
  if (url.origin !== self.location.origin || !url.pathname.startsWith(base)) return
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone()
        caches.open(SHELL).then((cache) => cache.put(event.request, copy)).catch(() => {})
        return response
      })
      .catch(async () => (await caches.match(event.request)) || (await caches.match(`${base}index.html`)) || Response.error()),
  )
})

// Notification taps: open the chat (or mark it read) in the app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const convId = event.notification.data?.convId
  const type = event.action === 'read' ? 'mark-read' : 'open-chat'
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const client = list.find((c) => c.url.includes(base)) ?? list[0]
      if (client) {
        client.postMessage({ type, convId })
        if (type === 'open-chat') await client.focus?.()
        return
      }
      if (type === 'open-chat') await self.clients.openWindow(convId ? `${base}#/chat/${encodeURIComponent(convId)}` : `${base}#/list`)
    })(),
  )
})
