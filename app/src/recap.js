// Story exports (Batch 9): turn a chat or a history into
//   - an audio drama: a narrator and everyone's own voice, over a quiet
//     background sound, mixed into one .wav file;
//   - a video recap: its photos and best lines as a short portrait video,
//     recorded from a canvas in the browser.
// Nothing new is invented: the script and the picks only use what was said.
import { completeOnce, messageText, stripHiddenTags, clip } from './main.js'
import { synthesize, speakableText, toneOf, canMakeSounds, soundEffect } from './voice.js'
import { AMBIENCES } from './ambience.js'

const json = (out) => JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))

// ---------- the chat as plain lines ----------
export function chatLines({ messages, characters, userName, limit = 150 }) {
  const out = []
  for (const m of messages) {
    if (m.sender === 'sensory' || m.unsent) continue
    const v = m.versions?.[m.versionIndex ?? 0]
    if (m.sender === 'system') {
      if (m.scene) {
        const t = stripHiddenTags(messageText(m)).trim()
        if (t) out.push({ id: m.id, who: 'Scene', text: t, at: m.createdAt })
      }
      continue
    }
    const who = m.sender === 'user' ? userName : characters.find((c) => c.id === m.characterId)?.name ?? 'Someone'
    const text = stripHiddenTags(messageText(m))
      .replace(/^Sent a (photo|doodle)\.$/, '')
      .trim()
    const imageId = v?.photo?.imageId ?? null
    if (!text && !imageId && !m.image) continue
    out.push({ id: m.id, who, text, imageId, at: m.createdAt, mine: m.sender === 'user' })
  }
  return out.slice(-limit)
}
const transcript = (lines) => lines.map((l, i) => `${i + 1}. ${l.who === 'Scene' ? '(scene)' : `${l.who}:`} ${clip(l.text || '[a photo]', 400)}`).join('\n')

// ---------- audio drama ----------
const SCENES = ['rain', 'storm', 'ocean', 'fire', 'cafe', 'city', 'forest', 'night', 'wind', 'train', 'car', 'plane', 'club', 'room']
export async function dramaScript({ settings, lines, userName, names }) {
  const speakers = ['Narrator', userName, ...names]
  const out = await completeOnce(
    settings,
    'You adapt texting roleplays into short audio dramas. Reply with JSON only.',
    `Here is a chat between ${userName} and ${names.join(', ')}. Turn it into a short audio drama script of 12 to 40 lines.
A narrator sets each scene in a sentence or two (present tense, warm, like an audiobook) and bridges time jumps. The people speak their own lines, smoothed for being read aloud: no emojis, no *actions*, no hashtags, no stage directions inside lines. Keep to what happened in the chat. Don't invent new events, secrets or facts about anyone.
Speaker names, exactly: ${speakers.join(', ')}.
Return {"title":"2 to 6 words","scene":"one of: ${SCENES.join(', ')}","lines":[{"who":"Narrator","text":"..."}]}

The chat:
${transcript(lines)}`,
    4000,
    {
      temperature: 0.7,
      maxAttempts: 3,
      validate: (v) => {
        try {
          const j = json(v)
          return Array.isArray(j.lines) && j.lines.filter((l) => l?.text).length >= 3
        } catch {
          return false
        }
      },
    },
  )
  const j = json(out)
  const known = new Map(speakers.map((s) => [s.toLowerCase(), s]))
  return {
    title: String(j.title || 'Our story').slice(0, 60),
    scene: SCENES.includes(j.scene) ? j.scene : 'room',
    lines: j.lines
      .filter((l) => l?.text)
      .slice(0, 48)
      .map((l) => ({ who: known.get(String(l.who ?? '').toLowerCase()) ?? (String(l.who ?? '').toLowerCase().startsWith('narr') ? 'Narrator' : names.find((n) => n.split(' ')[0].toLowerCase() === String(l.who ?? '').split(' ')[0].toLowerCase()) ?? 'Narrator'), text: String(l.text).slice(0, 500) })),
  }
}

