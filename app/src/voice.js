// Real AI voices. Each engine turns text into an audio Blob; speak() picks the
// engine, caches the audio in IndexedDB and plays it. The browser's built-in
// speechSynthesis is only the last resort.
import { getDb, speakBrowser, stopSpeaking, stripHiddenTags, withProxy } from './main.js'

let proxyBase = ''
const realFetch = (...a) => globalThis.fetch(...a)
const fetch = (url, init) => realFetch(typeof url === 'string' && proxyBase && /^https:\/\//.test(url) ? withProxy(url, proxyBase) : url, init)

export const VOICE_ENGINES = [
  { id: 'auto', label: 'Automatic (best available)' },
  { id: 'elevenlabs', label: 'ElevenLabs', key: 'voice' },
  { id: 'openai', label: 'OpenAI voices', key: 'chat' },
  { id: 'gemini', label: 'Gemini voices', key: 'chat' },
  { id: 'pollinations', label: 'Pollinations (free, no key)' },
  { id: 'browser', label: 'Device voice (robotic)' },
]

export const DEFAULT_VOICE_MODELS = {
  elevenlabs: 'eleven_flash_v2_5',
  openai: 'gpt-4o-mini-tts',
  gemini: 'gemini-2.5-flash-preview-tts',
}

// Voices with a rough gender so characters get a fitting default.
export const VOICES = {
  elevenlabs: [
    { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel', g: 'female' },
    { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Bella', g: 'female' },
    { id: 'AZnzlk1XvdvUeBnXmlld', name: 'Domi', g: 'female' },
    { id: 'MF3mGyEYCl7XYWbV9V3O', name: 'Elli', g: 'female' },
    { id: 'XB0fDUnXU5powFXDhCwa', name: 'Charlotte', g: 'female' },
    { id: 'pFZP5JQG7iQjIQuC4Bku', name: 'Lily', g: 'female' },
    { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam', g: 'male' },
    { id: 'ErXwobaYiN019PkySvjV', name: 'Antoni', g: 'male' },
    { id: 'TxGEqnHWrfWFTfGW9XjX', name: 'Josh', g: 'male' },
    { id: 'VR6AewLTigWG4xSOukaG', name: 'Arnold', g: 'male' },
    { id: 'yoZ06aMxZJJ28mfd3POQ', name: 'Sam', g: 'male' },
    { id: 'onwK4e9ZLuTAKqWW03F9', name: 'Daniel', g: 'male' },
    { id: 'N2lVS1w4EtoT3dr4eOWO', name: 'Callum', g: 'any' },
  ],
  openai: [
    { id: 'alloy', name: 'Alloy', g: 'any' },
    { id: 'ash', name: 'Ash', g: 'male' },
    { id: 'ballad', name: 'Ballad', g: 'male' },
    { id: 'coral', name: 'Coral', g: 'female' },
    { id: 'echo', name: 'Echo', g: 'male' },
    { id: 'fable', name: 'Fable', g: 'any' },
    { id: 'onyx', name: 'Onyx', g: 'male' },
    { id: 'nova', name: 'Nova', g: 'female' },
    { id: 'sage', name: 'Sage', g: 'female' },
    { id: 'shimmer', name: 'Shimmer', g: 'female' },
    { id: 'verse', name: 'Verse', g: 'male' },
  ],
  gemini: [
    { id: 'Kore', name: 'Kore (firm)', g: 'female' },
    { id: 'Aoede', name: 'Aoede (breezy)', g: 'female' },
    { id: 'Leda', name: 'Leda (youthful)', g: 'female' },
    { id: 'Zephyr', name: 'Zephyr (bright)', g: 'female' },
    { id: 'Despina', name: 'Despina (smooth)', g: 'female' },
    { id: 'Callirrhoe', name: 'Callirrhoe (easy-going)', g: 'female' },
    { id: 'Vindemiatrix', name: 'Vindemiatrix (gentle)', g: 'female' },
    { id: 'Sulafat', name: 'Sulafat (warm)', g: 'female' },
    { id: 'Puck', name: 'Puck (upbeat)', g: 'male' },
    { id: 'Charon', name: 'Charon (informative)', g: 'male' },
    { id: 'Fenrir', name: 'Fenrir (excitable)', g: 'male' },
    { id: 'Orus', name: 'Orus (firm)', g: 'male' },
    { id: 'Enceladus', name: 'Enceladus (breathy)', g: 'male' },
    { id: 'Iapetus', name: 'Iapetus (clear)', g: 'male' },
    { id: 'Algenib', name: 'Algenib (gravelly)', g: 'male' },
    { id: 'Achird', name: 'Achird (friendly)', g: 'any' },
    { id: 'Umbriel', name: 'Umbriel (easy-going)', g: 'any' },
  ],
  pollinations: [
    { id: 'alloy', name: 'Alloy', g: 'any' },
    { id: 'echo', name: 'Echo', g: 'male' },
    { id: 'fable', name: 'Fable', g: 'any' },
    { id: 'onyx', name: 'Onyx', g: 'male' },
    { id: 'nova', name: 'Nova', g: 'female' },
    { id: 'shimmer', name: 'Shimmer', g: 'female' },
  ],
}

function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

export function engineReady(engine, settings) {
  if (engine === 'elevenlabs') return !!settings.voiceKeys?.elevenlabs?.trim()
  if (engine === 'openai') return !!(settings.voiceKeys?.openai?.trim() || settings.keys?.openai?.trim())
  if (engine === 'gemini') return !!(settings.voiceKeys?.gemini?.trim() || settings.keys?.gemini?.trim())
  return true
}

function keyFor(engine, settings) {
  return (settings.voiceKeys?.[engine] || settings.keys?.[engine] || '').trim()
}

// The engines to try, best first.
export function engineOrder(settings) {
  const chosen = settings.voiceProvider || 'auto'
  const all = ['elevenlabs', 'openai', 'gemini', 'pollinations']
  const ready = all.filter((e) => engineReady(e, settings))
  if (chosen === 'browser') return ['browser']
  if (chosen !== 'auto' && engineReady(chosen, settings)) return [chosen, ...ready.filter((e) => e !== chosen), 'browser']
  return [...ready, 'browser']
}

export function activeEngine(settings) {
  return engineOrder(settings)[0]
}

// The voice a character uses on an engine: their pick, else a stable default
// that fits their gender.
export function voiceFor(character, engine) {
  const picked = character?.aiVoices?.[engine]
  if (picked) return picked
  const list = VOICES[engine] ?? []
  if (!list.length) return ''
  const g = character?.gender
  const want = g === 'female' ? 'female' : g === 'male' || g === 'object' ? 'male' : null
  const pool = list.filter((v) => !want || v.g === want || v.g === 'any')
  const options = pool.length ? pool : list
  const n = parseInt(hash(character?.id || character?.name || 'x'), 36)
  return options[n % options.length].id
}

// What actually gets spoken: hidden tags gone, *actions* skipped unless the
// reader wants them, (director notes) dropped.
export function speakableText(text, settings) {
  let t = stripHiddenTags(text).replace(/\(([^)]*)\)/g, ' ')
  if (!settings.readActions) {
    const spoken = t.replace(/\*[^*]+\*/g, ' ').replace(/\s+/g, ' ').trim()
    if (spoken) t = spoken
  }
  return t.replace(/[*_~`#]/g, '').replace(/\s+/g, ' ').trim()
}

function voiceDirection(character, tone) {
  const how = tone ? ` Delivery: ${tone}.` : ''
  if (!character) return `Speak naturally, like a person sending a voice note.${how}`
  const who = `${character.name}. ${character.description || ''}`.trim()
  return `You are voicing ${who} Perform the line in character, with the emotion the words call for, like a real voice note.${how} Do not read stage directions.`
}

// How a line should sound, from its mood emoji and the *actions* around it.
const TONES = [
  [/whisper|murmur|under (?:my|her|his|their) breath|quietly/i, 'whispering, soft and close', 'whispers'],
  [/laugh|giggl|snicker|chuckl|cackl|snort/i, 'laughing through the words', 'laughs'],
  [/sob|cry|crying|tear|sniffl/i, 'tearful, voice wobbling', 'crying'],
  [/sigh|exhaust|tired|yawn/i, 'tired, with a sigh', 'sighs'],
  [/shout|yell|scream/i, 'loud, almost shouting', 'shouting'],
  [/pant|breathless|out of breath|gasp/i, 'breathless', 'breathless'],
  [/purr|sultry|husky|low voice/i, 'low and teasing', 'seductive'],
]
const MOOD_TONES = [
  [/[😂🤣😆😹]/u, 'laughing, amused', 'laughs'],
  [/[😡🤬😠😤🙄😒]/u, 'annoyed, clipped', 'annoyed'],
  [/[😢😭🥺😔😞💔]/u, 'sad, close to tears', 'sad'],
  [/[😍🥰😘💕💖❤🫶]/u, 'warm and affectionate', 'warmly'],
  [/[😏😈🔥🥵💋]/u, 'flirty, low and teasing', 'flirtatiously'],
  [/[😱😨😰😧]/u, 'scared, rushed', 'nervously'],
  [/[🥳🎉🤩😁]/u, 'excited and bright', 'excited'],
  [/[😴🥱😪]/u, 'sleepy and slow', 'sleepy'],
  [/[😳]/u, 'flustered', 'nervously'],
  [/[🤔🧐]/u, 'thoughtful', 'thoughtfully'],
]
export function toneOf(text, mood) {
  const actions = [...String(text ?? '').matchAll(/\*([^*]+)\*/g)].map((m) => m[1]).join(' ')
  for (const [re, tone, tag] of TONES) if (re.test(actions)) return { tone, tag }
  for (const [re, tone, tag] of MOOD_TONES) if (re.test(mood ?? '')) return { tone, tag }
  const plain = String(text ?? '')
  if (/!{2,}/.test(plain) || /\b(omg|yay|wooo*)\b/i.test(plain)) return { tone: 'excited and bright', tag: 'excited' }
  if (/\.{3,}|…/.test(plain) && plain.length < 160) return { tone: 'hesitant, trailing off', tag: 'hesitant' }
  return null
}

async function elevenlabs(text, character, settings, tone) {
  const voice = voiceFor(character, 'elevenlabs')
  const model = settings.voiceModels?.elevenlabs || DEFAULT_VOICE_MODELS.elevenlabs
  // v3 voices act out audio tags like [whispers]; older ones get steadier or
  // livelier settings instead.
  const v3 = /v3/.test(model)
  const lively = tone && /laugh|excit|shout|flirt|annoy|scared|nervous/.test(tone.tone)
  const calm = tone && /whisper|sad|tired|sleepy|tearful|hesitant/.test(tone.tone)
  const voice_settings = { stability: lively ? 0.3 : calm ? 0.55 : 0.4, similarity_boost: 0.8, style: lively ? 0.6 : calm ? 0.25 : 0.35 }
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': keyFor('elevenlabs', settings), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text: v3 && tone ? `[${tone.tag}] ${text}` : text, model_id: model, voice_settings: v3 ? { stability: 0.5, similarity_boost: 0.8 } : voice_settings }),
    signal: AbortSignal.timeout(45000),
  })
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`)
  return res.blob()
}

async function openai(text, character, settings, tone) {
  const model = settings.voiceModels?.openai || DEFAULT_VOICE_MODELS.openai
  const body = { model, voice: voiceFor(character, 'openai'), input: text, response_format: 'mp3' }
  if (!/^tts-1/.test(model)) body.instructions = voiceDirection(character, tone?.tone)
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${keyFor('openai', settings)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  })
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`)
  return res.blob()
}

function pcmToWav(bytes, rate = 24000) {
  const header = new ArrayBuffer(44)
  const v = new DataView(header)
  const write = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  write(0, 'RIFF')
  v.setUint32(4, 36 + bytes.length, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  write(36, 'data')
  v.setUint32(40, bytes.length, true)
  return new Blob([header, bytes], { type: 'audio/wav' })
}

async function gemini(text, character, settings, tone) {
  const model = settings.voiceModels?.gemini || DEFAULT_VOICE_MODELS.gemini
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': keyFor('gemini', settings) },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `${voiceDirection(character, tone?.tone)}\n\n${tone ? `Say this, ${tone.tone}` : 'Say this'}:\n${text}` }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceFor(character, 'gemini') } } },
      },
    }),
    signal: AbortSignal.timeout(60000),
  })
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`)
  const json = await res.json()
  const part = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data || p.inline_data?.data)
  const data = part?.inlineData ?? part?.inline_data
  if (!data?.data) throw new Error('Gemini returned no audio')
  const mime = data.mimeType ?? data.mime_type ?? ''
  const raw = Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0))
  if (/wav|mpeg|mp3|ogg/i.test(mime)) return new Blob([raw], { type: mime })
  const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000
  return pcmToWav(raw, rate)
}

