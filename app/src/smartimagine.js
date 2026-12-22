// Smart Imagine: a chat model pulls only the visible scene out of the current
// text, then a template binds character looks, forced lines, style, the user's
// appearance, and trained preferences into one prompt.

import { trainingDirective } from './looktrain.js'

export const VISUAL_FIELDS = [
  ['subjects', 'Who is in the picture'],
  ['action', 'Physical action / pose'],
  ['expression', 'Facial expression'],
  ['clothing', 'Clothing'],
  ['setting', 'Setting / location'],
  ['lighting', 'Lighting / time of day'],
  ['framing', 'Camera framing'],
  ['mood', 'Mood'],
]

export const EXTRACT_SYSTEM = `You read a roleplay text and keep only what a camera could see. Drop inner thoughts, dialogue wording, and anything that is not physical.
Reply with JSON only, no markdown:
{"subjects":["names of people visibly present"],"action":"","expression":"","clothing":"","setting":"","lighting":"","framing":"","mood":""}
Use the current message as the truth if it disagrees with earlier lines. Leave a field as an empty string when the text does not show it. subjects is an array of names, including "you" when the human is visibly in the scene. Show each person at their real age. If anyone is a minor, the picture must stay non-sexual, fully clothed, and age-appropriate.`

export function extractionUser(targetText, priorLines = []) {
  const earlier = (priorLines ?? []).filter(Boolean).slice(-12)
  return [
    earlier.length ? `Earlier turns, for context only:\n${earlier.join('\n')}` : '',
    `Current message (use this text, including any edits):\n${String(targetText ?? '').trim() || '(empty)'}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

function asText(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean).join(', ')
  return String(v ?? '').replace(/\s+/g, ' ').trim()
}

export function parseExtraction(raw) {
  const text = String(raw ?? '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  let j = {}
  if (start >= 0 && end > start) {
    try {
      j = JSON.parse(text.slice(start, end + 1))
    } catch {
      j = {}
    }
  }
  const subjects = Array.isArray(j.subjects)
    ? j.subjects.map((s) => String(s).trim()).filter(Boolean)
    : asText(j.subjects)
        .split(/,|\band\b/i)
        .map((s) => s.trim())
        .filter(Boolean)
  return {
    subjects,
    action: asText(j.action),
    expression: asText(j.expression),
    clothing: asText(j.clothing),
    setting: asText(j.setting),
    lighting: asText(j.lighting),
    framing: asText(j.framing),
    mood: asText(j.mood),
  }
}

export function matchCharacters(subjects, characters = []) {
  const hits = []
  for (const subject of subjects ?? []) {
    const n = String(subject).toLowerCase()
    const hit = characters.find((c) => n.includes(c.name.toLowerCase()) || c.name.toLowerCase().split(/\s+/)[0] === n)
    if (hit && !hits.some((c) => c.id === hit.id)) hits.push(hit)
  }
  return hits
}

export function userIsInScene(fields, userName = '') {
  const blob = `${(fields?.subjects ?? []).join(' ')} ${fields?.action ?? ''}`.toLowerCase()
  if (/\b(you|me|user|yourself|together)\b/.test(blob)) return true
  const name = String(userName ?? '').trim().toLowerCase()
  return name.length > 2 && blob.includes(name)
}

function clip(s, n) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

// Prompt Poet style: each layer is a piece the editor can turn off.
export function templatePrompt({ fields, characters = [], userName = '', userLooks = '', globalStyle = '', sceneTrain = null }) {
  const present = matchCharacters(fields?.subjects, characters)
  const cast = present.length ? present : characters
  const you = userIsInScene(fields, userName)
  const sceneBits = VISUAL_FIELDS.filter(([k]) => k !== 'subjects')
    .map(([key, label]) => (fields?.[key] ? `${label}: ${fields[key]}` : ''))
    .filter(Boolean)
  const who = (fields?.subjects ?? []).join(', ')
  const sceneText = [who ? `People visible: ${who}` : '', ...sceneBits].filter(Boolean).join('\n')
  const pieces = []
  if (sceneText) pieces.push({ id: 'scene', label: 'Extracted scene', from: 'Smart Imagine, current message', text: sceneText, on: true })
  for (const c of cast) {
    const bits = [
      c.description ? clip(c.description, 280) : '',
      c.appearance ? `Physical: ${clip(c.appearance, 280)}` : '',
      ...(c.forcedTexts ?? []).map((t) => `Always include: ${String(t).trim()}`).filter((t) => t.length > 16),
    ].filter(Boolean)
    if (bits.length) pieces.push({ id: `char-${c.id}`, label: c.name, from: 'Character definition and forced text', text: bits.join('\n'), on: true })
    const style = String(c.imageStyle ?? '').trim().slice(0, 100)
    if (style) pieces.push({ id: `style-${c.id}`, label: 'Image style', from: `${c.name}'s profile`, text: style, on: true })
  }
  if (!cast.some((c) => String(c.imageStyle ?? '').trim()) && String(globalStyle ?? '').trim()) {
    pieces.push({ id: 'style-global', label: 'Image style', from: 'Settings default', text: String(globalStyle).trim().slice(0, 100), on: true })
  }
  if (you && String(userLooks ?? '').trim()) {
    pieces.push({ id: 'user', label: userName || 'You', from: 'Your look, because you are in the scene', text: clip(userLooks, 400), on: true })
  }
  const trained = trainingDirective(cast, sceneTrain, '')
  if (trained.text) pieces.push({ id: 'trained', label: 'Trained look', from: 'Thumbs up, thumbs down, and corrections', text: trained.text, on: true })
  const styled = pieces.some((p) => p.id.startsWith('style'))
  const lead = styled ? '' : 'Photorealistic photograph, natural light, true-to-life detail.'
  const body = pieces.map((p) => p.text.trim()).filter(Boolean).join('\n')
  return {
    prompt: [lead, body].filter(Boolean).join('\n').replace(/\s+\n/g, '\n').trim(),
    pieces,
    fields,
    characters: cast.map((c) => ({ id: c.id, name: c.name })),
    userInScene: you,
    negative: trained.negative,
  }
}
