// Screen effects (confetti, hearts, fireworks…), the words that set them off,
// and big emoji: a text that is only one to three emoji shows large.

export const EFFECTS = {
  confetti: { icon: '🎉', label: 'Confetti' },
  hearts: { icon: '❤️', label: 'Hearts' },
  fireworks: { icon: '🎆', label: 'Fireworks' },
  balloons: { icon: '🎈', label: 'Balloons' },
  sparkles: { icon: '✨', label: 'Sparkles' },
  snow: { icon: '❄️', label: 'Snow' },
}

// Like Google Messages: a few phrases play an effect on their own.
const WORDS = [
  [/\bhappy new year\b|\bhappy ny\b/i, 'fireworks'],
  [/\bhappy (birthday|bday)\b|\bhbd\b/i, 'balloons'],
  [/\bcongrat(s|ulations|z)\b|\bwe did it\b|\byou did it\b|\bso proud of you\b/i, 'confetti'],
  [/\bi love you\b|\bi love u\b|\bily\b|\blove you (so much|too)\b/i, 'hearts'],
  [/\bmerry (christmas|xmas)\b|\bhappy holidays\b|\blet it snow\b/i, 'snow'],
  [/\bgood luck\b|\byou('ve| have)? got this\b|\bbreak a leg\b/i, 'sparkles'],
]
export function effectFor(text) {
  const t = String(text ?? '')
  if (!t.trim()) return null
  for (const [re, name] of WORDS) if (re.test(t)) return name
  return null
}
export function effectName(value) {
  const v = String(value ?? '').toLowerCase().trim()
  if (EFFECTS[v]) return v
  const alias = { heart: 'hearts', love: 'hearts', firework: 'fireworks', balloon: 'balloons', sparkle: 'sparkles', glitter: 'sparkles', party: 'confetti', celebrate: 'confetti', snowfall: 'snow' }
  return alias[v] ?? (Object.keys(EFFECTS).find((k) => v.includes(k.slice(0, -1))) || null)
}

// Plays on the whole screen; the layer lives in App.jsx.
export function playEffect(name) {
  if (!EFFECTS[name]) return
  window.dispatchEvent(new CustomEvent('screen-effect', { detail: { name } }))
}

// ---------- big emoji ----------
const ONE = String.raw`(?:\p{Regional_Indicator}{2}|[#*0-9]️?⃣|\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?(?:‍\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?)*)`
const ONLY = new RegExp(`^(?:${ONE}|\\s)+$`, 'u')
const EACH = new RegExp(ONE, 'gu')
// 0 when the text isn't only emoji; otherwise how many (up to 3).
export function jumboCount(text) {
  const t = String(text ?? '').trim()
  if (!t || t.length > 48 || !ONLY.test(t)) return 0
  const n = t.match(EACH)?.length ?? 0
  return n >= 1 && n <= 3 ? n : 0
}
// A few emoji get a little life of their own when they're big.
export function jumboMotion(text) {
  if (/❤|💖|💗|💕|😍|🥰|😘/u.test(text)) return 'pulse'
  if (/😂|🤣|😆/u.test(text)) return 'shake'
  if (/🔥/u.test(text)) return 'flicker'
  if (/🎉|🥳|🎊/u.test(text)) return 'pop'
  if (/👍|👏|💪|🙌/u.test(text)) return 'bounce'
  if (/😭|😢|🥺/u.test(text)) return 'wobble'
  return 'pop'
}
