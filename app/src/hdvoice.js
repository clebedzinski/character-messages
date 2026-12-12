// A custom HD voice: which provider speaks, and how each emotion should sound.
// The file format is a small JSON bundle (and a zip of that plus samples)
// so the same voice can be dropped into another project.

import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { EMOTIONS, EMOTION_PRESETS, emotionSegments, ssmlFor } from './emotions.js'

export const VOICE_FORMAT = 'character-messages.voice'
export const VOICE_VERSION = 1

export const HD_PROVIDERS = [
  { id: 'elevenlabs', label: 'ElevenLabs' },
  { id: 'openai', label: 'OpenAI TTS' },
  { id: 'gemini', label: 'Gemini TTS' },
  { id: 'cartesia', label: 'Cartesia' },
  { id: 'fish', label: 'Fish Audio' },
  { id: 'kokoro', label: 'Kokoro / local OpenAI-compatible' },
  { id: 'browser', label: 'This device (no key)' },
]

export function blankVoice(partial = {}) {
  return {
    format: VOICE_FORMAT,
    version: VOICE_VERSION,
    id: partial.id || '',
    name: partial.name || 'New voice',
    provider: partial.provider || 'browser',
    voiceId: partial.voiceId || '',
    model: partial.model || '',
    baseUrl: partial.baseUrl || '',
    notes: partial.notes || '',
    prosody: { pitch: 1, rate: 1, volume: 1, ...(partial.prosody ?? {}) },
    emotions: Object.fromEntries(EMOTIONS.map((e) => [e, { ...EMOTION_PRESETS[e], ...(partial.emotions?.[e] ?? {}) }])),
    createdAt: partial.createdAt || Date.now(),
    updatedAt: Date.now(),
  }
}

export function voiceDocument(profile, samples = []) {
  const doc = blankVoice(profile)
  delete doc.id
  return {
    ...doc,
    samples: samples.map((s) => ({ name: s.name, type: s.type || 'audio/mpeg' })),
  }
}

export function voiceJson(profile, samples = []) {
  return JSON.stringify(voiceDocument(profile, samples), null, 2)
}

export function voiceZip(profile, samples = []) {
  const files = {
    'voice.json': strToU8(voiceJson(profile, samples)),
    'prosody.ssml': strToU8(ssmlMap(profile)),
    'emotions.json': strToU8(JSON.stringify(profile.emotions ?? blankVoice().emotions, null, 2)),
  }
  for (const s of samples) {
    const name = `samples/${String(s.name || 'sample').replace(/[^\w.-]+/g, '-')}`
    const bytes = s.bytes instanceof Uint8Array ? s.bytes : new Uint8Array(s.bytes ?? [])
    files[name] = bytes
  }
  return zipSync(files, { level: 6 })
}

export function ssmlMap(profile) {
  const lines = EMOTIONS.map((e) => `<!-- ${e} -->\n${ssmlFor(`This is the ${e} voice.`, e, profile)}`)
  return lines.join('\n\n')
}

export function lineSsml(text, profile) {
  return emotionSegments(text)
    .map((seg) => ssmlFor(seg.text, seg.emotion, profile))
    .join('\n')
}

export function parseVoiceBundle(bytes, name = '') {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? [])
  const asJson = () => {
    const text = new TextDecoder().decode(raw).trim()
    if (!text.startsWith('{')) return null
    const doc = JSON.parse(text)
    if (doc.format && doc.format !== VOICE_FORMAT) throw new Error('That file is not a voice from this app.')
    return { profile: blankVoice({ ...doc, name: doc.name || name.replace(/\.voice\.json$/i, '') }), samples: [] }
  }
  if (/\.json$/i.test(name) || (raw[0] === 0x7b)) {
    const parsed = asJson()
    if (parsed) return parsed
  }
  let zip
  try {
    zip = unzipSync(raw)
  } catch {
    const parsed = asJson()
    if (parsed) return parsed
    throw new Error('Could not read that voice file. Use a .voice.json or a voice .zip.')
  }
  const entry = zip['voice.json']
  if (!entry) throw new Error('That zip has no voice.json.')
  const doc = JSON.parse(strFromU8(entry))
  const samples = Object.entries(zip)
    .filter(([n]) => n.startsWith('samples/'))
    .map(([n, data]) => ({ name: n.slice('samples/'.length), bytes: data, type: /\.wav$/i.test(n) ? 'audio/wav' : 'audio/mpeg' }))
  return { profile: blankVoice({ ...doc, name: doc.name || 'Imported voice' }), samples }
}

export function downloadBytes(bytes, filename, type) {
  const blob = new Blob([bytes], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return blob
}
