// Ambient sound for a chat's scene, and "hear it for real" for the Hear sense.
// With an ElevenLabs key the sounds are generated (and cached); without one a
// set of small built-in generators makes rain, wind, waves, fire, a café, a
// street, birds, crickets, a train or a club out of filtered noise.
import { canMakeSounds, soundEffect } from './voice.js'

export const AMBIENCES = {
  storm: { label: 'Storm', icon: '⛈️', words: /thunder|lightning|storm|downpour|tempest/, prompt: 'heavy rain with distant rolling thunder' },
  rain: { label: 'Rain', icon: '🌧️', words: /\brain|raining|drizzl|rainy|umbrella|wet street|puddle/, prompt: 'steady rain on a window, gentle and calm' },
  ocean: { label: 'Waves', icon: '🌊', words: /beach|ocean|\bsea\b|seaside|shore|waves|surf|pier|boat|harbou?r|coast/, prompt: 'gentle ocean waves rolling onto a sandy beach' },
  fire: { label: 'Fireplace', icon: '🔥', words: /fireplace|campfire|bonfire|fire pit|hearth|crackl|log cabin|by the fire/, prompt: 'crackling wood fire in a fireplace, cosy' },
  club: { label: 'Club', icon: '🎶', words: /night ?club|\bclub\b|dance floor|\brave\b|concert|\bdj\b|disco/, prompt: 'muffled club music with a deep bass beat and a crowd, heard from inside' },
  cafe: { label: 'Café', icon: '☕', words: /caf[eé]|coffee shop|coffeehouse|restaurant|diner|\bbar\b|\bpub\b|bistro|bakery|tavern|canteen|cafeteria/, prompt: 'busy cafe with quiet chatter, cups and cutlery clinking, espresso machine' },
  train: { label: 'Train', icon: '🚆', words: /\btrain\b|subway|metro|railway|carriage|tram/, prompt: 'inside a moving train, rhythmic wheels on the tracks' },
  car: { label: 'Car', icon: '🚗', words: /\bcar\b|driving|road trip|highway|motorway|backseat|passenger seat|\btaxi\b|\bcab\b/, prompt: 'inside a car driving on a highway, steady engine and road noise' },
  plane: { label: 'Plane', icon: '✈️', words: /\bplane\b|flight|airplane|aeroplane|cabin crew|airport/, prompt: 'airplane cabin at cruising altitude, steady engine hum' },
  city: { label: 'City', icon: '🏙️', words: /street|city|downtown|traffic|sidewalk|pavement|crosswalk|avenue|market|square|plaza/, prompt: 'city street ambience, distant traffic, footsteps and voices' },
  forest: { label: 'Forest', icon: '🌲', words: /forest|woods|park\b|garden|meadow|trail|hike|picnic|birds|orchard|backyard/, prompt: 'forest in the daytime with birdsong and leaves rustling in a light breeze' },
  night: { label: 'Night', icon: '🌙', words: /crickets|countryside|night sky|stars|porch|balcony at night|farm|field|camping|tent/, prompt: 'quiet summer night in the countryside, crickets chirping' },
  wind: { label: 'Wind', icon: '🌬️', words: /wind|windy|mountain|cliff|rooftop|snow|blizzard|desert/, prompt: 'wind blowing across an open landscape' },
  room: { label: 'Room', icon: '🏠', words: /$^/, prompt: 'quiet room tone, soft and still' },
}
const ORDER = ['storm', 'rain', 'ocean', 'fire', 'club', 'cafe', 'train', 'plane', 'car', 'city', 'forest', 'night', 'wind']

export function sceneFromText(text = '') {
  const t = text.toLowerCase()
  return ORDER.find((k) => AMBIENCES[k].words.test(t)) ?? null
}

