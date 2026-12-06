// Video and audio transcription with the speakers kept apart.
// YouTube links go straight to Gemini. Uploaded files go to Gemini (inline
// when small, through the File API when large) or OpenAI's diarizing
// transcription model.
import { GEMINI_SAFETY } from './main.js'
const GEMINI = 'https://generativelanguage.googleapis.com'

const SCRIPT_PROMPT = `Transcribe every word spoken in this recording as a script.
Separate the speakers. Use a person's real name when it is said, shown on screen, or obvious (for a channel's own host, use the channel or creator name); otherwise Speaker 1, Speaker 2 and so on. Keep each speaker's label consistent.
One line per turn, formatted exactly as:
Name: words
Put short delivery cues in square brackets where they matter, like [laughs], [sarcastic], [whispers], [shouting].
After the script write a line with only --- and then, for each speaker, a few lines on how they talk: voice, pace, humour, verbal tics, catchphrases, how they banter.`

function geminiKey(settings) {
  return (settings.keys?.gemini || settings.voiceKeys?.gemini || '').trim()
}
function openaiKey(settings) {
  return (settings.keys?.openai || settings.voiceKeys?.openai || '').trim()
}
export function canTranscribe(settings) {
  return !!(geminiKey(settings) || openaiKey(settings))
}
export function isYouTube(url) {
  return /(?:youtube\.com\/(?:watch|shorts|live)|youtu\.be\/)/i.test(url)
}

function geminiModel(settings) {
  if (settings.transcribeModel?.trim()) return settings.transcribeModel.trim()
  const listed = settings.models?.find((m) => m.provider === 'gemini' && m.enabled && /flash/i.test(m.id) && !/lite|image|tts/i.test(m.id))
  return listed?.id ?? 'gemini-2.5-flash'
}

async function geminiGenerate(settings, part, onStatus) {
  const models = [...new Set([geminiModel(settings), 'gemini-2.5-flash'])]
  let last = null
  for (const model of models) {
    onStatus?.(`Transcribing with ${model}…`)
    const res = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey(settings) },
      body: JSON.stringify({ contents: [{ parts: [part, { text: SCRIPT_PROMPT }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 32000 }, safetySettings: GEMINI_SAFETY }),
      signal: AbortSignal.timeout(300000),
    })
    if (res.status === 404) {
      last = new Error(`Model ${model} not found`)
      continue
    }
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`)
    const json = await res.json()
    const text = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('')
    if (!text.trim()) throw new Error(`Gemini returned no transcript (${json.candidates?.[0]?.finishReason ?? json.promptFeedback?.blockReason ?? 'empty'})`)
    return text
  }
  throw last ?? new Error('No Gemini model could transcribe')
}

function toBase64(buf) {
  const bytes = new Uint8Array(buf)
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

// Gemini File API: resumable upload, then wait until the file is processed.
async function geminiUpload(settings, file, onStatus) {
  onStatus?.('Uploading video…')
  const start = await fetch(`${GEMINI}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': geminiKey(settings),
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(file.size),
      'X-Goog-Upload-Header-Content-Type': file.type || 'video/mp4',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: file.name } }),
  })
  const url = start.headers.get('x-goog-upload-url')
  if (!start.ok || !url) throw new Error(`Upload could not start (${start.status})`)
  const up = await fetch(url, {
    method: 'POST',
    headers: { 'X-Goog-Upload-Command': 'upload, finalize', 'X-Goog-Upload-Offset': '0' },
    body: file,
  })
  if (!up.ok) throw new Error(`Upload failed (${up.status})`)
  let info = (await up.json()).file
  const deadline = Date.now() + 10 * 60000
  while (info?.state === 'PROCESSING' && Date.now() < deadline) {
    onStatus?.('Google is processing the video…')
    await new Promise((r) => setTimeout(r, 4000))
    info = await (await fetch(`${GEMINI}/v1beta/${info.name}`, { headers: { 'x-goog-api-key': geminiKey(settings) } })).json()
  }
  if (info?.state !== 'ACTIVE') throw new Error(`The video could not be processed (${info?.state ?? 'unknown'})`)
  return { file_data: { mime_type: info.mimeType, file_uri: info.uri } }
}

