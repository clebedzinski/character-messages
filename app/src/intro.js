// A character's introduction: the opening exchange a new chat with them
// starts with, as texts from them and from you, in order:
// [{ from: 'them' | 'me', text }]. Older characters only have `greeting`,
// one opening text from them; it reads as a one-line introduction.
// `greeting` is kept in step (the first thing they say) because character
// cards, share links and voice previews still use it.

export const INTRO_MAX_LINES = 12

const clean = (l) => ({ from: l?.from === 'me' ? 'me' : 'them', text: String(l?.text ?? '') })

// The lines as they are being edited (empty ones included).
export function introDraft(c) {
  if (Array.isArray(c?.intro)) return c.intro.map(clean)
  return c?.greeting ? [{ from: 'them', text: c.greeting }] : []
}

// The lines a new chat starts with.
export function introLines(c) {
  const lines = introDraft(c)
    .map((l) => ({ ...l, text: l.text.trim() }))
    .filter((l) => l.text)
  if (!lines.length && c?.greeting?.trim() && !Array.isArray(c?.intro)) return [{ from: 'them', text: c.greeting.trim() }]
  return lines
}

// What to save when the introduction changes.
export function introPatch(lines) {
  const intro = lines.slice(0, INTRO_MAX_LINES).map(clean)
  return { intro, greeting: intro.find((l) => l.from === 'them' && l.text.trim())?.text.trim() ?? '' }
}

// An introduction from an AI answer or another app: an array of
// { from, text } (or plain strings, which are theirs), or one string.
export function readIntro(raw, fallback = '') {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' && raw.trim() ? [raw] : []
  const lines = list
    .map((l) =>
      typeof l === 'string'
        ? { from: 'them', text: l }
        : { from: /^(me|user|you|i)$/i.test(String(l?.from ?? l?.sender ?? l?.role ?? '').trim()) ? 'me' : 'them', text: String(l?.text ?? l?.message ?? '') },
    )
    .map((l) => ({ ...l, text: l.text.trim().slice(0, 2000) }))
    .filter((l) => l.text)
    .slice(0, INTRO_MAX_LINES)
  if (lines.length) return introPatch(lines)
  return fallback?.trim() ? introPatch([{ from: 'them', text: fallback.trim() }]) : { intro: [], greeting: '' }
}

// {{user}} and {{char}}, the placeholders character cards from other apps use.
export function fillNames(text, userName, charName) {
  return String(text)
    .replace(/\{\{\s*user\s*\}\}|<user>/gi, userName || 'you')
    .replace(/\{\{\s*char\s*\}\}|<bot>|<char>/gi, charName || '')
}

// Packs an introduction into a short string for share links: one line each,
// starting "<" for theirs and ">" for yours.
export function packIntro(lines) {
  return lines.map((l) => `${l.from === 'me' ? '>' : '<'}${l.text.replace(/\s*\n\s*/g, ' ')}`).join('\n')
}
export function unpackIntro(s) {
  return String(s ?? '')
    .split('\n')
    .map((ln) => ({ from: ln.startsWith('>') ? 'me' : 'them', text: ln.replace(/^[<>]/, '') }))
}
