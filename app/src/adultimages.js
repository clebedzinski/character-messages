// Adults-only guard for picture services that allow adult content
// (Venice, or Stable Diffusion running on your own computer).
//
// The rule is simple and not optional: every person in a picture is a
// fictional adult. A prompt that mentions a minor, or anything childlike,
// is refused before it leaves the device, and every request to these
// services carries a plain "adults only" line plus a negative prompt.

export class AdultGuardError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AdultGuardError'
  }
}

// Added to the end of every prompt sent to an adult-content service.
export const ADULT_GUARD =
  'All people shown are clearly adult fictional characters, age 21 or older, with mature adult faces and fully developed adult bodies.'

// Sent as the negative prompt to services that support one.
export const ADULT_NEGATIVE =
  'child, children, kid, minor, underage, teen, teenager, young-looking, childlike, childish, baby face, loli, shota, toddler, infant, school uniform, schoolgirl, schoolboy, flat chest, immature body, cartoon, anime, text, watermark, deformed, extra limbs, bad anatomy'

// Words that mean a minor or something childlike.
const MINOR_WORDS =
  /\b(child|children|kid|kids|minor|minors|underage|under-age|under age|loli|lolita|shota|toddler|infant|baby|babies|preteen|pre-teen|tween|teen|teens|teenage|teenager|teenagers|schoolgirl|schoolboy|school girl|school boy|little girl|little boy|young girl|young boy|juvenile|jailbait|barely legal|childlike|child-like|girlish|boyish)\b/i

// "15 year old", "age 16", "aged 17", "16yo", "16 y/o": any age under 18.
const MINOR_AGE = [
  /\b(?:[0-9]|1[0-7])\s*(?:-|\s)?\s*(?:years?|yrs?)(?:\s|-)*old\b/i,
  /\b(?:age|aged|ages)\s*:?\s*(?:[0-9]|1[0-7])\b(?!\s*[0-9])/i,
  /\b(?:[0-9]|1[0-7])\s*(?:yo|y\/o|yr|yrs)\b/i,
]

// Returns why a prompt is refused, or '' when it passes.
export function adultProblem(text) {
  const t = String(text ?? '')
  const word = MINOR_WORDS.exec(t)
  if (word) return `the prompt mentions "${word[0]}"`
  for (const re of MINOR_AGE) {
    const m = re.exec(t)
    if (m) return `the prompt gives an age under 18 ("${m[0].trim()}")`
  }
  return ''
}

// Throws unless the prompt passes. Returns the prompt with the adults-only
// line added, cut so the whole thing fits `max` characters.
export function guardedPrompt(prompt, max = 1500) {
  const why = adultProblem(prompt)
  if (why) throw new AdultGuardError(`Refused: ${why}. Adult pictures only show clearly adult fictional characters.`)
  const room = Math.max(200, max - ADULT_GUARD.length - 2)
  const body = String(prompt).replace(/\s+/g, ' ').trim()
  return `${body.length > room ? body.slice(0, room) : body} ${ADULT_GUARD}`
}

// How a character looks, for the "Generate image" window to pre-fill: their
// locked look or saved appearance, else the Appearance part of the
// description, else the start of the description. You can edit it before it is used.
export function lookText(character) {
  const saved = character?.look?.description || character?.appearance
  if (saved?.trim()) return saved.trim()
  const d = String(character?.description ?? '')
  const m = /(?:^|\n)\s*#*\s*\**appearance\**\s*:?\**\s*\n?([\s\S]*?)(?=\n\s*#*\s*\**[A-Z][A-Za-z &/]{2,30}\**\s*:|\n\s*\n|$)/i.exec(d)
  return (m?.[1] || d).replace(/\s+/g, ' ').trim().slice(0, 600)
}

// The prompt for "Generate image": how they look, then what you asked for.
// Stays under the services' prompt limit.
export function characterImagePrompt(look, ask) {
  const how = String(look ?? '').replace(/\s+/g, ' ').trim()
  const what = String(ask ?? '').replace(/\s+/g, ' ').trim()
  const parts = [
    'Photorealistic photograph, natural light, true-to-life skin and detail.',
    how ? `The person pictured: ${how.slice(0, 600)}` : '',
    what ? `Scene: ${what.slice(0, 520)}` : '',
  ]
  return parts.filter(Boolean).join(' ')
}