// The newest scene card says where we are; failing that, what's been said lately.
export function sceneOfChat(messages = []) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.scene) {
      const key = sceneFromText(`${m.scene.place ?? ''} ${m.scene.time ?? ''} ${m.scene.desc ?? ''}`)
      if (key) return { key, text: `${m.scene.place ?? ''}. ${m.scene.desc ?? ''}`.trim() }
      break
    }
  }
  const recent = messages
    .slice(-8)
    .map((m) => m.versions?.[m.versionIndex]?.text ?? m.text ?? '')
    .join(' ')
  const key = sceneFromText(recent)
  return key ? { key, text: AMBIENCES[key].prompt } : null
}

// ---------- the sound engine ----------
let ctx = null
function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}

const buffers = {}
function noise(c, kind = 'white') {
  if (buffers[kind]) return buffers[kind]
  const len = c.sampleRate * 4
  const b = c.createBuffer(1, len, c.sampleRate)
  const d = b.getChannelData(0)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1
    if (kind === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179
      b1 = 0.99332 * b1 + w * 0.0750759
      b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856
      b4 = 0.55 * b4 + w * 0.5329522
      b5 = -0.7616 * b5 - w * 0.016898
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11
      b6 = w * 0.115926
    } else if (kind === 'brown') {
      last = (last + 0.02 * w) / 1.02
      d[i] = last * 3.5
    } else d[i] = w
  }
  return (buffers[kind] = b)
}

// A looping noise source through a filter chain into `out`.
function bed(c, out, { kind = 'pink', type = 'lowpass', freq = 1000, q = 0.7, gain = 0.3 }) {
  const src = c.createBufferSource()
  src.buffer = noise(c, kind)
  src.loop = true
  src.loopStart = Math.random() * 2
  const f = c.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  const g = c.createGain()
  g.gain.value = gain
  src.connect(f).connect(g).connect(out)
  src.start(0, Math.random() * 3)
  return { src, f, g }
}

function lfo(c, target, { rate = 0.1, depth = 0.1, offset }) {
  const o = c.createOscillator()
  o.frequency.value = rate
  const d = c.createGain()
  d.gain.value = depth
  o.connect(d).connect(target)
  if (offset != null) target.value = offset
  o.start()
  return o
}

// A short burst of filtered noise: drips, crackles, clinks, footsteps.
function burst(c, out, { kind = 'white', type = 'bandpass', freq = 3000, q = 1, gain = 0.2, attack = 0.002, decay = 0.05, when = 0 }) {
  const t = c.currentTime + when
  const src = c.createBufferSource()
  src.buffer = noise(c, kind)
  const f = c.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  const g = c.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay)
  src.connect(f).connect(g).connect(out)
  src.start(t, Math.random() * 3)
  src.stop(t + attack + decay + 0.05)
}

function tone(c, out, { freq = 3000, to, type = 'sine', gain = 0.05, attack = 0.005, decay = 0.15, when = 0 }) {
  const t = c.currentTime + when
  const o = c.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + attack + decay)
  const g = c.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay)
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + attack + decay + 0.05)
}

// Calls `fn` at random intervals between `min` and `max` seconds.
function every(min, max, fn) {
  let t = 0
  let live = true
  const next = () => {
    t = window.setTimeout(() => {
      if (!live) return
      try {
        fn()
      } catch {
        /* ignore */
      }
      next()
    }, (min + Math.random() * (max - min)) * 1000)
  }
  next()
  return () => {
    live = false
    window.clearTimeout(t)
  }
}

