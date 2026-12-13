// Hidden emotion cues inside a single reply. The model writes [surprised]
// (and the other tags) where the feeling changes. The chat shows the words
// without the tags. Speech reads each stretch in that feeling's voice.

export const EMOTIONS = [
  'surprised',
  'angry',
  'sad',
  'whisper',
  'excited',
  'sarcastic',
  'tender',
  'nervous',
  'laughing',
  'happy',
  'calm',
  'scared',
  'flirty',
  'shouting',
  'thoughtful',
  'hesitant',
  'sleepy',
  'annoyed',
  'warm',
]

export const EMOTION_PRESETS = {
  surprised: { pitch: 1.38, rate: 1.14, volume: 1, pauseMs: 90, instruction: 'sudden, high, and startled' },
  angry: { pitch: 0.78, rate: 1.12, volume: 1, pauseMs: 30, instruction: 'tight, loud, and angry' },
  sad: { pitch: 0.86, rate: 0.86, volume: 0.85, pauseMs: 160, instruction: 'quiet, slow, and close to tears' },
  whisper: { pitch: 1.05, rate: 0.9, volume: 0.55, pauseMs: 80, instruction: 'a real whisper, close to the mic' },
  excited: { pitch: 1.28, rate: 1.18, volume: 1, pauseMs: 40, instruction: 'bright, fast, and delighted' },
  sarcastic: { pitch: 0.92, rate: 0.96, volume: 0.9, pauseMs: 70, instruction: 'dry, arched, and unimpressed' },
  tender: { pitch: 1.04, rate: 0.9, volume: 0.8, pauseMs: 120, instruction: 'soft, warm, and careful' },
  nervous: { pitch: 1.16, rate: 1.08, volume: 0.8, pauseMs: 60, instruction: 'unsteady, a little rushed' },
  laughing: { pitch: 1.22, rate: 1.06, volume: 1, pauseMs: 40, instruction: 'laughing through the words' },
  happy: { pitch: 1.14, rate: 1.04, volume: 0.95, pauseMs: 40, instruction: 'warm and pleased' },
  calm: { pitch: 1, rate: 1, volume: 0.9, pauseMs: 40, instruction: 'steady and easy' },
  scared: { pitch: 1.24, rate: 1.16, volume: 0.85, pauseMs: 50, instruction: 'breathless and frightened' },
  flirty: { pitch: 0.96, rate: 0.92, volume: 0.8, pauseMs: 90, instruction: 'low, teasing, and close' },
  shouting: { pitch: 1.08, rate: 1.1, volume: 1, pauseMs: 20, instruction: 'loud, almost shouting' },
  thoughtful: { pitch: 0.94, rate: 0.88, volume: 0.85, pauseMs: 140, instruction: 'thinking it through, with pauses' },
  hesitant: { pitch: 1.02, rate: 0.84, volume: 0.75, pauseMs: 180, instruction: 'hesitant, trailing off' },
  sleepy: { pitch: 0.88, rate: 0.8, volume: 0.7, pauseMs: 200, instruction: 'sleepy and slow' },
  annoyed: { pitch: 0.9, rate: 1.02, volume: 0.9, pauseMs: 30, instruction: 'clipped and annoyed' },
  warm: { pitch: 1.02, rate: 0.94, volume: 0.88, pauseMs: 70, instruction: 'affectionate and close' },
}

const TAG_SRC = EMOTIONS.join('|')
const tagRe = () => new RegExp(`\\[(${TAG_SRC})\\]`, 'gi')

export const EMOTION_CUE_INSTRUCTIONS = `When your feeling changes in the middle of a text, mark the new feeling with a hidden cue at the exact moment it changes. Use one of these tags and nothing else inside the brackets: ${EMOTIONS.map((e) => `[${e}]`).join(' ')}.
Put the tag immediately before the words that should sound that way. Shift as many times as the text really turns. Example: [surprised] omg i cannot believe that happened!! [angry] and NOW I am furious [sad] ...actually I think I might be a little sad now.
The tags are removed before anyone reads the text. Never explain them, and never use a tag as a word the other person can see.`

export function emotionPreset(name) {
  return EMOTION_PRESETS[String(name || 'calm').toLowerCase()] ?? EMOTION_PRESETS.calm
}

export function stripEmotionCues(text) {
  return String(text ?? '')
    .replace(tagRe(), '')
    .replace(/<prosody\b[^>]*>/gi, '')
    .replace(/<\/prosody>/gi, '')
    .replace(/<break\b[^>]*\/?>/gi, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Ordered stretches of one feeling. A reply with no tags is a single calm stretch.
export function emotionSegments(text) {
  const raw = String(text ?? '')
  const parts = []
  let last = 0
  let emotion = 'calm'
  const tags = tagRe()
  let m
  while ((m = tags.exec(raw))) {
    const chunk = raw.slice(last, m.index)
    const spoken = stripEmotionCues(chunk)
    if (spoken) parts.push({ emotion, text: spoken })
    emotion = m[1].toLowerCase()
    last = m.index + m[0].length
  }
  const rest = stripEmotionCues(raw.slice(last))
  if (rest) parts.push({ emotion, text: rest })
  if (!parts.length && raw.trim()) parts.push({ emotion: 'calm', text: stripEmotionCues(raw) })
  return parts
}

// SSML for one spoken line, using the emotion's pitch, rate and volume.
export function ssmlFor(text, emotion = 'calm', profile) {
  const p = { ...emotionPreset(emotion), ...(profile?.emotions?.[emotion] ?? {}) }
  const rate = `${Math.round(p.rate * 100)}%`
  const pitch = `${p.pitch >= 1 ? '+' : ''}${Math.round((p.pitch - 1) * 50)}%`
  const volume = p.volume >= 0.95 ? 'loud' : p.volume >= 0.75 ? 'medium' : 'soft'
  const body = escapeXml(stripEmotionCues(text))
  const pause = p.pauseMs ? `<break time="${Math.round(p.pauseMs)}ms"/>` : ''
  return `<speak>${pause}<prosody rate="${rate}" pitch="${pitch}" volume="${volume}">${body}</prosody></speak>`
}

export function escapeXml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Prosody for the device voice: character pitch/rate, then the emotion, then a custom preset.
export function prosodyFor(emotion, character, profile) {
  const basePitch = Number(profile?.prosody?.pitch ?? character?.pitch ?? 1) || 1
  const baseRate = Number(profile?.prosody?.rate ?? character?.rate ?? 1) || 1
  const baseVol = Number(profile?.prosody?.volume ?? 1) || 1
  const p = { ...emotionPreset(emotion), ...(profile?.emotions?.[emotion] ?? {}) }
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n))
  return {
    pitch: clamp(basePitch * p.pitch, 0.5, 2),
    rate: clamp(baseRate * p.rate, 0.5, 1.8),
    volume: clamp(baseVol * p.volume, 0.15, 1),
    pauseMs: Math.max(0, Number(p.pauseMs) || 0),
    instruction: p.instruction || emotionPreset(emotion).instruction,
  }
}
