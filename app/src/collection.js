// Global Collection: a copy of every generated picture, kept even if the
// original chat picture is later deleted.

import { sceneOf } from './storybookshare.js'

export function collectionEntry(record, extra = {}) {
  if (!record) return null
  return {
    id: extra.id || record.id,
    imageId: record.id,
    characterId: extra.characterId || record.characterId || (record.from && record.from !== 'user' ? record.from : '') || '',
    conversationId: record.conversationId || '',
    prompt: record.prompt || record.gen?.prompt || '',
    scene: extra.scene || sceneOf(record),
    kind: record.kind || 'story',
    provider: record.provider || '',
    blob: record.blob,
    dataUrl: record.dataUrl,
    createdAt: record.createdAt || Date.now(),
    gen: record.gen || null,
    syncAt: Date.now(),
  }
}

export function sortCollection(list, mode = 'newest') {
  const rows = [...(list ?? [])]
  if (mode === 'oldest') return rows.sort((a, b) => a.createdAt - b.createdAt)
  if (mode === 'character') return rows.sort((a, b) => String(a.characterId).localeCompare(String(b.characterId)) || b.createdAt - a.createdAt)
  if (mode === 'scene') return rows.sort((a, b) => String(a.scene).localeCompare(String(b.scene)) || b.createdAt - a.createdAt)
  if (mode === 'provider') return rows.sort((a, b) => String(a.provider).localeCompare(String(b.provider)) || b.createdAt - a.createdAt)
  if (mode === 'kind') return rows.sort((a, b) => String(a.kind).localeCompare(String(b.kind)) || b.createdAt - a.createdAt)
  return rows.sort((a, b) => b.createdAt - a.createdAt)
}

export function filterCollection(list, { characterId = '', query = '', kind = '' } = {}) {
  const q = query.trim().toLowerCase()
  return (list ?? []).filter((row) => {
    if (characterId && row.characterId !== characterId) return false
    if (kind && row.kind !== kind) return false
    if (!q) return true
    return `${row.prompt} ${row.scene} ${row.provider} ${row.kind}`.toLowerCase().includes(q)
  })
}

export function missingFromCollection(images, collection) {
  const have = new Set((collection ?? []).map((r) => r.imageId || r.id))
  return (images ?? []).filter((i) => i && !have.has(i.id) && (i.blob || i.dataUrl || i.src))
}