const BUILT_IN = {
  rain(c, out) {
    bed(c, out, { kind: 'pink', type: 'highpass', freq: 500, gain: 0.32 })
    bed(c, out, { kind: 'white', type: 'lowpass', freq: 7000, gain: 0.05 })
    return [every(0.05, 0.35, () => burst(c, out, { freq: 2500 + Math.random() * 4000, q: 3, gain: 0.04 + Math.random() * 0.06, decay: 0.03 }))]
  },
  storm(c, out) {
    const stops = BUILT_IN.rain(c, out)
    bed(c, out, { kind: 'brown', type: 'lowpass', freq: 300, gain: 0.25 })
    stops.push(
      every(9, 22, () => {
        const g = 0.5 + Math.random() * 0.4
        burst(c, out, { kind: 'brown', type: 'lowpass', freq: 160, q: 0.5, gain: g, attack: 0.25, decay: 3.5 + Math.random() * 2.5 })
        burst(c, out, { kind: 'brown', type: 'lowpass', freq: 400, q: 0.5, gain: g * 0.6, attack: 0.05, decay: 1.2, when: 0.15 })
      }),
    )
    return stops
  },
  ocean(c, out) {
    const a = bed(c, out, { kind: 'brown', type: 'lowpass', freq: 700, gain: 0 })
    lfo(c, a.g.gain, { rate: 0.09, depth: 0.32, offset: 0.36 })
    const b = bed(c, out, { kind: 'pink', type: 'bandpass', freq: 1200, q: 0.4, gain: 0 })
    lfo(c, b.g.gain, { rate: 0.09, depth: 0.08, offset: 0.09 })
    lfo(c, a.f.frequency, { rate: 0.09, depth: 300, offset: 700 })
    return []
  },
  fire(c, out) {
    bed(c, out, { kind: 'brown', type: 'lowpass', freq: 260, gain: 0.45 })
    bed(c, out, { kind: 'pink', type: 'bandpass', freq: 900, q: 0.6, gain: 0.04 })
    return [
      every(0.04, 0.4, () => burst(c, out, { type: 'highpass', freq: 1500 + Math.random() * 3000, gain: 0.05 + Math.random() * 0.2, decay: 0.008 + Math.random() * 0.02 })),
      every(1.5, 5, () => burst(c, out, { type: 'bandpass', freq: 600, q: 0.8, gain: 0.25, decay: 0.12 })),
    ]
  },
  cafe(c, out) {
    const m = bed(c, out, { kind: 'pink', type: 'bandpass', freq: 600, q: 0.8, gain: 0.3 })
    lfo(c, m.g.gain, { rate: 0.23, depth: 0.06, offset: 0.3 })
    bed(c, out, { kind: 'brown', type: 'lowpass', freq: 250, gain: 0.15 })
    return [
      every(0.8, 3.5, () => {
        const f = 2200 + Math.random() * 2600
        tone(c, out, { freq: f, gain: 0.03 + Math.random() * 0.03, decay: 0.25 })
        tone(c, out, { freq: f * 1.51, gain: 0.015, decay: 0.18 })
      }),
      every(25, 60, () => burst(c, out, { kind: 'white', type: 'bandpass', freq: 3500, q: 0.5, gain: 0.06, attack: 0.4, decay: 3 })),
    ]
  },
  club(c, out) {
    bed(c, out, { kind: 'pink', type: 'bandpass', freq: 500, q: 0.7, gain: 0.14 })
    const beat = () => {
      const t0 = 60 / 122
      for (let i = 0; i < 4; i++) tone(c, out, { freq: 110, to: 42, gain: 0.55, attack: 0.004, decay: 0.28, when: i * t0 })
      for (let i = 0; i < 4; i++) burst(c, out, { type: 'highpass', freq: 7000, gain: 0.025, decay: 0.05, when: i * t0 + t0 / 2 })
    }
    beat()
    const id = window.setInterval(beat, (60 / 122) * 4 * 1000)
    return [() => window.clearInterval(id)]
  },
  train(c, out) {
    bed(c, out, { kind: 'brown', type: 'lowpass', freq: 220, gain: 0.5 })
    bed(c, out, { kind: 'pink', type: 'bandpass', freq: 1600, q: 0.6, gain: 0.04 })
    const clack = () => {
      burst(c, out, { kind: 'brown', type: 'lowpass', freq: 500, gain: 0.5, decay: 0.08 })
      burst(c, out, { kind: 'brown', type: 'lowpass', freq: 500, gain: 0.4, decay: 0.08, when: 0.16 })
    }
    const id = window.setInterval(clack, 1150)
    return [() => window.clearInterval(id)]
  },
  car(c, out) {
    const a = bed(c, out, { kind: 'brown', type: 'lowpass', freq: 180, gain: 0.55 })
    lfo(c, a.f.frequency, { rate: 0.05, depth: 30, offset: 180 })
    bed(c, out, { kind: 'pink', type: 'bandpass', freq: 700, q: 0.5, gain: 0.08 })
    return []
  },
  plane(c, out) {
    bed(c, out, { kind: 'brown', type: 'lowpass', freq: 380, gain: 0.5 })
    bed(c, out, { kind: 'pink', type: 'bandpass', freq: 1100, q: 0.5, gain: 0.08 })
    return []
  },
  city(c, out) {
    bed(c, out, { kind: 'brown', type: 'lowpass', freq: 320, gain: 0.35 })
    bed(c, out, { kind: 'pink', type: 'bandpass', freq: 900, q: 0.5, gain: 0.05 })
    return [
      every(4, 11, () => burst(c, out, { kind: 'pink', type: 'bandpass', freq: 500 + Math.random() * 600, q: 0.6, gain: 0.22, attack: 1.4, decay: 2.2 })),
      every(30, 80, () => {
        tone(c, out, { freq: 420, type: 'square', gain: 0.012, attack: 0.02, decay: 0.5 })
        tone(c, out, { freq: 524, type: 'square', gain: 0.01, attack: 0.02, decay: 0.5 })
      }),
      every(0.45, 0.7, () => Math.random() < 0.3 && burst(c, out, { type: 'bandpass', freq: 1200, q: 1.5, gain: 0.03, decay: 0.05 })),
    ]
  },
  forest(c, out) {
    const w = bed(c, out, { kind: 'pink', type: 'bandpass', freq: 800, q: 0.4, gain: 0.07 })
    lfo(c, w.g.gain, { rate: 0.07, depth: 0.04, offset: 0.07 })
    const chirp = () => {
      const base = 2500 + Math.random() * 2500
      const n = 1 + Math.floor(Math.random() * 4)
      for (let i = 0; i < n; i++) tone(c, out, { freq: base, to: base * (0.7 + Math.random() * 0.7), gain: 0.025 + Math.random() * 0.03, attack: 0.01, decay: 0.07 + Math.random() * 0.08, when: i * (0.1 + Math.random() * 0.08) })
    }
    return [every(0.7, 3.2, chirp)]
  },
  night(c, out) {
    bed(c, out, { kind: 'brown', type: 'lowpass', freq: 200, gain: 0.08 })
    const cricket = () => {
      const f = 4300 + Math.random() * 600
      for (let i = 0; i < 3; i++) tone(c, out, { freq: f, gain: 0.012, attack: 0.004, decay: 0.03, when: i * 0.05 })
    }
    return [every(0.35, 0.9, cricket), every(0.5, 1.3, cricket)]
  },
  wind(c, out) {
    const a = bed(c, out, { kind: 'pink', type: 'bandpass', freq: 500, q: 1.2, gain: 0 })
    lfo(c, a.f.frequency, { rate: 0.06, depth: 260, offset: 520 })
    lfo(c, a.g.gain, { rate: 0.045, depth: 0.2, offset: 0.26 })
    bed(c, out, { kind: 'brown', type: 'lowpass', freq: 150, gain: 0.12 })
    return []
  },
  room(c, out) {
    bed(c, out, { kind: 'brown', type: 'lowpass', freq: 180, gain: 0.08 })
    return []
  },
}

