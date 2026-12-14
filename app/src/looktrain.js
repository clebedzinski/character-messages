// Thumbs on a generated picture become a trained look: likes are repeated,
// dislikes are avoided, and a correction replaces that detail next time.

export const LIKENESS = [
  ['face', 'Face'],
  ['hair', 'Hair'],
  ['body', 'Body size / build'],
  ['breasts', 'Breasts'],
  ['butt', 'Butt'],
  ['clothing', 'Clothing'],
  ['skin', 'Skin tone'],
  ['eyes', 'Eyes'],
  ['age', 'Age appearance'],
]

export const SCENE = [
  ['setting', 'Setting / location'],
  ['action', 'Action / pose'],
  ['expression', 'Expression / emotion'],
  ['framing', 'Composition / framing'],
  ['lighting', 'Lighting / time of day'],
  ['props', 'Props / objects'],
  ['people', 'Number of people'],
  ['interaction', 'Interaction'],
  ['style', 'Art style'],
]

const EMPTY = () => ({ up: [], down: [], correction: '' })

function bucket(src, key) {
  const row = src?.[key] ?? {}
  return {
    up: [...(row.up ?? [])].filter(Boolean).slice(-8),
    down: [...(row.down ?? [])].filter(Boolean).slice(-8),
    correction: String(row.correction ?? '').trim().slice(0, 160),
  }
}

export function blankLook() {
  return { likeness: Object.fromEntries(LIKENESS.map(([k]) => [k, EMPTY()])), updatedAt: 0 }
}

export function blankScene() {
  return { scene: Object.fromEntries(SCENE.map(([k]) => [k, EMPTY()])), updatedAt: 0 }
}

function uniq(list) {
  const out = []
  for (const item of list) {
    const t = String(item ?? '').trim()
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t)
  }
  return out.slice(-8)
}

// One vote. vote is 'up', 'down', or '' (no change to the lists).
export function voteRow(row, { attempted = '', vote = '', correction } = {}) {
  const next = bucket({ x: row }, 'x')
  const attempt = String(attempted ?? '').trim()
  if (vote === 'up' && attempt) {
    next.up = uniq([...next.up, attempt])
    next.down = next.down.filter((x) => x.toLowerCase() !== attempt.toLowerCase())
  }
  if (vote === 'down' && attempt) {
    next.down = uniq([...next.down, attempt])
    next.up = next.up.filter((x) => x.toLowerCase() !== attempt.toLowerCase())
  }
  if (correction != null) next.correction = String(correction).trim().slice(0, 160)
  return next
}

export function mergeLook(existing, votes = {}) {
  const base = existing?.likeness ? existing : blankLook()
  const likeness = { ...base.likeness }
  for (const [key] of LIKENESS) {
    if (votes[key]) likeness[key] = voteRow(likeness[key], votes[key])
  }
  return { likeness, updatedAt: Date.now() }
}

export function mergeScene(existing, votes = {}) {
  const base = existing?.scene ? existing : blankScene()
  const scene = { ...base.scene }
  for (const [key] of SCENE) {
    if (votes[key]) scene[key] = voteRow(scene[key], votes[key])
  }
  return { scene, updatedAt: Date.now() }
}

function linesOf(table, fields) {
  const keep = []
  const avoid = []
  for (const [key, label] of fields) {
    const row = table?.[key]
    if (!row) continue
    if (row.correction) keep.push(`${label}: ${row.correction}`)
    else if (row.up?.length) keep.push(`${label}: ${row.up.slice(-2).join('; ')}`)
    for (const bad of row.down ?? []) avoid.push(bad)
  }
  return { keep, avoid }
}

// What future prompts should add for these characters and the shared scene notes.
export function trainingDirective(characters = [], sceneTrain = null, globalStyle = '') {
  const keep = []
  const avoid = []
  let styled = false
  for (const c of characters) {
    const style = String(c?.imageStyle ?? '').trim().slice(0, 100)
    if (style) {
      keep.push(`${c.name} image style: ${style}`)
      styled = true
    }
    const part = linesOf(c?.trainedLook?.likeness, LIKENESS)
    if (part.keep.length) keep.push(`${c.name}: ${part.keep.join('. ')}`)
    avoid.push(...part.avoid)
  }
  if (!styled && String(globalStyle ?? '').trim()) keep.push(`Image style: ${String(globalStyle).trim().slice(0, 100)}`)
  const scene = linesOf(sceneTrain?.scene, SCENE)
  if (scene.keep.length) keep.push(scene.keep.join('. '))
  avoid.push(...scene.avoid)
  return {
    text: keep.filter(Boolean).join('\n'),
    negative: uniq(avoid).join(', '),
  }
}

export function applyLookTraining(prompt, characters, sceneTrain, globalStyle) {
  const directive = trainingDirective(characters, sceneTrain, globalStyle)
  const promptOut = [String(prompt ?? '').trim(), directive.text].filter(Boolean).join('\n')
  return { prompt: promptOut, negative: directive.negative, directive }
}

const HINTS = {
  hair: /(?:^|[,.]|\s)([^.]{0,40}\bhair\b[^.]{0,40})/i,
  face: /(?:^|[,.]|\s)([^.]{0,40}\bface\b[^.]{0,40})/i,
  eyes: /(?:^|[,.]|\s)([^.]{0,30}\beyes?\b[^.]{0,30})/i,
  skin: /(?:^|[,.]|\s)([^.]{0,30}\bskin\b[^.]{0,30})/i,
  body: /(?:^|[,.]|\s)([^.]{0,40}\b(?:build|body|tall|slim|curvy|petite)\b[^.]{0,40})/i,
  breasts: /(?:^|[,.]|\s)([^.]{0,30}\b(?:breasts?|chest)\b[^.]{0,30})/i,
  butt: /(?:^|[,.]|\s)([^.]{0,30}\b(?:butt|hips|rear)\b[^.]{0,30})/i,
  age: /(?:^|[,.]|\s)([^.]{0,30}\b(?:years? old|adult|age)\b[^.]{0,20})/i,
  clothing: /(?:wearing|dressed in|outfit)[^.]{0,80}/i,
}

export function guessAttempt(field, gen = {}, character = null) {
  const smart = gen.smart ?? {}
  const direct = {
    expression: smart.expression,
    clothing: smart.clothing,
    setting: smart.setting,
    action: smart.action,
    lighting: smart.lighting,
    framing: smart.framing,
    props: smart.props,
    people: smart.people,
    interaction: smart.interaction,
    style: smart.style,
    mood: smart.mood,
  }[field]
  if (String(direct ?? '').trim()) return String(direct).trim()
  const blob = [smart.clothing, smart.action, character?.appearance, character?.description, gen.prompt, gen.character?.detail].filter(Boolean).join('. ')
  const hit = HINTS[field]?.exec(blob)
  return hit ? hit[0].replace(/^[,.\s]+/, '').trim() : ''
}

export function charactersInPicture(gen = {}, characters = []) {
  const found = []
  const push = (c) => c && !found.some((x) => x.id === c.id) && found.push(c)
  for (const subject of gen.smart?.subjects ?? []) {
    const n = String(subject).toLowerCase()
    push(characters.find((c) => n.includes(c.name.toLowerCase()) || c.name.toLowerCase().split(/\s+/)[0] === n))
  }
  if (gen.character?.id) push(characters.find((c) => c.id === gen.character.id))
  if (gen.character?.name) push(characters.find((c) => c.name === gen.character.name))
  return found
}