async function pollinations(text, character, settings, tone) {
  const voice = voiceFor(character, 'pollinations')
  const prompt = `Read the following text aloud exactly as written${tone ? `, ${tone.tone}` : ''}. Say nothing else:\n${text}`
  const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=openai-audio&voice=${voice}&private=true`, {
    signal: AbortSignal.timeout(45000),
  })
  if (!res.ok) throw new Error(`Pollinations ${res.status}`)
  const blob = await res.blob()
  if (!blob.type.startsWith('audio') || blob.size < 500) throw new Error('Pollinations returned no audio')
  return blob
}

const ENGINES = { elevenlabs, openai, gemini, pollinations }

async function cached(id) {
  try {
    return (await (await getDb()).get('audio', id))?.blob ?? null
  } catch {
    return null
  }
}
async function remember(id, blob) {
  try {
    const db = await getDb()
    await db.put('audio', { id, blob, at: Date.now() })
    if (Math.random() < 0.05) {
      // Voice notes are kept; only the read-aloud cache is trimmed.
      const all = (await db.getAll('audio')).filter((a) => !a.keep)
      if (all.length > 300) {
        all.sort((a, b) => a.at - b.at)
        for (const old of all.slice(0, all.length - 300)) await db.delete('audio', old.id)
      }
    }
  } catch {
    /* cache is best effort */
  }
}

// Renders text to an audio Blob, trying each engine in order.
// opts.tone (from toneOf) shapes the delivery when emotional voices are on.
export async function synthesize(text, character, settings, onlyEngine, opts = {}) {
  proxyBase = settings.proxyBase?.trim() ?? ''
  const tone = settings.voiceEmotion === false ? null : opts.tone ?? null
  const order = onlyEngine ? [onlyEngine] : engineOrder(settings).filter((e) => e !== 'browser')
  let lastError = null
  for (const engine of order) {
    const fn = ENGINES[engine]
    if (!fn || !engineReady(engine, settings)) continue
    const voice = voiceFor(character, engine)
    const model = settings.voiceModels?.[engine] || DEFAULT_VOICE_MODELS[engine] || ''
    const id = `${engine}:${model}:${voice}:${hash(text)}:${text.length}${tone ? `:${tone.tag}` : ''}`
    const hit = await cached(id)
    if (hit) return { blob: hit, engine }
    try {
      const blob = await fn(text, character, settings, tone)
      remember(id, blob)
      return { blob, engine }
    } catch (err) {
      lastError = err
    }
  }
  throw lastError ?? new Error('No AI voice is available')
}

let player = null
let current = null
function getPlayer() {
  if (!player && typeof Audio !== 'undefined') {
    player = new Audio()
    player.preload = 'auto'
  }
  return player
}

// iOS only lets audio start inside a user gesture, so play a silent clip once.
let unlocked = false
export function unlockAudio() {
  if (unlocked) return
  const p = getPlayer()
  if (!p) return
  unlocked = true
  p.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
  p.play().catch(() => {
    unlocked = false
  })
}

export function stopVoice() {
  stopSpeaking()
  const p = getPlayer()
  if (p) {
    p.pause()
    p.removeAttribute('src')
  }
  current?.()
  current = null
}

export function setVoiceVolume(v) {
  const p = getPlayer()
  if (p) p.volume = Math.max(0, Math.min(1, v))
}
export function playBlob(blob, volume = 1) {
  const p = getPlayer()
  if (p) p.volume = volume
  return play(blob)
}

function play(blob) {
  const p = getPlayer()
  if (!p) return Promise.resolve()
  stopVoice()
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    let done = false
    const finish = () => {
      if (done) return
      done = true
      p.onended = null
      p.onerror = null
      URL.revokeObjectURL(url)
      current = null
      resolve()
    }
    current = finish
    p.onended = finish
    p.onerror = finish
    p.src = url
    p.play().catch(finish)
  })
}

// Speaks a message in the character's voice. Resolves when playback ends.
// onError gets a short reason when every AI voice failed and the device voice
// was used instead.
export async function speak(text, character, settings, onError, mood) {
  const spoken = speakableText(text, settings)
  if (!spoken) return
  const order = engineOrder(settings)
  if (order[0] !== 'browser') {
    try {
      const { blob } = await synthesize(spoken, character, settings, undefined, { tone: toneOf(text, mood) })
      await play(blob)
      return
    } catch (err) {
      onError?.(err instanceof Error ? err.message : String(err))
    }
  }
  await speakBrowser(spoken, {
    pitch: character?.pitch ?? 1,
    rate: character?.rate ?? 1,
    voiceURI: character?.voiceURI ?? '',
  })
}

// Lists the voices on an engine, fetching the account's own voices from
// ElevenLabs when a key is set.
export async function listEngineVoices(engine, settings) {
  if (engine === 'elevenlabs' && keyFor('elevenlabs', settings)) {
    try {
      const res = await fetch('https://api.elevenlabs.io/v1/voices', {
        headers: { 'xi-api-key': keyFor('elevenlabs', settings) },
      })
      if (res.ok) {
        const json = await res.json()
        const mine = (json.voices ?? []).map((v) => ({
          id: v.voice_id,
          name: v.name,
          g: v.labels?.gender ?? 'any',
        }))
        if (mine.length) return mine
      }
    } catch {
      /* fall back to the built-in list */
    }
  }
  return VOICES[engine] ?? []
}

// ---------- ElevenLabs extras ----------
// Sound effects from a description ("rain on a tin roof"), for the Hear
// sense and ambient sound. Cached like spoken lines.
export function canMakeSounds(settings) {
  return engineReady('elevenlabs', settings)
}
export async function soundEffect(settings, text, { seconds, loop = false } = {}) {
  proxyBase = settings.proxyBase?.trim() ?? ''
  const id = `sfx:${hash(text)}:${text.length}:${seconds ?? ''}:${loop ? 1 : 0}`
  const hit = await cached(id)
  if (hit) return hit
  const body = { text: text.slice(0, 450), prompt_influence: 0.45, model_id: 'eleven_text_to_sound_v2', ...(seconds ? { duration_seconds: seconds } : {}), ...(loop ? { loop: true } : {}) }
  const res = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
    method: 'POST',
    headers: { 'xi-api-key': keyFor('elevenlabs', settings), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  })
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`)
  const blob = await res.blob()
  remember(id, blob)
  return blob
}