let decoder = null
async function decode(blob, rate) {
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext
  decoder = decoder?.sampleRate === rate ? decoder : new AC(1, 1, rate)
  const data = await blob.arrayBuffer()
  return await new Promise((res, rej) => {
    const p = decoder.decodeAudioData(data, res, rej)
    p?.then?.(res, rej)
  })
}
// A quiet bed of filtered noise when there's no sound-effects key.
function noiseBed(ctx, kind, seconds) {
  const sr = ctx.sampleRate
  const len = Math.ceil(seconds * sr)
  const buf = ctx.createBuffer(1, len, sr)
  const d = buf.getChannelData(0)
  const brown = !['rain', 'storm', 'wind'].includes(kind)
  let last = 0
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1
    if (brown) {
      last = (last + 0.02 * w) / 1.02
      d[i] = last * 3.5
    } else d[i] = w
    if (kind === 'fire' && Math.random() < 0.0004) d[i] += (Math.random() - 0.5) * 1.6
  }
  const src = ctx.createBufferSource()
  src.buffer = buf
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = kind === 'rain' || kind === 'storm' ? 2200 : kind === 'wind' ? 700 : kind === 'ocean' ? 900 : 450
  const g = ctx.createGain()
  g.gain.value = kind === 'rain' || kind === 'storm' ? 0.035 : 0.05
  if (kind === 'ocean') {
    const lfo = ctx.createOscillator()
    const depth = ctx.createGain()
    lfo.frequency.value = 0.12
    depth.gain.value = 0.035
    lfo.connect(depth).connect(g.gain)
    lfo.start(0)
  }
  src.connect(f).connect(g)
  return { src, out: g }
}
function wavOf(buffer) {
  const ch = buffer.getChannelData(0)
  const sr = buffer.sampleRate
  const bytes = new ArrayBuffer(44 + ch.length * 2)
  const v = new DataView(bytes)
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + ch.length * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, sr, true)
  v.setUint32(28, sr * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, ch.length * 2, true)
  for (let i = 0; i < ch.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, ch[i])) * 0x7fff, true)
  return new Blob([bytes], { type: 'audio/wav' })
}

// voices: who → a character-like object for synthesize (the narrator and you
// get stable voices of their own).
export async function makeAudioDrama({ settings, lines, userName, characters, userGender, onProgress = () => {} }) {
  const names = [...new Set(lines.filter((l) => l.who !== userName && l.who !== 'Scene').map((l) => l.who))]
  onProgress({ step: 'Writing the script…', done: 0, total: 1 })
  const script = await dramaScript({ settings, lines, userName, names })
  const cast = new Map([
    ['Narrator', { id: 'narrator-voice', name: 'Narrator', gender: 'male' }],
    [userName, { id: 'you-voice', name: userName, gender: userGender ?? '' }],
    ...names.map((n) => [n, characters.find((c) => c.name === n) ?? { id: n, name: n }]),
  ])
  const RATE = 24000
  const clips = []
  let failed = 0
  let lastError = null
  for (let i = 0; i < script.lines.length; i++) {
    onProgress({ step: `Recording line ${i + 1} of ${script.lines.length}…`, done: i, total: script.lines.length })
    const l = script.lines[i]
    // Emoji shape the tone of a line but aren't read out.
    const said = speakableText(l.text, { ...settings, readActions: false })
      .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!said) continue
    try {
      const { blob } = await synthesize(said, cast.get(l.who) ?? cast.get('Narrator'), settings, undefined, { tone: l.who === 'Narrator' ? null : toneOf(l.text) })
      clips.push({ ...l, buffer: await decode(blob, RATE) })
    } catch (err) {
      failed++
      lastError = err
    }
  }
  if (!clips.length) throw lastError ?? new Error('No voice could read the script')
  onProgress({ step: 'Mixing…', done: script.lines.length, total: script.lines.length })
  const GAP = 0.45
  const lead = 1.6
  const total = lead + clips.reduce((n, c) => n + c.buffer.duration + (c.who === 'Narrator' ? GAP * 1.6 : GAP), 0) + 2
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext
  const ctx = new AC(1, Math.ceil(total * RATE), RATE)
  // The background: a generated loop with a sound-effects key, else filtered noise.
  let bed = null
  if (canMakeSounds(settings) && script.scene !== 'room') {
    try {
      const loop = await decode(await soundEffect(settings, `${AMBIENCES[script.scene]?.prompt ?? script.scene}, continuous ambient background, no music, no voices`, { seconds: 22, loop: true }), RATE)
      const src = ctx.createBufferSource()
      src.buffer = loop
      src.loop = true
      const g = ctx.createGain()
      g.gain.value = 0.22
      src.connect(g)
      bed = { src, out: g }
    } catch {
      bed = null
    }
  }
  bed = bed ?? noiseBed(ctx, script.scene, total)
  const fade = ctx.createGain()
  fade.gain.setValueAtTime(0, 0)
  fade.gain.linearRampToValueAtTime(1, 1.2)
  fade.gain.setValueAtTime(1, Math.max(1.3, total - 2))
  fade.gain.linearRampToValueAtTime(0, total)
  bed.out.connect(fade).connect(ctx.destination)
  bed.src.start(0)
  let t = lead
  for (const c of clips) {
    const s = ctx.createBufferSource()
    s.buffer = c.buffer
    const g = ctx.createGain()
    g.gain.value = c.who === 'Narrator' ? 0.92 : 1
    s.connect(g).connect(ctx.destination)
    s.start(t)
    t += c.buffer.duration + (c.who === 'Narrator' ? GAP * 1.6 : GAP)
  }
  const rendered = await ctx.startRendering()
  return { blob: wavOf(rendered), title: script.title, scene: script.scene, lines: script.lines, seconds: Math.round(total), failed }
}

