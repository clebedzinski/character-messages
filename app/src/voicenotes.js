// Voice notes: the audio is kept in IndexedDB (audio store, never trimmed),
// with a small waveform and the length saved on the message.
import { noteDeleted } from './sync.js'
import { getDb, makeId } from './main.js'

let ctx = null
function audioContext() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!AC) return null
  if (!ctx || ctx.state === 'closed') ctx = new AC()
  return ctx
}

function fakePeaks(seed, bars) {
  let h = 2166136261
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return Array.from({ length: bars }, (_, i) => {
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    const wave = 0.45 + 0.35 * Math.sin(i / 3.1) * Math.sin(i / 7.3)
    return Math.round(Math.max(0.12, Math.min(1, wave + ((h >>> 0) % 100) / 400)) * 100) / 100
  })
}

function mediaDuration(blob) {
  return new Promise((resolve) => {
    const a = new Audio()
    const url = URL.createObjectURL(blob)
    const done = (v) => {
      URL.revokeObjectURL(url)
      resolve(Number.isFinite(v) ? v : 0)
    }
    a.preload = 'metadata'
    a.onloadedmetadata = () => {
      if (a.duration === Infinity) {
        // Chrome's recordings report Infinity until you seek past the end.
        a.currentTime = 1e7
        a.ontimeupdate = () => done(a.duration)
      } else done(a.duration)
    }
    a.onerror = () => done(0)
    a.src = url
    setTimeout(() => done(a.duration), 4000)
  })
}

// Bars (0–1) and seconds for a clip.
export async function audioPeaks(blob, bars = 44) {
  try {
    const ac = audioContext()
    if (!ac) throw new Error('no audio')
    const buf = await ac.decodeAudioData(await blob.arrayBuffer())
    const data = buf.getChannelData(0)
    const step = Math.max(1, Math.floor(data.length / bars))
    const raw = []
    for (let b = 0; b < bars; b += 1) {
      let sum = 0
      const from = b * step
      for (let i = from; i < Math.min(data.length, from + step); i += 4) sum += data[i] * data[i]
      raw.push(Math.sqrt(sum / (step / 4)))
    }
    const max = Math.max(...raw, 0.0001)
    return { peaks: raw.map((v) => Math.round(Math.max(0.08, v / max) * 100) / 100), duration: Math.round(buf.duration * 10) / 10 }
  } catch {
    return { peaks: fakePeaks(blob.size, bars), duration: Math.round((await mediaDuration(blob)) * 10) / 10 }
  }
}

export async function saveAudio(blob, prefix = 'vn') {
  const id = makeId(prefix)
  await (await getDb()).put('audio', { id, blob, at: Date.now(), keep: true })
  return id
}
export async function loadAudio(id) {
  try {
    return (await (await getDb()).get('audio', id))?.blob ?? null
  } catch {
    return null
  }
}
export async function deleteAudio(id) {
  try {
    await (await getDb()).delete('audio', id)
    noteDeleted('audio', id)
  } catch {
    /* already gone */
  }
}

export function formatSeconds(s) {
  const t = Math.max(0, Math.round(s || 0))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

export function canRecord() {
  return !!(globalThis.navigator?.mediaDevices?.getUserMedia && globalThis.MediaRecorder)
}

// Records from the microphone. level() is 0–1 for a live meter; the browser's
// own speech recognition (when there is one) listens along for a free
// transcript.
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported?.(m)) ?? ''
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
  const chunks = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const started = Date.now()
  let analyser = null
  let source = null
  try {
    const ac = audioContext()
    if (ac) {
      if (ac.state === 'suspended') ac.resume().catch(() => {})
      source = ac.createMediaStreamSource(stream)
      analyser = ac.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
    }
  } catch {
    analyser = null
  }
  let heard = ''
  let recog = null
  const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
  if (SR) {
    try {
      recog = new SR()
      recog.continuous = true
      recog.interimResults = false
      recog.lang = navigator.language || 'en-US'
      recog.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i += 1) if (e.results[i].isFinal) heard += `${e.results[i][0].transcript} `
      }
      recog.onerror = () => {}
      recog.start()
    } catch {
      recog = null
    }
  }
  rec.start(250)
  const buf = new Uint8Array(256)
  function cleanup() {
    stream.getTracks().forEach((t) => t.stop())
    try {
      source?.disconnect()
    } catch {
      /* fine */
    }
    try {
      recog?.stop()
    } catch {
      /* fine */
    }
  }
  return {
    started,
    level() {
      if (!analyser) return 0.3 + 0.2 * Math.sin(Date.now() / 140)
      analyser.getByteTimeDomainData(buf)
      let sum = 0
      for (const v of buf) sum += ((v - 128) / 128) ** 2
      return Math.min(1, Math.sqrt(sum / buf.length) * 4)
    },
    stop() {
      return new Promise((resolve) => {
        rec.onstop = async () => {
          // Give speech recognition a moment to deliver its last words.
          await new Promise((r) => setTimeout(r, 350))
          cleanup()
          const blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' })
          resolve({ blob, seconds: (Date.now() - started) / 1000, heard: heard.trim() })
        }
        try {
          rec.requestData?.()
        } catch {
          /* fine */
        }
        rec.stop()
      })
    },
    cancel() {
      rec.onstop = null
      try {
        rec.stop()
      } catch {
        /* fine */
      }
      cleanup()
    },
  }
}
