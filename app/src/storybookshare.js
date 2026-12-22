// A character's Storybook is shared across every chat history with them.

const HIDDEN = new Set(['wallpaper', 'comic-panel', 'comic'])

export function relatedConversationIds(conv, conversations = []) {
  const members = new Set(conv?.characterIds ?? [])
  const ids = new Set(conv?.id ? [conv.id] : [])
  for (const c of conversations) {
    if ((c.characterIds ?? []).some((id) => members.has(id))) ids.add(c.id)
  }
  return ids
}

export function storybookPhotos(images, conv, conversations = []) {
  if (!conv) return []
  const members = new Set(conv.characterIds ?? [])
  const convIds = relatedConversationIds(conv, conversations)
  return (images ?? [])
    .filter((i) => i?.src && !HIDDEN.has(i.kind))
    .filter((i) => convIds.has(i.conversationId) || (i.from && members.has(i.from)) || (i.characterId && members.has(i.characterId)))
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function sceneOf(record) {
  const raw = String(record?.caption || record?.gen?.brief || record?.prompt || record?.scene || '')
    .replace(/^(an image|a photo) of\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  return raw.slice(0, 80) || 'Untitled scene'
}
