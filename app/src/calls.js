// Phone and video calls.
//   TurnCall: you talk, it listens until you stop, the character answers in
//     their AI voice. Works with any chat model.
//   LiveCall: real-time voice models (OpenAI Realtime, Gemini Live) that hear
//     you continuously and stop talking the moment you interrupt.
import { speak, stopVoice, setVoiceVolume, voiceFor } from './voice.js'
import { transcribeClip, canTranscribe } from './transcribe.js'

const AC = () => globalThis.AudioContext || globalThis.webkitAudioContext

// ---------- tones ----------
// Simple synthesized tones so nothing has to be downloaded.
function toneLoop(pattern) {
  const Ctor = AC()
  if (!Ctor) return () => {}
  const ctx = new Ctor()
  let stopped = false
  let timer = 0
  const out = ctx.createGain()
  out.gain.value = 0.18
  out.connect(ctx.destination)
  const run = () => {
    if (stopped) return
    const t0 = ctx.currentTime + 0.02
    for (const n of pattern.notes) {
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t0 + n.at)
      g.gain.linearRampToValueAtTime(n.gain ?? 1, t0 + n.at + 0.015)
      g.gain.setValueAtTime(n.gain ?? 1, t0 + n.at + n.len - 0.04)
      g.gain.linearRampToValueAtTime(0, t0 + n.at + n.len)
      g.connect(out)
      for (const f of n.freqs) {
        const o = ctx.createOscillator()
        o.type = n.type ?? 'sine'
        o.frequency.value = f
        o.connect(g)
        o.start(t0 + n.at)
        o.stop(t0 + n.at + n.len + 0.05)
      }
    }
    timer = window.setTimeout(run, pattern.every * 1000)
  }
  ctx.resume?.().catch(() => {})
  run()
  return () => {
    stopped = true
    window.clearTimeout(timer)
    window.setTimeout(() => ctx.close().catch(() => {}), 80)
  }
}
// The ringtone you hear when they call you: a bright little marimba figure.
export function ringtone() {
  const m = (at, f) => ({ at, len: 0.22, freqs: [f, f * 2], type: 'triangle', gain: 0.9 })
  return toneLoop({ every: 2.6, notes: [m(0, 659), m(0.18, 784), m(0.36, 988), m(0.54, 784), m(0.9, 659), m(1.08, 784), m(1.26, 988), m(1.44, 1175)] })
}
// What you hear while their phone rings.
export function ringback() {
  return toneLoop({ every: 4, notes: [{ at: 0, len: 1.6, freqs: [440, 480], gain: 0.5 }] })
}
export function blip(kind = 'end') {
  const stop = toneLoop({
    every: 99,
    notes:
      kind === 'connect'
        ? [{ at: 0, len: 0.12, freqs: [880], gain: 0.5 }, { at: 0.14, len: 0.16, freqs: [1320], gain: 0.5 }]
        : [{ at: 0, len: 0.18, freqs: [620], gain: 0.5 }, { at: 0.2, len: 0.3, freqs: [440], gain: 0.5 }],
  })
  window.setTimeout(stop, 700)
}

// ---------- microphone ----------
const WORKLET = `class Tap extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('mic-tap',Tap)`
// Streams the microphone as 16-bit PCM at `rate`, in ~100 ms chunks.
async function openMic(rate, onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  const Ctor = AC()
  const ctx = new Ctor()
  await ctx.resume().catch(() => {})
  const source = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 512
  source.connect(analyser)
  const ratio = ctx.sampleRate / rate
  let pending = []
  let pendingLen = 0
  const target = Math.round(rate / 10)
  let muted = false
  const push = (f32) => {
    if (muted) return
    const outLen = Math.floor(f32.length / ratio)
    const pcm = new Int16Array(outLen)
    for (let i = 0; i < outLen; i += 1) {
      const s = Math.max(-1, Math.min(1, f32[Math.floor(i * ratio)]))
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
    }
    pending.push(pcm)
    pendingLen += outLen
    if (pendingLen >= target) {
      const all = new Int16Array(pendingLen)
      let o = 0
      for (const p of pending) {
        all.set(p, o)
        o += p.length
      }
      pending = []
      pendingLen = 0
      onChunk(all)
    }
  }
  let node = null
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    await ctx.audioWorklet.addModule(url)
    node = new AudioWorkletNode(ctx, 'mic-tap')
    node.port.onmessage = (e) => push(e.data)
    source.connect(node)
  } catch {
    node = ctx.createScriptProcessor(2048, 1, 1)
    node.onaudioprocess = (e) => push(e.inputBuffer.getChannelData(0))
    source.connect(node)
    node.connect(ctx.destination)
  }
  const buf = new Uint8Array(256)
  return {
    setMuted(v) {
      muted = v
    },
    level() {
      analyser.getByteTimeDomainData(buf)
      let sum = 0
      for (const v of buf) sum += ((v - 128) / 128) ** 2
      return Math.min(1, Math.sqrt(sum / buf.length) * 4)
    },
    close() {
      stream.getTracks().forEach((t) => t.stop())
      try {
        source.disconnect()
        node?.disconnect()
      } catch {
        /* fine */
      }
      ctx.close().catch(() => {})
    },
  }
}

function toBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let s = ''
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000))
  return btoa(s)
}
function fromBase64Pcm(b64) {
  const bin = atob(b64)
  const u8 = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) u8[i] = bin.charCodeAt(i)
  const i16 = new Int16Array(u8.buffer, 0, Math.floor(u8.length / 2))
  const f32 = new Float32Array(i16.length)
  for (let i = 0; i < i16.length; i += 1) f32[i] = i16[i] / 0x8000
  return f32
}

// Plays streamed PCM back to back; interrupt() drops everything queued.
function makeSpeaker() {
  const Ctor = AC()
  const ctx = new Ctor()
  const gain = ctx.createGain()
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 256
  gain.connect(analyser)
  analyser.connect(ctx.destination)
  let head = 0
  const live = new Set()
  const buf = new Uint8Array(128)
  return {
    ctx,
    play(f32, rate = 24000) {
      if (!f32.length) return
      ctx.resume?.().catch(() => {})
      const b = ctx.createBuffer(1, f32.length, rate)
      b.copyToChannel(f32, 0)
      const src = ctx.createBufferSource()
      src.buffer = b
      src.connect(gain)
      const at = Math.max(ctx.currentTime + 0.03, head)
      src.start(at)
      head = at + b.duration
      live.add(src)
      src.onended = () => live.delete(src)
    },
    talking() {
      return head > ctx.currentTime + 0.05
    },
    interrupt() {
      for (const s of live)
        try {
          s.stop()
        } catch {
          /* fine */
        }
      live.clear()
      head = 0
    },
    setVolume(v) {
      gain.gain.value = v
    },
    level() {
      analyser.getByteTimeDomainData(buf)
      let sum = 0
      for (const v of buf) sum += ((v - 128) / 128) ** 2
      return Math.min(1, Math.sqrt(sum / buf.length) * 5)
    },
    close() {
      this.interrupt()
      ctx.close().catch(() => {})
    },
  }
}

// ---------- which engine ----------
const OPENAI_REALTIME_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar']
export const LIVE_DEFAULTS = {
  openai: 'gpt-realtime',
  gemini: ['gemini-2.5-flash-native-audio-preview-09-2025', 'gemini-live-2.5-flash-preview', 'gemini-2.0-flash-live-001'],
}
function key(settings, p) {
  return (settings.keys?.[p] || settings.voiceKeys?.[p] || '').trim()
}
// 'openai', 'gemini' or null when live voice is off or has no key.
export function liveProvider(settings) {
  const want = settings.liveVoice ?? 'auto'
  if (want === 'off') return null
  if (want === 'openai' || want === 'gemini') return key(settings, want) ? want : null
  return key(settings, 'openai') ? 'openai' : key(settings, 'gemini') ? 'gemini' : null
}
export function canListen(settings) {
  const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
  return !!SR || (!!globalThis.MediaRecorder && canTranscribe(settings))
}

