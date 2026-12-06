// Phone and video calls: the incoming-call screen, dialing, "no answer"
// with voicemail, and the call itself.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../store.js'
import { ringtone, ringback, blip, TurnCall, LiveCall, liveProvider, canListen } from '../calls.js'
import { canRecord, startRecording, formatSeconds } from '../voicenotes.js'
import { unlockAudio } from '../voice.js'
import { startAmbience, stopAmbience } from '../ambience.js'
import { buzz } from '../haptics.js'
import { LivingPhoto } from './LivingPhoto.jsx'
import { useBackHandler } from '../backstack.js'

const Icon = {
  phone: <path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1L6.6 10.8Z" />,
  mic: <path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z" />,
  micOff: <path fill="currentColor" d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23A6.9 6.9 0 0 0 19 11Zm-4.02.17c0-.06.02-.11.02-.17V5a3 3 0 0 0-6 0v.18l5.98 5.99ZM4.27 3 3 4.27l6.01 6.01V11a3 3 0 0 0 3 3c.22 0 .44-.03.65-.08l1.66 1.66A5.5 5.5 0 0 1 12 16.1 5.08 5.08 0 0 1 6.7 11H5a7 7 0 0 0 6 6.72V21h2v-3.28a7 7 0 0 0 2.54-.9L19.73 21 21 19.73 4.27 3Z" />,
  speaker: <path fill="currentColor" d="M3 9v6h4l5 5V4L7 9H3Zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.47 4.47 0 0 0 16.5 12ZM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54Z" />,
  video: <path fill="currentColor" d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4Z" />,
  cc: <path fill="currentColor" d="M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm-8 7H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1Zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1Z" />,
  keys: <path fill="currentColor" d="M20 5H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm-9 3h2v2h-2V8Zm0 3h2v2h-2v-2ZM8 8h2v2H8V8Zm0 3h2v2H8v-2Zm-1 2H5v-2h2v2Zm0-3H5V8h2v2Zm9 7H8v-2h8v2Zm0-4h-2v-2h2v2Zm0-3h-2V8h2v2Zm3 3h-2v-2h2v2Zm0-3h-2V8h2v2Z" />,
}
const Svg = ({ i, size = 26 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
    {Icon[i]}
  </svg>
)

export function CallLayer() {
  const app = useApp()
  const call = app.call
  if (!call) return null
  const c = app.characters.find((x) => x.id === call.characterId)
  if (!c) return null
  return createPortal(
    <div className={`call-layer ${call.video ? 'video' : ''}`} data-testid="call-layer">
      {call.phase === 'ringing' && <Incoming call={call} c={c} />}
      {call.phase === 'dialing' && <Dialing call={call} c={c} />}
      {call.phase === 'no-answer' && <NoAnswer call={call} c={c} />}
      {call.phase === 'active' && <ActiveCall key={call.id} call={call} c={c} />}
    </div>,
    document.body,
  )
}

function Backdrop({ c }) {
  return (
    <div className="call-backdrop" aria-hidden="true">
      <LivingPhoto character={c} size={420} />
    </div>
  )
}

function Incoming({ call, c }) {
  const app = useApp()
  useBackHandler(true, () => app.declineCall())
  useEffect(() => {
    const stop = app.settings.muteRingtone ? () => {} : ringtone()
    if (app.settings.vibrate !== false) navigator.vibrate?.([600, 400, 600, 400, 600, 400, 600])
    const t = window.setTimeout(() => app.missedCall(call.convId, call.characterId, call.reason), 30000)
    return () => {
      stop()
      navigator.vibrate?.(0)
      window.clearTimeout(t)
    }
  }, [call.id])
  return (
    <div className="call-screen incoming" data-testid="call-incoming">
      <Backdrop c={c} />
      <div className="call-top">
        <small>{call.purpose === 'wake' ? '⏰ Wake-up call' : call.purpose === 'night' ? '🌙 Goodnight call' : 'Incoming call'}</small>
        <h2>{c.name}</h2>
        <span className="call-sub">Mobile</span>
      </div>
      <div className="call-hero">
        <span className="ring-pulse">
          <LivingPhoto character={c} size={128} />
        </span>
      </div>
      <div className="call-answer">
        <button type="button" className="call-round decline" aria-label="Decline" onClick={() => app.declineCall()} data-testid="call-decline">
          <span className="rot">
            <Svg i="phone" />
          </span>
        </button>
        <button
          type="button"
          className="call-round accept"
          aria-label="Answer"
          onClick={() => {
            unlockAudio()
            buzz('send')
            app.answerCall()
          }}
          data-testid="call-accept"
        >
          <Svg i="phone" />
        </button>
      </div>
    </div>
  )
}

function Dialing({ call, c }) {
  const app = useApp()
  useBackHandler(true, () => app.closeNoAnswer(true))
  useEffect(() => {
    const stop = ringback()
    const t = window.setTimeout(() => (call.willAnswer ? app.answerCall() : app.noAnswer()), (call.willAnswer ? call.ring : 18) * 1000)
    return () => {
      stop()
      window.clearTimeout(t)
    }
  }, [call.id])
  return (
    <div className="call-screen dialing" data-testid="call-dialing">
      <Backdrop c={c} />
      <div className="call-top">
        <small>{call.video ? 'Video calling…' : 'Calling…'}</small>
        <h2>{c.name}</h2>
        <span className="call-sub">Ringing</span>
      </div>
      <div className="call-hero">
        <LivingPhoto character={c} size={128} />
      </div>
      <div className="call-answer one">
        <button type="button" className="call-round decline" aria-label="Cancel call" onClick={() => app.closeNoAnswer(true)} data-testid="call-cancel">
          <span className="rot">
            <Svg i="phone" />
          </span>
        </button>
      </div>
    </div>
  )
}

function NoAnswer({ call, c }) {
  const app = useApp()
  const [rec, setRec] = useState(null)
  const [, tick] = useState(0)
  const ctl = useRef(null)
  useBackHandler(true, () => app.closeNoAnswer(false))
  useEffect(() => {
    if (!rec) return
    const id = window.setInterval(() => tick((n) => n + 1), 200)
    return () => window.clearInterval(id)
  }, [rec])
  useEffect(() => () => ctl.current?.cancel(), [])
  async function toggleRecord() {
    if (ctl.current) {
      const r = ctl.current
      ctl.current = null
      setRec(null)
      const out = await r.stop()
      await app.closeNoAnswer(true)
      await app.sendVoiceNote(call.convId, out, { voicemail: true })
      return
    }
    try {
      ctl.current = await startRecording()
      setRec({ at: Date.now() })
    } catch {
      app.setNotice('The microphone is blocked.')
    }
  }
  return (
    <div className="call-screen no-answer" data-testid="call-no-answer">
      <Backdrop c={c} />
      <div className="call-top">
        <small>{call.busy ? `${c.name.split(' ')[0]} is ${call.busy}` : 'No answer'}</small>
        <h2>{c.name}</h2>
        <span className="call-sub">{rec ? `Recording ${formatSeconds((Date.now() - rec.at) / 1000)}` : `${c.name.split(' ')[0]} didn't pick up`}</span>
      </div>
      <div className="call-hero">
        <LivingPhoto character={c} size={128} />
      </div>
      <div className="call-choices">
        {canRecord() && (
          <button type="button" className={`btn ${rec ? 'danger' : 'primary'}`} onClick={toggleRecord} data-testid="voicemail-record">
            {rec ? '■ Stop and send' : '🎙️ Leave a voicemail'}
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => {
            app.closeNoAnswer(false)
            app.go({ name: 'chat', id: call.convId, tab: 'chat' })
          }}
          data-testid="call-text-instead"
        >
          💬 Text instead
        </button>
        <button type="button" className="btn" onClick={() => app.closeNoAnswer(false)} data-testid="call-close">
          Close
        </button>
      </div>
    </div>
  )
}

function ActiveCall({ call, c }) {
  const app = useApp()
  const [lines, setLines] = useState([])
  const [state, setState] = useState('connecting')
  const [muted, setMuted] = useState(false)
  const [loud, setLoud] = useState(true)
  const [cc, setCc] = useState(app.settings.callCaptions !== false)
  const [typing, setTyping] = useState(!canListen(app.settings))
  const [draft, setDraft] = useState('')
  const [camera, setCamera] = useState(false)
  const [engineKind, setKind] = useState('')
  const kindRef = useRef('')
  const setEngineKind = (k) => {
    kindRef.current = k
    setKind(k)
  }
  const [, tick] = useState(0)
  const engine = useRef(null)
  const started = useRef(Date.now())
  const selfVideo = useRef(null)
  const camStream = useRef(null)
  const linesRef = useRef([])
  const endedRef = useRef(false)
  const captionsEl = useRef(null)

  function hangUp(slept) {
    if (endedRef.current) return
    endedRef.current = true
    engine.current?.end()
    camStream.current?.getTracks().forEach((t) => t.stop())
    if (slept !== true) blip('end')
    app.finishCall({ lines: linesRef.current, seconds: (Date.now() - started.current) / 1000, engine: kindRef.current, slept: slept === true })
  }
  // Sleepy calls hang up by themselves once you've been quiet for a while.
  const sleepySince = useRef(0)
  useEffect(() => {
    sleepySince.current = call.sleepy ? Date.now() : 0
  }, [call.sleepy])
  // Soft rain under a sleepy call (the built-in one: no key spent).
  useEffect(() => {
    if (!call.sleepy || app.settings.sleepRain === false) return
    startAmbience('rain', { ...app.settings, ambienceEngine: 'builtin', ambienceVolume: 22 })
    return () => stopAmbience()
  }, [call.sleepy])
  useEffect(() => {
    if (!call.sleepy) return
    const quiet = (app.settings.sleepQuiet ?? 90) * 1000
    const id = window.setInterval(() => {
      const mine = [...linesRef.current].reverse().find((l) => l.who === 'me')?.at ?? 0
      const busy = engine.current?.talking?.() || engine.current?.state === 'thinking'
      if (!busy && Date.now() - Math.max(mine, sleepySince.current) > quiet) hangUp(true)
    }, 2000)
    return () => window.clearInterval(id)
  }, [call.sleepy, app.settings.sleepQuiet])
  useBackHandler(true, hangUp)

  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 500)
    return () => window.clearInterval(id)
  }, [])
  useEffect(() => {
    captionsEl.current?.scrollTo({ top: 1e6 })
  }, [lines.length])

  // Start the engine: live voice when there's a key for it, otherwise turn by turn.
  useEffect(() => {
    blip('connect')
    started.current = Date.now()
    const onLine = (all) => {
      linesRef.current = [...all]
      setLines([...all])
    }
    const onError = (msg) => app.showToast(msg, 3500)
    const turnBased = () => {
      const t = new TurnCall({
        settings: app.settings,
        character: c,
        reply: (ls, frame, opener) => app.callReply(ls, frame, opener),
        getFrame: grabFrame,
        onLine,
        onState: setState,
        onError,
      })
      engine.current = t
      setEngineKind('turns')
      t.setVolume(loud ? 1 : 0.55)
      t.start({ theySpeakFirst: true })
    }
    const provider = liveProvider(app.settings)
    if (provider) {
      const live = new LiveCall({ provider, settings: app.settings, character: c, instructions: app.callInstructions(), opener: app.callOpener(), onLine, onState: setState, onError })
      engine.current = live
      setEngineKind(provider)
      live.start().catch((err) => {
        if (endedRef.current) return
        live.end()
        app.showToast(`Live voice couldn't connect (${err instanceof Error ? err.message : err}). Using a regular call.`, 4500)
        turnBased()
      })
    } else turnBased()
    return () => {
      if (!endedRef.current) engine.current?.end()
      camStream.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  // Video: your camera in the corner; the character sees stills of it.
  async function toggleCamera() {
    if (camera) {
      camStream.current?.getTracks().forEach((t) => t.stop())
      camStream.current = null
      setCamera(false)
      return
    }
    try {
      camStream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } })
      setCamera(true)
      if (!call.video) app.toggleVideo()
    } catch {
      app.showToast('The camera is blocked', 2500)
    }
  }
  useEffect(() => {
    if (camera && selfVideo.current && camStream.current) selfVideo.current.srcObject = camStream.current
  }, [camera])
  useEffect(() => {
    if (!camera || !(engine.current instanceof LiveCall)) return
    const id = window.setInterval(() => engine.current?.sendFrame?.(grabFrame()), engineKind === 'gemini' ? 2000 : 6000)
    return () => window.clearInterval(id)
  }, [camera, engineKind])
  function grabFrame() {
    const v = selfVideo.current
    if (!v || !camStream.current || !v.videoWidth) return null
    const k = 320 / v.videoWidth
    const cv = document.createElement('canvas')
    cv.width = 320
    cv.height = Math.round(v.videoHeight * k)
    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height)
    return cv.toDataURL('image/jpeg', 0.7)
  }

  const secs = (Date.now() - started.current) / 1000
  const label =
    state === 'connecting'
      ? 'Connecting…'
      : state === 'thinking'
        ? `${c.name.split(' ')[0]} is thinking…`
        : state === 'speaking'
          ? `${c.name.split(' ')[0]} is talking`
          : state === 'muted'
            ? 'Muted'
            : state === 'listening'
              ? 'Listening…'
              : formatSeconds(secs)
  const level = () => engine.current?.level?.() ?? 0
  return (
    <div className={`call-screen active ${call.video ? 'is-video' : ''} ${call.sleepy ? 'sleepy' : ''}`} data-testid="call-active">
      {call.video ? (
        <div className="video-stage" onClick={() => engine.current?.interrupt?.()}>
          <LivingPhoto character={c} size={Math.min(window.innerWidth, 560)} big level={level} />
        </div>
      ) : (
        <Backdrop c={c} />
      )}
      <div className="call-top">
        {!call.video && <small>{call.purpose === 'wake' ? '⏰ Wake-up call' : call.purpose === 'night' ? '🌙 Goodnight call' : engineKind && engineKind !== 'turns' ? 'Live call' : 'Call'}</small>}
        <h2>{c.name}</h2>
        <span className="call-sub" data-testid="call-status">
          {formatSeconds(secs)} · {label}
        </span>
      </div>
      {!call.video && (
        <div className="call-hero" onClick={() => engine.current?.interrupt?.()}>
          <span className={`talk-ring ${state === 'speaking' || engine.current?.talking?.() ? 'on' : ''}`}>
            <LivingPhoto character={c} size={128} />
          </span>
        </div>
      )}
      {call.sleepy && (
        <p className="sleepy-note" data-testid="sleepy-note">
          🌙 Drift off whenever you like. The call hangs up by itself once you&apos;ve been quiet for a while.
        </p>
      )}
      {camera && <video ref={selfVideo} className="self-view" autoPlay playsInline muted data-testid="self-view" />}
      {cc && (
        <div className="captions" ref={captionsEl} data-testid="captions">
          {lines.slice(-6).map((l, i) => (
            <p key={`${l.at}-${i}`} className={l.who === 'me' ? 'me' : 'them'}>
              <b>{l.who === 'me' ? 'You' : c.name.split(' ')[0]}</b> {l.text}
            </p>
          ))}
        </div>
      )}
      {typing && (
        <form
          className="call-type"
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.trim()) return
            engine.current?.sendText(draft)
            setDraft('')
          }}
        >
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Say something…" data-testid="call-input" />
          <button type="submit" className="btn primary" data-testid="call-say">
            Say
          </button>
        </form>
      )}
      <div className="call-controls">
        <button
          type="button"
          className={`call-ctl ${muted ? 'on' : ''}`}
          aria-label={muted ? 'Unmute' : 'Mute'}
          aria-pressed={muted}
          onClick={() => {
            engine.current?.setMuted(!muted)
            setMuted(!muted)
          }}
          data-testid="call-mute"
        >
          <Svg i={muted ? 'micOff' : 'mic'} />
          <small>{muted ? 'Unmute' : 'Mute'}</small>
        </button>
        <button
          type="button"
          className={`call-ctl ${loud ? 'on' : ''}`}
          aria-label="Speaker"
          aria-pressed={loud}
          onClick={() => {
            engine.current?.setVolume(loud ? 0.55 : 1)
            setLoud(!loud)
          }}
          data-testid="call-speaker"
        >
          <Svg i="speaker" />
          <small>Speaker</small>
        </button>
        <button type="button" className={`call-ctl ${camera ? 'on' : ''}`} aria-label="Camera" aria-pressed={camera} onClick={toggleCamera} data-testid="call-camera">
          <Svg i="video" />
          <small>Camera</small>
        </button>
        <button type="button" className={`call-ctl ${cc ? 'on' : ''}`} aria-label="Captions" aria-pressed={cc} onClick={() => setCc(!cc)} data-testid="call-cc">
          <Svg i="cc" />
          <small>Captions</small>
        </button>
        <button type="button" className={`call-ctl ${typing ? 'on' : ''}`} aria-label="Type" aria-pressed={typing} onClick={() => setTyping(!typing)} data-testid="call-keyboard">
          <Svg i="keys" />
          <small>Type</small>
        </button>
        {!call.video && (
          <button type="button" className={`call-ctl ${call.sleepy ? 'on' : ''}`} aria-label="Sleepy" aria-pressed={!!call.sleepy} onClick={() => app.setSleepy(!call.sleepy)} data-testid="call-sleepy">
            <span className="ctl-emoji">🌙</span>
            <small>Sleepy</small>
          </button>
        )}
      </div>
      <div className="call-answer one">
        <button type="button" className="call-round decline" aria-label="End call" onClick={hangUp} data-testid="call-end">
          <span className="rot">
            <Svg i="phone" />
          </span>
        </button>
      </div>
    </div>
  )
}
