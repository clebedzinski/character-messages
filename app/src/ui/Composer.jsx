// Message bar: mic on the left, send on the right. Sending with an empty box
// asks for another message.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { readDraft, writeDraft } from './drafts.js'
import { buzz } from '../haptics.js'
import { IconEmoji, IconImage, IconMic, IconSend } from '../main.js'
import { MediaSheet } from './MediaSheet.jsx'
import { Floating } from './Floating.jsx'
import { useBackHandler } from '../backstack.js'
import { canRecord, startRecording, formatSeconds } from '../voicenotes.js'
import { EFFECTS } from '../effects.js'

export function Composer({ conversationId }) {
  const app = useApp()
  // Unsent text stays as a draft for this chat, even after closing the app.
  const [text, setText] = useState(() => readDraft(conversationId))
  const textRef = useRef(text)
  textRef.current = text
  useEffect(() => {
    const t = window.setTimeout(() => writeDraft(conversationId, text), 250)
    return () => window.clearTimeout(t)
  }, [text, conversationId])
  useEffect(() => () => writeDraft(conversationId, textRef.current), [conversationId])
  const [image, setImage] = useState('')
  const [emoji, setEmoji] = useState(false)
  const [schedule, setSchedule] = useState(false)
  const [wanding, setWanding] = useState(false)
  const fileRef = useRef(null)
  const press = useRef({ timer: 0, long: false })
  // Hold the mic to record a voice message; slide left to cancel.
  const [rec, setRec] = useState(null)
  const recRef = useRef(null)
  const mic = useRef({ timer: 0, x: 0, held: false })
  const [, tick] = useState(0)
  useEffect(() => {
    if (!rec) return
    const id = window.setInterval(() => tick((n) => n + 1), 100)
    return () => window.clearInterval(id)
  }, [rec])
  useEffect(() => () => recRef.current?.ctl?.cancel(), [])
  function micDown(e) {
    if (e.button > 0) return
    mic.current = { timer: 0, x: e.clientX, held: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (!canRecord()) return
    mic.current.timer = window.setTimeout(async () => {
      mic.current.held = true
      buzz('menu')
      try {
        const ctl = await startRecording()
        if (!mic.current.held) return ctl.cancel()
        recRef.current = { ctl, dx: 0 }
        setRec({ at: ctl.started })
      } catch {
        mic.current.held = false
        app.setNotice('The microphone is blocked. Allow it in your browser to send voice messages.')
      }
    }, 350)
  }
  function micMove(e) {
    if (!recRef.current) return
    recRef.current.dx = Math.min(0, e.clientX - mic.current.x)
    tick((n) => n + 1)
  }
  async function micUp() {
    window.clearTimeout(mic.current.timer)
    const held = mic.current.held
    mic.current.held = false
    const r = recRef.current
    recRef.current = null
    setRec(null)
    if (!held) return app.toggleListen()
    if (!r) return
    if (r.dx < -90) {
      r.ctl.cancel()
      buzz('menu')
      return
    }
    const out = await r.ctl.stop()
    buzz('send')
    const reply = app.replyDraft?.convId === conversationId ? app.replyDraft : undefined
    await app.sendVoiceNote(conversationId, out, { quote: reply })
  }
  const typingFor = app.typing?.convId === conversationId
  useBackHandler(app.replyDraft?.convId === conversationId, app.cancelReply)
  // A reply suggestion tapped above the bar lands here, ready to edit.
  useEffect(() => {
    const onFill = (e) => e.detail?.convId === conversationId && setText(e.detail.text)
    window.addEventListener('composer-fill', onFill)
    return () => window.removeEventListener('composer-fill', onFill)
  }, [conversationId])

  async function wand() {
    const before = text
    if (!before.trim() || wanding) return
    setWanding(true)
    try {
      const out = await app.writeMyReply(conversationId, before)
      if (out) {
        setText(out)
        app.showToast('Rewritten in your voice', 5000, { label: 'Undo', run: () => setText(before) })
      }
    } catch (err) {
      app.setNotice(err instanceof Error ? err.message : 'Could not write that.')
    } finally {
      setWanding(false)
    }
  }

  async function sendExtra(extra) {
    setEmoji(false)
    buzz('send')
    const reply = app.replyDraft?.convId === conversationId ? app.replyDraft : undefined
    if (extra.doodleImage) await app.send(conversationId, '', extra.doodleImage, reply, { doodle: true })
    else await app.send(conversationId, '', undefined, reply, extra)
  }

  function sendDown() {
    press.current.long = false
    window.clearTimeout(press.current.timer)
    if (!textRef.current.trim() && !image) return
    press.current.timer = window.setTimeout(() => {
      press.current.long = true
      buzz('menu')
      setSchedule(true)
    }, 520)
  }
  function sendUp() {
    window.clearTimeout(press.current.timer)
  }

  async function submit(options = {}) {
    const body = text
    const pic = image
    setText('')
    writeDraft(conversationId, '')
    setImage('')
    setEmoji(false)
    buzz('send')
    if (!body.trim() && !pic) {
      if (!typingFor) await app.continueChat(conversationId)
      return
    }
    const reply = app.replyDraft?.convId === conversationId ? app.replyDraft : undefined
    await app.send(conversationId, body, pic || undefined, reply, options)
  }

  return (
    <form
      className="composer"
      data-testid="composer"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {app.replyDraft?.convId === conversationId && (
        <div className="reply-bar" data-testid="reply-bar">
          <span className="reply-copy">
            <b>Replying to {app.replyDraft.from}</b>
            <span>{app.replyDraft.text}</span>
          </span>
          <button type="button" aria-label="Cancel reply" onClick={app.cancelReply}>
            ✕
          </button>
        </div>
      )}
      {image && (
        <div className="pending">
          <img src={image} alt="" />
          <button type="button" onClick={() => setImage('')}>
            Remove
          </button>
        </div>
      )}
      {emoji && (
        <MediaSheet
          convId={conversationId}
          onClose={() => setEmoji(false)}
          onEmoji={(e) => {
            setText((t) => t + e)
            app.rememberEmoji(e)
          }}
          onSend={sendExtra}
        />
      )}
      {schedule && (
        <ScheduleDialog
          hasText={!!text.trim()}
          hasImage={!!image}
          onClose={() => setSchedule(false)}
          onSend={(options) => {
            setSchedule(false)
            submit(options)
          }}
          onPick={async (at) => {
            setSchedule(false)
            const reply = app.replyDraft?.convId === conversationId ? app.replyDraft : undefined
            await app.scheduleText(conversationId, text, at, reply)
            setText('')
            writeDraft(conversationId, '')
          }}
        />
      )}
      <button
        className={`mic left ${app.listening ? 'live' : ''} ${rec ? 'recording' : ''}`}
        type="button"
        aria-label={app.listening ? 'Stop listening' : 'Speak (hold to record a voice message)'}
        title="Tap to talk, hold to record a voice message"
        aria-pressed={app.listening}
        data-testid="mic"
        onPointerDown={micDown}
        onPointerMove={micMove}
        onPointerUp={micUp}
        onPointerCancel={micUp}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            app.toggleListen()
          }
        }}
      >
        <IconMic />
      </button>
      {rec && (
        <div className={`rec-bar ${(recRef.current?.dx ?? 0) < -90 ? 'cancel' : ''}`} data-testid="rec-bar">
          <span className="rec-dot" />
          <span className="rec-time">{formatSeconds((Date.now() - rec.at) / 1000)}</span>
          <span className="rec-level">
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} style={{ height: `${20 + Math.round((recRef.current?.ctl.level() ?? 0) * 80 * (0.6 + ((i * 37) % 5) / 10))}%` }} />
            ))}
          </span>
          <span className="rec-hint" style={{ transform: `translateX(${Math.max(-60, recRef.current?.dx ?? 0)}px)` }}>
            {(recRef.current?.dx ?? 0) < -90 ? 'Release to cancel' : '‹ Slide to cancel'}
          </span>
        </div>
      )}
      <div className="pill" style={rec ? { visibility: 'hidden' } : undefined}>
        <textarea
          rows={1}
          placeholder="Text message"
          value={text}
          aria-label="Text message"
          onChange={(e) => {
            setText(e.target.value)
            app.noteTyping()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <button type="button" className="ghost" aria-label="Emoji, GIFs, stickers and gifts" data-testid="emoji-button" onClick={() => setEmoji((v) => !v)}>
          <IconEmoji size={22} />
        </button>
        {text.trim() ? (
          <button type="button" className={`ghost wand-btn ${wanding ? 'working' : ''}`} aria-label="Write my reply" title="Write it for me, in my voice" data-testid="write-my-reply" disabled={wanding} onClick={wand}>
            🪄
          </button>
        ) : (
          <button type="button" className="ghost" aria-label="Photo" onClick={() => fileRef.current?.click()}>
            <IconImage size={22} />
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) app.attachImage(f).then(setImage)
            e.target.value = ''
          }}
        />
      </div>
      <button
        className={`mic send ${!text.trim() && !image ? 'idle' : ''}`}
        type="submit"
        aria-label={text.trim() || image ? 'Send' : 'Get another message'}
        title={text.trim() || image ? 'Send (hold for effects, invisible ink or to schedule)' : 'Empty send: they text again'}
        data-testid="send"
        onPointerDown={sendDown}
        onPointerUp={sendUp}
        onPointerLeave={sendUp}
        onPointerCancel={sendUp}
        onContextMenu={(e) => {
          if (!text.trim() && !image) return
          e.preventDefault()
          window.clearTimeout(press.current.timer)
          press.current.long = true
          setSchedule(true)
        }}
        onClick={(e) => {
          if (press.current.long) {
            e.preventDefault()
            press.current.long = false
          }
        }}
      >
        <IconSend />
      </button>
    </form>
  )
}

