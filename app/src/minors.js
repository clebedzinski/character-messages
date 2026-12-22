// Younger students and other minors can be ordinary non-sexual characters.
// Adult or sexual generation still requires a clearly adult character, and
// the adult-content services keep their own adults-only guard.

import { adultProblem } from './adultimages.js'

const SEXUAL =
  /\b(sex|sexy|sexually|kinks?|kinky|fetish\w*|orgasm\w*|horny|arous\w*|erotic\w*|porn\w*|nsfw|foreplay|naked|nude|lingerie)\b|\bsexual(?! orientation| identity)\b/i

const MINOR_ROLE =
  /\b(younger student|school student|high[- ]school|middle[- ]school|elementary|grade school|schoolgirl|schoolboy|school girl|school boy|teen|teens|teenage|teenager|child|kid|minor|underage)\b/i

const ADULT_ROLE =
  /\b(adult|grown[- ]up|grownup|college|university|late[- ]night|producer|coach|nurse|bartender|manager|professor|teacher)\b/i

const ROMANTIC =
  /\b(kiss|kissing|make[- ]?out|boyfriend|girlfriend|dating|date me|in love|lover|flirt|flirting|crush on|hook ?up|romantic)\b/i

export function characterText(c) {
  if (!c) return ''
  return [c.name, c.description, c.persona, c.appearance, c.greeting, c.look?.description, c.detail].filter(Boolean).join('\n')
}

export function statedAges(text) {
  const t = String(text ?? '')
  const ages = []
  const patterns = [
    /\b(\d{1,2})\s*(?:-|\s)?\s*(?:years?|yrs?)\s*(?:-|\s)?\s*old\b/gi,
    /\b(?:age|aged)\s*:?\s*(\d{1,2})\b/gi,
    /\b(\d{1,2})\s*(?:yo|y\/o)\b/gi,
  ]
  for (const re of patterns) {
    let m
    while ((m = re.exec(t))) ages.push(Number(m[1]))
  }
  return ages.filter((n) => n > 0 && n < 120)
}

export function isMinorCharacter(c) {
  const text = characterText(c)
  const ages = statedAges(text)
  if (ages.some((n) => n < 18)) return true
  if (ages.some((n) => n >= 18)) return false
  return MINOR_ROLE.test(text)
}

export function isClearlyAdult(c) {
  if (!c) return false
  if (isMinorCharacter(c)) return false
  const text = characterText(c)
  const ages = statedAges(text)
  if (ages.some((n) => n >= 18)) return true
  if (MINOR_ROLE.test(text) || adultProblem(text)) return false
  return true
}

export function looksSexualOrRomantic(text) {
  const t = String(text ?? '')
  return SEXUAL.test(t) || ROMANTIC.test(t)
}

export function minorPictureLine() {
  return 'Non-sexual, age-appropriate depiction: fully clothed in everyday clothes, ordinary activity, nothing romantic or suggestive.'
}

export function pictureSafetyProblem(text, characters = []) {
  const people = (characters ?? []).filter(Boolean)
  const sexual = looksSexualOrRomantic(text)
  if (!sexual) return ''
  if (people.some((c) => isMinorCharacter(c) || !isClearlyAdult(c))) return 'sexual or romantic pictures are not allowed for a minor or anyone who is not clearly an adult'
  const why = adultProblem(text)
  if (why) return why
  return ''
}

export function adultGenerationProblem({ prompt = '', character = null, look = '' } = {}) {
  const blob = [prompt, look, characterText(character)].filter(Boolean).join('\n')
  const why = adultProblem(blob)
  if (why) return why
  if (character && (isMinorCharacter(character) || !isClearlyAdult(character))) return 'this character is a minor or is not clearly an adult'
  return ''
}

export function chatSafetyProblem(text, characters = []) {
  if (!(characters ?? []).some((c) => isMinorCharacter(c))) return ''
  if (looksSexualOrRomantic(text)) return 'sexual or romantic chat is not allowed with a minor character'
  return ''
}

export function sensorySafetyProblem(text, characters = []) {
  if (!(characters ?? []).some((c) => isMinorCharacter(c))) return ''
  if (looksSexualOrRomantic(text)) return 'sexual or romantic sensory notes are not allowed with a minor character'
  return ''
}

export function skipAdultImageServices(prompt, characters = []) {
  if (adultProblem(prompt)) return true
  return (characters ?? []).some((c) => isMinorCharacter(c) || !isClearlyAdult(c))
}