function builtIn(key, volume) {
  const c = audio()
  if (!c || !BUILT_IN[key]) return null
  const out = c.createGain()
  out.gain.value = 0
  out.connect(c.destination)
  const stops = BUILT_IN[key](c, out)
  out.gain.linearRampToValueAtTime(volume, c.currentTime + 1.5)
  return {
    out,
    stop(fade = 0.8) {
      stops.forEach((s) => s())
      const t = c.currentTime
      out.gain.cancelScheduledValues(t)
      out.gain.setValueAtTime(out.gain.value, t)
      out.gain.linearRampToValueAtTime(0, t + fade)
      window.setTimeout(() => out.disconnect(), fade * 1000 + 100)
    },
  }
}

async function generated(settings, prompt, { seconds, loop, volume }) {
  const c = audio()
  if (!c) return null
  const blob = await soundEffect(settings, prompt, { seconds, loop })
  const buf = await c.decodeAudioData(await blob.arrayBuffer())
  const src = c.createBufferSource()
  src.buffer = buf
  src.loop = !!loop
  const out = c.createGain()
  out.gain.value = 0
  src.connect(out).connect(c.destination)
  src.start()
  out.gain.linearRampToValueAtTime(volume, c.currentTime + (loop ? 1.5 : 0.05))
  const handle = {
    out,
    ended: new Promise((r) => (src.onended = r)),
    stop(fade = 0.6) {
      const t = c.currentTime
      out.gain.cancelScheduledValues(t)
      out.gain.setValueAtTime(out.gain.value, t)
      out.gain.linearRampToValueAtTime(0, t + fade)
      window.setTimeout(() => {
        try {
          src.stop()
        } catch {
          /* already stopped */
        }
        out.disconnect()
      }, fade * 1000 + 100)
    },
  }
  return handle
}