// ---------- turn by turn ----------
export class TurnCall {
  // reply(lines, frame) → Promise<{ text, mood }>; getFrame() → data URL or null
  constructor({ settings, character, reply, getFrame, onLine, onState, onError }) {
    Object.assign(this, { settings, character, reply, getFrame, onLine, onState, onError })
    this.lines = []
    this.state = 'idle'
    this.muted = false
    this.ended = false
    this.volume = 1
  }
  set(state) {
    this.state = state
    this.onState?.(state)
  }
  async start({ theySpeakFirst = true, opener } = {}) {
    if (theySpeakFirst) await this.theirTurn(opener)
    else this.listen()
  }
  async theirTurn(opener) {
    if (this.ended) return
    this.set('thinking')
    let out
    try {
      out = await this.reply(this.lines, this.getFrame?.() ?? null, opener)
    } catch (err) {
      if (this.ended) return
      this.onError?.(err instanceof Error ? err.message : String(err))
      this.listen()
      return
    }
    if (this.ended || !out?.text) return this.listen()
    this.lines.push({ who: 'them', text: out.text, at: Date.now() })
    this.onLine?.(this.lines)
    this.set('speaking')
    setVoiceVolume(this.volume)
    await speak(out.text, this.character, this.settings, undefined, out.mood)
    if (!this.ended) this.listen()
  }
  async heard(text) {
    const t = String(text ?? '').trim()
    if (!t || this.ended) return this.listen()
    this.stopListening()
    this.lines.push({ who: 'me', text: t, at: Date.now() })
    this.onLine?.(this.lines)
    await this.theirTurn()
  }
  sendText(text) {
    this.interrupt()
    this.heard(text)
  }
  // Cut them off: stop the voice and listen.
  interrupt() {
    if (this.state === 'speaking') {
      stopVoice()
      this.listen()
    }
  }
  listen() {
    if (this.ended) return
    this.set(this.muted ? 'muted' : 'listening')
    if (this.muted) return
    this.stopListening()
    const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
    if (SR) {
      const r = new SR()
      r.continuous = false
      r.interimResults = false
      r.lang = navigator.language || 'en-US'
      let got = false
      r.onresult = (e) => {
        const t = [...e.results].map((x) => x[0]?.transcript ?? '').join(' ').trim()
        if (t) {
          got = true
          this.heard(t)
        }
      }
      r.onerror = () => {}
      r.onend = () => {
        if (this.recog === r) this.recog = null
        if (!got && !this.ended && this.state === 'listening') window.setTimeout(() => this.state === 'listening' && !this.recog && this.listen(), 250)
      }
      this.recog = r
      try {
        r.start()
      } catch {
        /* already listening */
      }
      return
    }
    if (globalThis.MediaRecorder && canTranscribe(this.settings)) this.listenWithRecorder()
  }
  // No speech recognition in this browser: record until a pause, then transcribe.
  async listenWithRecorder() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      if (this.ended || this.state !== 'listening') return stream.getTracks().forEach((t) => t.stop())
      const ctx = new (AC())()
      const src = ctx.createMediaStreamSource(stream)
      const an = ctx.createAnalyser()
      an.fftSize = 512
      src.connect(an)
      const rec = new MediaRecorder(stream)
      const chunks = []
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      let spoke = false
      let quietSince = Date.now()
      const buf = new Uint8Array(256)
      const close = () => {
        window.clearInterval(this.vad)
        stream.getTracks().forEach((t) => t.stop())
        ctx.close().catch(() => {})
      }
      rec.onstop = async () => {
        close()
        if (!spoke || this.ended) return
        try {
          this.set('thinking')
          this.heard(await transcribeClip(this.settings, new Blob(chunks, { type: rec.mimeType })))
        } catch (err) {
          this.onError?.(err instanceof Error ? err.message : String(err))
          this.listen()
        }
      }
      rec.start(200)
      this.recorder = rec
      this.vad = window.setInterval(() => {
        an.getByteTimeDomainData(buf)
        let sum = 0
        for (const v of buf) sum += ((v - 128) / 128) ** 2
        const lvl = Math.sqrt(sum / buf.length)
        if (lvl > 0.04) {
          spoke = true
          quietSince = Date.now()
        } else if (spoke && Date.now() - quietSince > 1100) rec.state === 'recording' && rec.stop()
      }, 80)
    } catch (err) {
      this.onError?.('The microphone is blocked. You can still type.')
    }
  }
  stopListening() {
    try {
      this.recog?.abort?.()
    } catch {
      /* fine */
    }
    this.recog = null
    window.clearInterval(this.vad)
    if (this.recorder?.state === 'recording') {
      this.recorder.onstop = null
      this.recorder.stop()
      this.recorder.stream?.getTracks().forEach((t) => t.stop())
    }
    this.recorder = null
  }
  setMuted(v) {
    this.muted = v
    if (v) {
      this.stopListening()
      if (this.state === 'listening') this.set('muted')
    } else if (this.state === 'muted') this.listen()
  }
  setVolume(v) {
    this.volume = v
    setVoiceVolume(v)
  }
  talking() {
    return this.state === 'speaking'
  }
  level() {
    return this.state === 'speaking' ? 0.35 + 0.3 * Math.abs(Math.sin(Date.now() / 120)) : 0
  }
  end() {
    this.ended = true
    this.stopListening()
    stopVoice()
    setVoiceVolume(1)
    this.set('ended')
  }
}

