// Unsent text per chat, kept on this phone until you send it.
const key = (convId) => `draft:${convId}`

export function readDraft(convId) {
  try {
    return localStorage.getItem(key(convId)) || ''
  } catch {
    return ''
  }
}

export function writeDraft(convId, text) {
  try {
    if (text && text.trim()) localStorage.setItem(key(convId), text)
    else localStorage.removeItem(key(convId))
  } catch {}
}