// ---------- video recap ----------
export async function pickMoments({ settings, lines, userName, names }) {
  const said = lines.filter((l) => l.text && l.who !== 'Scene')
  if (!said.length) return { title: 'Our story', picks: [] }
  try {
    const out = await completeOnce(
      settings,
      'You pick the best moments of a texting story for a short video recap. Reply with JSON only.',
      `A chat between ${userName} and ${names.join(', ')}. Pick the 5 to 8 best lines for a video recap: funny, sweet, dramatic or turning points, in story order, short enough to read in three seconds. Use the line numbers.
Return {"title":"2 to 6 words","lines":[numbers]}

The chat:
${transcript(said)}`,
      500,
      {
        temperature: 0.5,
        maxAttempts: 3,
        validate: (v) => {
          try {
            return Array.isArray(json(v).lines)
          } catch {
            return false
          }
        },
      },
    )
    const j = json(out)
    const picks = [...new Set(j.lines.map(Number).filter((n) => n >= 1 && n <= said.length))].sort((a, b) => a - b).slice(0, 8).map((n) => said[n - 1])
    if (picks.length) return { title: String(j.title || 'Our story').slice(0, 60), picks }
  } catch {
    /* fall back to a simple pick */
  }
  const step = Math.max(1, Math.floor(said.length / 6))
  return { title: 'Our story', picks: said.filter((_, i) => i % step === 0).slice(0, 6) }
}

function loadImage(src) {
  return new Promise((res) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => res(img)
    img.onerror = () => res(null)
    img.src = src
  })
}
function wrap(g, text, width, max) {
  const words = text.split(/\s+/)
  const out = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (g.measureText(next).width > width && line) {
      out.push(line)
      line = w
    } else line = next
  }
  if (line) out.push(line)
  if (out.length > max) {
    out.length = max
    out[max - 1] = `${out[max - 1].replace(/\s+\S*$/, '')}…`
  }
  return out
}
function round(g, x, y, w, h, r) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}
const HUES = [212, 280, 340, 24, 150, 190]
const hueOf = (s) => HUES[[...String(s)].reduce((n, c) => n + c.charCodeAt(0), 0) % HUES.length]

export function recapMime() {
  if (typeof MediaRecorder === 'undefined') return null
  for (const t of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) if (MediaRecorder.isTypeSupported?.(t)) return t
  return ''
}

