// Regenerated replies have to land somewhere else, not a light rephrase.
// Each attempt gets a different angle, hotter sampling, and a nonce so a
// provider cannot hand back a cached copy of the last answer.

export const REGEN_TEMPERATURE = 1.28

export const REGEN_ANGLES = [
  'React with the opposite emotion of every earlier version. If they were warm, be stung. If they were angry, go quiet.',
  'Change the plot beat. A different thing happens in this moment: a new action, a new interruption, a new decision.',
  'Open on a physical action in the room. Do not start with a feeling, a question, or the same first three words.',
  'Answer from a motive the earlier versions never named, and let that motive steer the whole text.',
  'Make it much shorter and sharper. One new point, a different rhythm, no recap of what was already said.',
  'Slow it down and notice one concrete sensory detail the earlier versions ignored. Build the text around that.',
  'Disagree with the earlier versions and take the other fork in the scene.',
  'Move the scene. A different place, object, or person takes over the moment.',
  'Tell it as a joke or a deflection, then let one honest line slip out in a different place than before.',
  'Advance time a little. This text happens after a small new event the earlier versions did not include.',
  'Focus on what they want the other person to do next, and ask for something none of the earlier versions asked.',
  'Write it like a voice note: messy, specific, and starting mid-thought, not like a polished reply.',
]

export function makeRegenPlan(rand = Math.random, attempt = 0) {
  const spin = Math.floor(rand() * REGEN_ANGLES.length)
  const index = (attempt + spin) % REGEN_ANGLES.length
  return {
    angle: REGEN_ANGLES[index],
    seed: Math.floor(rand() * 1e9),
    nonce: Math.floor(rand() * 1e9).toString(36),
    temperature: REGEN_TEMPERATURE,
    top_p: 0.95,
    presence_penalty: 0.9,
    frequency_penalty: 0.6,
    attempt: attempt + 1,
  }
}

export function strongerRegen(plan, rand = Math.random) {
  const next = makeRegenPlan(rand, (plan?.attempt ?? 1) + 3)
  return {
    ...next,
    attempt: (plan?.attempt ?? 1) + 1,
    temperature: Math.min(1.45, (plan?.temperature ?? REGEN_TEMPERATURE) + 0.12),
    top_p: 0.98,
    presence_penalty: 1.3,
    frequency_penalty: 0.95,
    angle: `The last attempt was still too close to an earlier version. Throw that attempt out completely. ${next.angle} The first sentence, the shape of the paragraph, and the thing that happens must all be new.`,
  }
}

function openingLine(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s/)[0]
    .slice(0, 180)
    .trim()
}

export function regenInstructions(priors, angle, seed, nonce) {
  const lines = (priors ?? []).map((p) => String(p ?? '').trim()).filter(Boolean)
  const openings = [...new Set(lines.map(openingLine).filter(Boolean))]
  return [
    'This is a regeneration of your last reply. Every earlier version of that same reply is below. They are off limits as templates.',
    lines.map((p, i) => `VERSION ${i + 1}:\n${p}`).join('\n\n') || '(none yet)',
    openings.length
      ? `Do not reuse these opening lines, or their first five words, or their rhythm:\n${openings.map((o) => `- ${o}`).join('\n')}`
      : '',
    'Write a genuinely different text. Change the opening line, the sentence rhythm, the emotional reaction, the phrasing, the structure, and the plot beat.',
    'Do not lightly rephrase. Do not keep the same structure with different adjectives. Do not reuse a punchline, a metaphor, or the order of ideas.',
    `Angle for this attempt: ${angle}`,
    `Variation seed ${seed}. Nonce ${nonce ?? seed}. This request is new. Do not return a cached or earlier answer.`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function wordTrigrams(text) {
  const words = String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1)
  const set = new Set()
  if (words.length < 3) {
    if (words.length) set.add(words.join(' '))
    return set
  }
  for (let i = 0; i < words.length - 2; i += 1) set.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`)
  return set
}

export function jaccard(a, b) {
  if (!a.size && !b.size) return 1
  let inter = 0
  for (const x of a) if (b.has(x)) inter += 1
  const union = a.size + b.size - inter
  return union ? inter / union : 0
}

export function similarity(text, priors) {
  const mine = wordTrigrams(text)
  let max = 0
  for (const p of priors ?? []) {
    if (!String(p ?? '').trim()) continue
    max = Math.max(max, jaccard(mine, wordTrigrams(p)))
  }
  return max
}

export function tooSimilar(text, priors, limit = 0.42) {
  if (!String(text ?? '').trim()) return false
  const list = (priors ?? []).map((p) => String(p ?? '').trim()).filter(Boolean)
  if (!list.length) return false
  return similarity(text, list) >= limit
}