// Design a voice from a description: three previews to pick from, then the
// chosen one is saved to your ElevenLabs voices.
export async function designVoices(settings, description, sample) {
  proxyBase = settings.proxyBase?.trim() ?? ''
  const headers = { 'xi-api-key': keyFor('elevenlabs', settings), 'Content-Type': 'application/json' }
  const text = sample && sample.length >= 100 ? sample.slice(0, 1000) : undefined
  let res = await fetch('https://api.elevenlabs.io/v1/text-to-voice/design', {
    method: 'POST',
    headers,
    body: JSON.stringify({ voice_description: description, model_id: 'eleven_multilingual_ttv_v2', ...(text ? { text } : { auto_generate_text: true }) }),
    signal: AbortSignal.timeout(120000),
  })
  if (res.status === 404 || res.status === 405)
    res = await fetch('https://api.elevenlabs.io/v1/text-to-voice/create-previews', {
      method: 'POST',
      headers,
      body: JSON.stringify({ voice_description: description, ...(text ? { text } : { auto_generate_text: true }) }),
      signal: AbortSignal.timeout(120000),
    })
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`)
  const json = await res.json()
  return (json.previews ?? []).map((p) => ({
    id: p.generated_voice_id,
    blob: new Blob([Uint8Array.from(atob(p.audio_base_64), (c) => c.charCodeAt(0))], { type: p.media_type || 'audio/mpeg' }),
    seconds: p.duration_secs,
  }))
}
export async function saveDesignedVoice(settings, name, description, generatedId) {
  proxyBase = settings.proxyBase?.trim() ?? ''
  const headers = { 'xi-api-key': keyFor('elevenlabs', settings), 'Content-Type': 'application/json' }
  const body = JSON.stringify({ voice_name: name.slice(0, 60), voice_description: description, generated_voice_id: generatedId })
  let res = await fetch('https://api.elevenlabs.io/v1/text-to-voice', { method: 'POST', headers, body, signal: AbortSignal.timeout(60000) })
  if (res.status === 404 || res.status === 405)
    res = await fetch('https://api.elevenlabs.io/v1/text-to-voice/create-voice-from-preview', { method: 'POST', headers, body, signal: AbortSignal.timeout(60000) })
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`)
  const json = await res.json()
  if (!json.voice_id) throw new Error('ElevenLabs did not return a voice')
  return json.voice_id
}