// slides: [{ kind:'title'|'moment'|'photo'|'end', ... }], each with its seconds.
export async function makeVideoRecap({ settings, lines, images, userName, names, dateRange, onProgress = () => {} }) {
  const mime = recapMime()
  if (mime === null) throw new Error("This browser can't record video")
  onProgress({ step: 'Picking the best moments…', done: 0, total: 1 })
  const { title, picks } = await pickMoments({ settings, lines, userName, names })
  const photos = []
  for (const im of images.slice(-10)) {
    const img = await loadImage(im.src)
    if (img) photos.push({ img, at: im.createdAt ?? 0, id: im.id })
  }
  // Each picked line gets the photo nearest in time (within an hour), and the
  // photos no line claims get their own slide.
  const used = new Set()
  const moments = picks.map((l) => {
    const near = photos.filter((p) => !used.has(p.id) && Math.abs(p.at - l.at) < 3600_000).sort((a, b) => Math.abs(a.at - l.at) - Math.abs(b.at - l.at))[0]
    if (near) used.add(near.id)
    return { kind: 'moment', who: l.who, text: l.text, mine: l.mine, photo: near?.img ?? null, at: l.at, secs: 3.2 }
  })
  const loose = photos.filter((p) => !used.has(p.id)).map((p) => ({ kind: 'photo', photo: p.img, at: p.at, secs: 2.2 }))
  const slides = [{ kind: 'title', secs: 2.6 }, ...[...moments, ...loose].sort((a, b) => a.at - b.at).slice(0, 14), { kind: 'end', secs: 2.4 }]
  const total = slides.reduce((n, s) => n + s.secs, 0)

  const W = 720
  const H = 1280
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const g = canvas.getContext('2d')
  const font = (px, weight = 500) => `${weight} ${px}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
  const cover = (img, k) => {
    const s = Math.max(W / img.width, H / img.height) * k
    const w = img.width * s
    const h = img.height * s
    g.drawImage(img, (W - w) / 2, (H - h) / 2 - (k - 1) * 60, w, h)
  }
  function paint(slide, p) {
    g.globalAlpha = 1
    if (slide.photo) {
      g.fillStyle = '#000'
      g.fillRect(0, 0, W, H)
      cover(slide.photo, 1 + p * 0.08)
      const shade = g.createLinearGradient(0, H * 0.45, 0, H)
      shade.addColorStop(0, 'rgba(0,0,0,0)')
      shade.addColorStop(1, 'rgba(0,0,0,.72)')
      g.fillStyle = shade
      g.fillRect(0, 0, W, H)
    } else {
      const hue = slide.kind === 'moment' ? hueOf(slide.who) : 230
      const bg = g.createLinearGradient(0, 0, W, H)
      bg.addColorStop(0, `hsl(${hue} 55% 22%)`)
      bg.addColorStop(1, `hsl(${(hue + 40) % 360} 60% 12%)`)
      g.fillStyle = bg
      g.fillRect(0, 0, W, H)
    }
    g.textAlign = 'center'
    if (slide.kind === 'title' || slide.kind === 'end') {
      g.fillStyle = '#fff'
      g.font = font(slide.kind === 'title' ? 64 : 52, 700)
      const t = slide.kind === 'title' ? title : 'To be continued…'
      const rows = wrap(g, t, W - 120, 3)
      rows.forEach((r, i) => g.fillText(r, W / 2, H * 0.42 + i * 76 - (rows.length - 1) * 38 + (1 - Math.min(1, p * 3)) * 30))
      g.font = font(30, 400)
      g.fillStyle = 'rgba(255,255,255,.8)'
      g.fillText([userName, ...names].join(' & '), W / 2, H * 0.42 + rows.length * 50 + 40)
      if (slide.kind === 'title' && dateRange) g.fillText(dateRange, W / 2, H * 0.42 + rows.length * 50 + 86)
      if (slide.kind === 'end') {
        g.font = font(24, 400)
        g.fillStyle = 'rgba(255,255,255,.55)'
        g.fillText('💬 Messages', W / 2, H - 90)
      }
    }
    if (slide.kind === 'moment') {
      g.font = font(38, 500)
      const rows = wrap(g, slide.text, W - 170, 6)
      const bh = rows.length * 50 + 40
      const bw = Math.min(W - 80, Math.max(...rows.map((r) => g.measureText(r).width)) + 70)
      const bx = slide.mine ? W - 40 - bw : 40
      const by = (slide.photo ? H - 150 : H / 2 + 40) - bh + (1 - Math.min(1, p * 4)) * 40
      g.globalAlpha = Math.min(1, p * 4)
      g.font = font(26, 600)
      g.textAlign = slide.mine ? 'right' : 'left'
      g.fillStyle = 'rgba(255,255,255,.85)'
      g.fillText(slide.who, slide.mine ? bx + bw - 12 : bx + 12, by - 16)
      round(g, bx, by, bw, bh, 30)
      g.fillStyle = slide.mine ? '#c2e7ff' : '#ffffff'
      g.fill()
      g.fillStyle = '#1f1f1f'
      g.font = font(38, 500)
      g.textAlign = 'left'
      rows.forEach((r, i) => g.fillText(r, bx + 35, by + 62 + i * 50))
      g.globalAlpha = 1
    }
    // Fade in from black at the start of each slide.
    if (p < 0.12 && slide.kind !== 'title') {
      g.fillStyle = `rgba(0,0,0,${1 - p / 0.12})`
      g.fillRect(0, 0, W, H)
    }
  }
  const frameAt = (t) => {
    let at = 0
    for (const s of slides) {
      if (t < at + s.secs) return paint(s, (t - at) / s.secs)
      at += s.secs
    }
    paint(slides.at(-1), 1)
  }
  frameAt(0)
  const stream = canvas.captureStream(30)
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 3_500_000 })
  const chunks = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const done = new Promise((res) => (rec.onstop = res))
  rec.start(500)
  const start = performance.now()
  await new Promise((res) => {
    const id = window.setInterval(() => {
      const t = (performance.now() - start) / 1000
      frameAt(Math.min(t, total))
      onProgress({ step: 'Recording the video…', done: Math.min(t, total), total })
      if (t >= total) {
        window.clearInterval(id)
        res()
      }
    }, 1000 / 30)
  })
  rec.stop()
  await done
  stream.getTracks().forEach((t) => t.stop())
  const type = (mime || chunks[0]?.type || 'video/webm').split(';')[0]
  return { blob: new Blob(chunks, { type }), title, seconds: Math.round(total), slides: slides.length, ext: type.includes('mp4') ? 'mp4' : 'webm' }
}