async function openaiDiarize(settings, file, onStatus) {
  if (file.size > 25e6) throw new Error('OpenAI accepts files up to 25 MB. Trim the clip or add a Gemini key for long videos.')
  onStatus?.('Transcribing with OpenAI…')
  const form = new FormData()
  form.set('file', file)
  form.set('model', 'gpt-4o-transcribe-diarize')
  form.set('response_format', 'diarized_json')
  form.set('chunking_strategy', 'auto')
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${openaiKey(settings)}` },
    body: form,
    signal: AbortSignal.timeout(300000),
  })
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const json = await res.json()
  const segs = json.segments ?? []
  if (!segs.length) return `Speaker 1: ${json.text ?? ''}`
  const lines = []
  for (const s of segs) {
    const who = `Speaker ${s.speaker ?? '?'}`
    const prev = lines.at(-1)
    if (prev?.who === who) prev.text += ` ${s.text.trim()}`
    else lines.push({ who, text: s.text.trim() })
  }
  return lines.map((l) => `${l.who}: ${l.text}`).join('\n')
}

// Turns "Name: words" lines into messages, and keeps the notes after ---.
export function parseScript(text) {
  const [script, ...rest] = text.split(/^\s*---\s*$/m)
  const messages = []
  for (const raw of script.split(/\r?\n/)) {
    const l = raw.replace(/^\s*[-*]\s*/, '').replace(/\*\*/g, '').trim()
    const m = /^([^:\[\]]{1,50}):\s*(.+)$/.exec(l)
    if (m) messages.push({ sender: m[1].trim(), text: m[2].trim() })
    else if (messages.length && l) messages[messages.length - 1].text += ` ${l}`
  }
  return { messages, notes: rest.join('\n').trim() }
}

function toSource(title, text, origin) {
  const { messages, notes } = parseScript(text)
  const people = [...new Set(messages.map((m) => m.sender))]
  return {
    id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: title,
    title,
    kind: 'chat',
    platform: 'transcript',
    origin,
    label: `Transcript · ${messages.length} lines · ${people.join(', ')}`,
    messages,
    people,
    notes,
    selected: true,
  }
}

export async function transcribeLink(settings, url, onStatus) {
  if (!isYouTube(url))
    throw new Error('Only YouTube links can be transcribed straight from a link. For TikTok, Instagram, Twitch, Kick or Clapper, save the video to your device and upload it.')
  if (!geminiKey(settings)) throw new Error('Transcribing YouTube links needs a Gemini key (Settings → API keys).')
  const text = await geminiGenerate(settings, { file_data: { file_uri: url.trim() } }, onStatus)
  return toSource(url.trim(), text, url.trim())
}

export async function transcribeFile(settings, file, onStatus) {
  if (geminiKey(settings)) {
    let part
    if (file.size <= 18e6) {
      onStatus?.('Reading the file…')
      part = { inline_data: { mime_type: file.type || 'video/mp4', data: toBase64(await file.arrayBuffer()) } }
    } else part = await geminiUpload(settings, file, onStatus)
    return toSource(file.name, await geminiGenerate(settings, part, onStatus), file.name)
  }
  if (openaiKey(settings)) return toSource(file.name, await openaiDiarize(settings, file, onStatus), file.name)
  throw new Error('Transcribing needs a Gemini or OpenAI key (Settings → API keys).')
}

// A short voice clip (a voice note, a turn in a call) as plain text.
export async function transcribeClip(settings, blob) {
  const mime = (blob.type || 'audio/webm').split(';')[0]
  if (geminiKey(settings)) {
    const res = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(geminiModel(settings))}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey(settings) },
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: mime, data: toBase64(await blob.arrayBuffer()) } }, { text: 'Transcribe exactly what is said in this clip. Reply with the words only. If nothing is said, reply with nothing.' }] }],
        generationConfig: { temperature: 0 },
        safetySettings: GEMINI_SAFETY,
      }),
      signal: AbortSignal.timeout(60000),
    })
    if (res.ok) {
      const json = await res.json()
      return (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim()
    }
    if (!openaiKey(settings)) throw new Error(`Gemini ${res.status}`)
  }
  if (openaiKey(settings)) {
    const ext = /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : /mpeg|mp3/.test(mime) ? 'mp3' : 'webm'
    const form = new FormData()
    form.set('file', new File([blob], `clip.${ext}`, { type: mime }))
    form.set('model', 'gpt-4o-mini-transcribe')
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${openaiKey(settings)}` },
      body: form,
      signal: AbortSignal.timeout(60000),
    })
    if (!res.ok) throw new Error(`OpenAI ${res.status}`)
    return String((await res.json()).text ?? '').trim()
  }
  throw new Error('No transcription key')
}