function toLocalInput(t) {
  const d = new Date(t)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// Hold the send button: send with an effect or invisible ink, or pick when this text goes out.
function ScheduleDialog({ onPick, onSend, onClose, hasText = true, hasImage = false }) {
  const [effect, setEffect] = useState('')
  const [ink, setInk] = useState(false)
  const [once, setOnce] = useState(false)
  const now = new Date()
  const at = (h, addDays = 0) => {
    const d = new Date(now)
    d.setDate(d.getDate() + addDays)
    d.setHours(h, 0, 0, 0)
    return d.getTime()
  }
  const tonight = at(20) > now.getTime() + 10 * 60_000 ? at(20) : null
  const options = [
    ['In 1 hour', now.getTime() + 3600_000],
    ...(tonight ? [['Tonight, 8:00 PM', tonight]] : []),
    ['Tomorrow, 9:00 AM', at(9, 1)],
    ['Tomorrow, 8:00 PM', at(20, 1)],
  ]
  const [custom, setCustom] = useState(toLocalInput(now.getTime() + 2 * 3600_000))
  return (
    <Floating title="Send with…" onClose={onClose} testId="schedule-dialog">
      <div className="send-fx" role="radiogroup" aria-label="Screen effect">
        {Object.entries(EFFECTS).map(([id, fx]) => (
          <button key={id} type="button" role="radio" aria-checked={effect === id} className={effect === id ? 'on' : ''} onClick={() => setEffect(effect === id ? '' : id)} data-testid={`send-fx-${id}`}>
            <span>{fx.icon}</span>
            <small>{fx.label}</small>
          </button>
        ))}
      </div>
      <label className="toggle-row compact">
        <span className="toggle-copy">
          <span>🫧 Invisible ink</span>
          <small>Hidden under a shimmer until tapped.</small>
        </span>
        <input type="checkbox" className="switch" checked={ink} onChange={(e) => setInk(e.target.checked)} data-testid="send-ink" />
      </label>
      {hasImage && (
        <label className="toggle-row compact">
          <span className="toggle-copy">
            <span>1️⃣ View once</span>
            <small>They get one look at the photo, then it's gone.</small>
          </span>
          <input type="checkbox" className="switch" checked={once} onChange={(e) => setOnce(e.target.checked)} data-testid="send-view-once" />
        </label>
      )}
      <button type="button" className="btn primary" onClick={() => onSend({ ...(effect ? { effect } : {}), ...(ink ? { hidden: true } : {}), ...(once ? { viewOnce: true } : {}) })} data-testid="send-with">
        Send now
      </button>
      {hasText && !hasImage && <p className="send-or">Or schedule it</p>}
      {hasText && !hasImage && <div className="schedule-options">
        {options.map(([label, t]) => (
          <button key={label} type="button" className="schedule-option" onClick={() => onPick(t)}>
            <span>🕒</span> {label}
          </button>
        ))}
      </div>}
      {hasText && !hasImage && <><label className="schedule-custom">
        <span>Pick a date and time</span>
        <input type="datetime-local" value={custom} min={toLocalInput(now.getTime())} onChange={(e) => setCustom(e.target.value)} data-testid="schedule-at" />
      </label>
      <button
        type="button"
        className="btn primary schedule-go"
        data-testid="schedule-confirm"
        onClick={() => {
          const t = new Date(custom).getTime()
          if (Number.isFinite(t) && t > Date.now()) onPick(t)
        }}
      >
        Schedule
      </button></>}
    </Floating>
  )
}
