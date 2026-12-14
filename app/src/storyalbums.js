// Storybook albums: membership is a list of photo ids on each album.
// "All" is every photo. "Unsorted" is photos that are in no album.

export function albumList(albums) {
  return Array.isArray(albums) ? albums : []
}

export function unsortedIds(photoIds, albums) {
  const used = new Set(albumList(albums).flatMap((a) => a.ids ?? []))
  return (photoIds ?? []).filter((id) => !used.has(id))
}

export function photosIn(photoIds, albums, view) {
  const ids = photoIds ?? []
  if (!view || view === 'all') return ids
  if (view === 'unsorted') return unsortedIds(ids, albums)
  const album = albumList(albums).find((a) => a.id === view)
  if (!album) return []
  const have = new Set(ids)
  return (album.ids ?? []).filter((id) => have.has(id))
}

function withIds(album, ids) {
  return { ...album, ids: [...new Set(ids)], updatedAt: Date.now() }
}

export function addAlbum(albums, album) {
  return [...albumList(albums), album]
}

export function renameAlbum(albums, id, name) {
  const next = String(name ?? '').trim().slice(0, 40)
  return albumList(albums).map((a) => (a.id === id ? { ...a, name: next || a.name, updatedAt: Date.now() } : a))
}

export function deleteAlbum(albums, id) {
  return albumList(albums).filter((a) => a.id !== id)
}

export function copyPhotos(albums, ids, toId) {
  const add = [...new Set(ids ?? [])]
  return albumList(albums).map((a) => (a.id === toId ? withIds(a, [...(a.ids ?? []), ...add]) : a))
}

export function movePhotos(albums, ids, toId) {
  const moving = new Set(ids ?? [])
  const cleared = albumList(albums).map((a) => withIds(a, (a.ids ?? []).filter((id) => !moving.has(id))))
  return copyPhotos(cleared, [...moving], toId)
}

export function albumNameOf(photoId, albums) {
  return albumList(albums).find((a) => (a.ids ?? []).includes(photoId))?.name || ''
}

export function sortPhotos(photos, mode = 'newest', albums = []) {
  const list = [...(photos ?? [])]
  const byTime = (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)
  if (mode === 'oldest') list.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
  else if (mode === 'character') list.sort((a, b) => String(a.who ?? a.from ?? '').localeCompare(String(b.who ?? b.from ?? '')) || byTime(a, b))
  else if (mode === 'album') {
    const name = (p) => albumNameOf(p.id, albums) || '\uffff'
    list.sort((a, b) => name(a).localeCompare(name(b)) || byTime(a, b))
  }
  else list.sort(byTime)
  return list
}

export function filenameFor(pattern, ctx) {
  const safe = (s) =>
    String(s ?? '')
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'photo'
  const map = {
    album: safe(ctx.album || 'storybook'),
    index: String(ctx.index ?? 1).padStart(2, '0'),
    n: String(ctx.index ?? 1),
    date: ctx.date || 'day',
    prompt: safe(ctx.prompt || 'photo'),
  }
  const base = String(pattern || '{album}-{index}')
    .replace(/\{(album|index|n|date|prompt)\}/g, (_, k) => map[k] ?? '')
  return safe(base) || `photo-${map.index}`
}