const useGenerated = (settings) => settings.ambienceEngine !== 'builtin' && canMakeSounds(settings)
const level = (settings) => Math.max(0, Math.min(1, (settings.ambienceVolume ?? 35) / 100))

// ---------- the chat's background ----------
let playing = null // { key, handle, token }
export function currentAmbience() {
  return playing?.key ?? null
}
export async function startAmbience(key, settings) {
  if (playing?.key === key) return playing.handle
  stopAmbience()
  const token = {}
  playing = { key, handle: null, token }
  let handle = null
  if (useGenerated(settings)) {
    try {
      handle = await generated(settings, `${AMBIENCES[key]?.prompt ?? key}, continuous ambient background, no music, no voices up front`, { seconds: 22, loop: true, volume: level(settings) * 0.8 })
    } catch {
      handle = null
    }
  }
  if (playing?.token !== token) {
    handle?.stop(0)
    return null
  }
  handle = handle ?? builtIn(key, level(settings))
  playing.handle = handle
  return handle
}
export function stopAmbience() {
  playing?.handle?.stop()
  playing = null
}
export function setAmbienceVolume(settings) {
  const c = ctx
  if (!c || !playing?.handle) return
  playing.handle.out.gain.setTargetAtTime(level(settings), c.currentTime, 0.2)
}
// Quieter while someone is talking (calls, voice notes) and back after.
export function duckAmbience(on, settings) {
  const c = ctx
  if (!c || !playing?.handle) return
  playing.handle.out.gain.setTargetAtTime(on ? level(settings) * 0.15 : level(settings), c.currentTime, 0.3)
}

// ---------- hear it for real ----------
let sfx = null
export function stopSound() {
  sfx?.stop(0.3)
  sfx = null
}
// Plays the sound a Hear note describes. Resolves when it ends.
export async function playSoundOf(text, settings) {
  stopSound()
  const volume = Math.max(0.2, Math.min(1, (settings.voiceVolume ?? 100) / 100))
  if (useGenerated(settings)) {
    const h = await generated(settings, `Realistic sound, as heard by someone there: ${text}`.slice(0, 440), { seconds: 8, volume })
    sfx = h
    await h.ended
    if (sfx === h) sfx = null
    return { engine: 'elevenlabs' }
  }
  const key = sceneFromText(text) ?? 'room'
  const h = builtIn(key, volume * 0.9)
  if (!h) throw new Error('This browser cannot play sounds.')
  sfx = h
  await new Promise((r) => window.setTimeout(r, 7000))
  if (sfx === h) {
    h.stop(1.2)
    sfx = null
  }
  return { engine: 'builtin', key }
}