// ---------- real-time voice ----------
export class LiveCall {
  constructor({ provider, settings, character, instructions, opener, onLine, onState, onError }) {
    Object.assign(this, { provider, settings, character, instructions, opener, onLine, onState, onError })
    this.lines = []
    this.mine = ''
    this.theirs = ''
    this.ended = false
    this.muted = false
  }
  set(state) {
    this.state = state
    this.onState?.(state)
  }
  line(who, text) {
    const t = String(text ?? '').trim()
    if (!t) return
    this.lines.push({ who, text: t, at: Date.now() })
    this.onLine?.(this.lines)
  }
  async start() {
    this.set('connecting')
    this.out = makeSpeaker()
    const rate = this.provider === 'openai' ? 24000 : 16000
    await (this.provider === 'openai' ? this.openOpenAI() : this.openGemini())
    this.mic = await openMic(rate, (pcm) => this.sendAudio(pcm))
    this.mic.setMuted(this.muted)
    this.set('live')
  }
  // Resolves once the session is ready; rejects if the socket fails first.
  socket(url, protocols, onOpen, onMessage) {
    return new Promise((resolve, reject) => {
      let settled = false
      let connected = false
      const ws = new WebSocket(url, protocols)
      this.ws = ws
      const done = (fn, ok) => (v) => {
        if (settled) return
        settled = true
        connected = ok
        fn(v)
      }
      this.ready = done(resolve, true)
      const fail = done(reject, false)
      ws.onopen = () => onOpen(ws)
      ws.onmessage = async (e) => {
        const raw = typeof e.data === 'string' ? e.data : await (e.data.text ? e.data.text() : new Response(e.data).text())
        let msg
        try {
          msg = JSON.parse(raw)
        } catch {
          return
        }
        onMessage(msg)
      }
      ws.onerror = () => fail(new Error('Could not connect'))
      ws.onclose = (e) => {
        fail(new Error(e.reason || `Connection closed (${e.code})`))
        if (!this.ended && connected && this.ws === ws) {
          this.onError?.(e.reason || 'The call dropped')
          this.end()
        }
      }
      window.setTimeout(() => fail(new Error('Timed out connecting')), 15000)
    })
  }
  async openOpenAI() {
    const model = this.settings.liveModels?.openai?.trim() || LIVE_DEFAULTS.openai
    const picked = voiceFor(this.character, 'openai')
    const voice = OPENAI_REALTIME_VOICES.includes(picked) ? picked : this.character?.gender === 'male' ? 'cedar' : 'marin'
    await this.socket(
      `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`,
      ['realtime', `openai-insecure-api-key.${key(this.settings, 'openai')}`],
      (ws) =>
        ws.send(
          JSON.stringify({
            type: 'session.update',
            session: {
              type: 'realtime',
              model,
              instructions: this.instructions,
              output_modalities: ['audio'],
              audio: {
                input: {
                  format: { type: 'audio/pcm', rate: 24000 },
                  transcription: { model: 'gpt-4o-mini-transcribe' },
                  turn_detection: { type: 'server_vad', silence_duration_ms: 550, create_response: true, interrupt_response: true },
                },
                output: { format: { type: 'audio/pcm', rate: 24000 }, voice },
              },
            },
          }),
        ),
      (m) => {
        switch (m.type) {
          case 'session.updated':
            if (!this.greeted) {
              this.greeted = true
              this.ws.send(JSON.stringify({ type: 'response.create', response: { instructions: this.opener } }))
              this.ready()
            }
            break
          case 'response.output_audio.delta':
          case 'response.audio.delta':
            this.out.play(fromBase64Pcm(m.delta), 24000)
            break
          case 'response.output_audio_transcript.done':
          case 'response.audio_transcript.done':
            this.line('them', m.transcript)
            break
          case 'conversation.item.input_audio_transcription.completed':
            this.line('me', m.transcript)
            break
          case 'input_audio_buffer.speech_started':
            this.out.interrupt()
            break
          case 'error':
            if (!this.greeted) this.ws.close(4000, m.error?.message ?? 'error')
            else this.onError?.(m.error?.message ?? 'Live voice error')
            break
        }
      },
    )
  }
  async openGemini() {
    const custom = this.settings.liveModels?.gemini?.trim()
    const models = custom ? [custom, ...LIVE_DEFAULTS.gemini] : LIVE_DEFAULTS.gemini
    let last = null
    for (const model of [...new Set(models)]) {
      try {
        await this.openGeminiModel(model)
        return
      } catch (err) {
        last = err
        try {
          this.ws?.close()
        } catch {
          /* fine */
        }
      }
    }
    throw last ?? new Error('Gemini Live is not available')
  }
  openGeminiModel(model) {
    return this.socket(
      `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key(this.settings, 'gemini'))}`,
      undefined,
      (ws) =>
        ws.send(
          JSON.stringify({
            setup: {
              model: `models/${model}`,
              generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceFor(this.character, 'gemini') || 'Puck' } } } },
              systemInstruction: { parts: [{ text: this.instructions }] },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
            },
          }),
        ),
      (m) => {
        if (m.setupComplete) {
          this.ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: this.opener }] }], turnComplete: true } }))
          this.ready()
          return
        }
        const sc = m.serverContent
        if (!sc) return
        for (const p of sc.modelTurn?.parts ?? []) {
          const d = p.inlineData ?? p.inline_data
          if (d?.data && /audio/.test(d.mimeType ?? d.mime_type ?? 'audio')) {
            const rate = Number(/rate=(\d+)/.exec(d.mimeType ?? '')?.[1]) || 24000
            this.out.play(fromBase64Pcm(d.data), rate)
          }
        }
        if (sc.inputTranscription?.text) this.mine += sc.inputTranscription.text
        if (sc.outputTranscription?.text) {
          if (this.mine.trim()) {
            this.line('me', this.mine)
            this.mine = ''
          }
          this.theirs += sc.outputTranscription.text
        }
        if (sc.interrupted) {
          this.out.interrupt()
          if (this.theirs.trim()) this.line('them', `${this.theirs.trim()}—`)
          this.theirs = ''
        }
        if (sc.turnComplete) {
          if (this.mine.trim()) this.line('me', this.mine)
          if (this.theirs.trim()) this.line('them', this.theirs)
          this.mine = ''
          this.theirs = ''
        }
      },
    )
  }
  sendAudio(pcm) {
    if (this.ended || this.ws?.readyState !== 1) return
    const data = toBase64(new Uint8Array(pcm.buffer))
    if (this.provider === 'openai') this.ws.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: data }))
    else this.ws.send(JSON.stringify({ realtimeInput: { audio: { data, mimeType: 'audio/pcm;rate=16000' } } }))
  }
  // A still from your camera during a video call.
  sendFrame(dataUrl) {
    if (this.ended || this.ws?.readyState !== 1 || !dataUrl) return
    const data = dataUrl.split(',')[1]
    if (this.provider === 'gemini') this.ws.send(JSON.stringify({ realtimeInput: { video: { data, mimeType: 'image/jpeg' } } }))
    else this.ws.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_image', image_url: dataUrl }] } }))
  }
  sendText(text) {
    const t = String(text ?? '').trim()
    if (!t || this.ws?.readyState !== 1) return
    this.out.interrupt()
    this.line('me', t)
    if (this.provider === 'openai') {
      this.ws.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: t }] } }))
      this.ws.send(JSON.stringify({ type: 'response.create' }))
    } else this.ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: t }] }], turnComplete: true } }))
  }
  interrupt() {
    this.out?.interrupt()
  }
  setMuted(v) {
    this.muted = v
    this.mic?.setMuted(v)
  }
  setVolume(v) {
    this.out?.setVolume(v)
  }
  talking() {
    return !!this.out?.talking()
  }
  level() {
    return this.out?.level() ?? 0
  }
  end() {
    if (this.ended) return
    this.ended = true
    if (this.theirs.trim()) this.line('them', this.theirs)
    if (this.mine.trim()) this.line('me', this.mine)
    try {
      this.ws?.close()
    } catch {
      /* fine */
    }
    this.mic?.close()
    this.out?.close()
    this.set('ended')
  }
}
