// Hold one of their texts a little longer than a normal long-press to see how
// the AI wrote it: the model, how long it took, the full instructions it was
// given, the conversation it saw, the memories it had and what it answered
// before the app cleaned it up. Also: 👍 / 👎 a text to teach them your taste.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { getReplyInfo } from '../replyinfo.js'
import { genAt } from '../gen.js'
import { backDepth, closeTopmost } from '../backstack.js'
import { buzz } from '../haptics.js'
import { Floating } from './Floating.jsx'
import { infoHoldMs } from './ImageInfo.jsx'

// Menus open the card through this event.
export function openReplyInfo(messageId, vi) {
  window.dispatchEvent(new CustomEvent('reply-info', { detail: { messageId, vi } }))
}

// The text bubble of theirs under a finger, if any.
function theirTextAt(el) {
  if (!el?.closest) return null
  if (el.closest('button, a, input, textarea, select, [role=button], .float-layer, .song-card, .location-card')) return null
  const img = el.closest('img')
  if (img && genAt(img.getAttribute('src'))) return null
  if (!el.closest('.bubble.in')) return null
  return el.closest('.bubble-wrap[data-mid]')?.getAttribute('data-mid') ?? null
}

export function ReplyInfoLayer() {
  const app = useApp()
  const [open, setOpen] = useState(null)
  const holdMs = useRef(infoHoldMs(app.settings))
  holdMs.current = infoHoldMs(app.settings)
  const appRef = useRef(app)
  appRef.current = app

  useEffect(() => {
    const onOpen = (e) => setOpen(e.detail)
    window.addEventListener('reply-info', onOpen)
    return () => window.removeEventListener('reply-info', onOpen)
  }, [])

  useEffect(() => {
    let hold = null
    let swallowUntil = 0
    const cancel = () => {
      if (hold) window.clearTimeout(hold.timer)
      hold = null
    }
    const down = (e) => {
      cancel()
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const id = theirTextAt(e.target)
      if (!id) return
      const m = appRef.current.messages.find((x) => x.id === id)
      if (!m || m.sender !== 'character' || m.unsent) return
      const depth = backDepth()
      hold = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        timer: window.setTimeout(() => {
          hold = { ...hold, fired: true }
          // The message menu from the normal long-press gives way.
          while (backDepth() > depth) if (!closeTopmost()) break
          buzz('menu')
          setOpen({ messageId: m.id, vi: m.versionIndex })
        }, holdMs.current),
      }
    }
    const move = (e) => {
      if (hold && !hold.fired && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) cancel()
    }
    const up = (e) => {
      if (!hold || e.pointerId !== hold.id) return
      if (hold.fired) swallowUntil = Date.now() + 450
      cancel()
    }
    const click = (e) => {
      if (Date.now() < swallowUntil) {
        e.preventDefault()
        e.stopPropagation()
        swallowUntil = 0
      }
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointermove', move, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', cancel, true)
    document.addEventListener('click', click, true)
    return () => {
      cancel()
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', cancel, true)
      document.removeEventListener('click', click, true)
    }
  }, [])

  return open ? <ReplyInfoWindow messageId={open.messageId} vi={open.vi} onClose={() => setOpen(null)} /> : null
}

function Block({ label, text, testId, copy, open = true }) {
  const app = useApp()
  if (!text) return null
  const body = <pre className="gi-text">{text}</pre>
  const head = (
    <>
      <span>{label}</span>
      {copy && (
        <button
          type="button"
          className="text-action"
          onClick={async (e) => {
            e.preventDefault()
            try {
              await navigator.clipboard.writeText(text)
              app.showToast('Copied')
            } catch {
              app.showToast("Couldn't copy here. Select the text instead.")
            }
          }}
          data-testid={`${testId}-copy`}
        >
          Copy
        </button>
      )}
    </>
  )
  if (open)
    return (
      <section className="gi-block" data-testid={testId}>
        <div className="gi-label">{head}</div>
        {body}
      </section>
    )
  return (
    <details className="gi-block ri-fold" data-testid={testId}>
      <summary className="gi-label">{head}</summary>
      {body}
    </details>
  )
}

const MEMORY_LABELS = [
  ['selfAll', 'About themselves'],
  ['selfLooks', 'Their looks'],
  ['selfBody', 'Their body and habits'],
  ['selfChat', 'About themselves, in this chat'],
  ['userAll', 'About you'],
  ['userChat', 'About you, in this chat'],
  ['global', 'About you, everywhere'],
]
const MODES = { reply: 'A reply', continue: 'Kept going on their own', swipe: 'Another version (swipe)', regen: 'Another version (swipe)', redirect: 'Redirected by you', spontaneous: 'Texted first' }
const seconds = (ms) => (ms == null ? null : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`)

export function ReplyInfoWindow({ messageId, vi, onClose }) {
  const app = useApp()
  const [info, setInfo] = useState(undefined)
  const [teach, setTeach] = useState(false)
  const message = app.messages.find((m) => m.id === messageId)
  const who = app.characters.find((c) => c.id === message?.characterId)
  const first = who?.name.split(' ')[0] ?? 'They'
  const version = message?.versions?.[vi ?? message.versionIndex]
  useEffect(() => {
    let live = true
    getReplyInfo(messageId, vi ?? message?.versionIndex).then((r) => live && setInfo(r))
    return () => {
      live = false
    }
  }, [messageId, vi])

  const memory = info?.memory
    ? MEMORY_LABELS.map(([k, label]) => (info.memory[k]?.length ? `${label}:\n${info.memory[k].map((n) => `• ${n}`).join('\n')}` : ''))
        .filter(Boolean)
        .join('\n\n')
    : ''
  const convo = (info?.messages ?? []).map((m) => `${m.role === 'assistant' ? '◀' : m.role === 'user' ? '▶' : '•'} ${m.content}`).join('\n\n')
  const facts = info
    ? [
        info.model && `Model: ${info.model}`,
        info.fellBack?.length && `Backup: answered after ${info.fellBack.join(', ')} didn't`,
        info.tier && `Kind: ${info.tier}`,
        seconds(info.ms) && `Took ${seconds(info.ms)}`,
        info.attempts > 1 && `${info.attempts} tries`,
        MODES[info.mode] ?? (info.mode && `Mode: ${info.mode}`),
        info.parts > 1 && `Text ${info.part} of ${info.parts} in a burst`,
        info.at && `Written ${new Date(info.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
      ].filter(Boolean)
    : []
  const rating = message?.rating?.value

  return (
    <Floating
      title="How this text was written"
      onClose={onClose}
      testId="reply-info"
      className="gi-card ri-card"
      footer={
        <button type="button" className="btn primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <blockquote className="ri-quote" data-testid="reply-info-text">
        {(version?.text ?? '').replace(/\[\[[^\]]*\]\]/g, '').trim() || '(no words)'}
      </blockquote>
      <div className="ri-rate" data-testid="reply-info-rate">
        <span>Teach {first}:</span>
        <button type="button" className={`chip ${rating === 'up' ? 'on' : ''}`} onClick={() => app.rateReply(messageId, 'up')} data-testid="ri-up">
          👍 More like this
        </button>
        <button type="button" className={`chip ${rating === 'down' ? 'on' : ''}`} onClick={() => setTeach(true)} data-testid="ri-down">
          👎 Not like this
        </button>
      </div>
      {info === undefined && <p className="hint">Looking…</p>}
      {info === null && (
        <p className="hint" data-testid="reply-info-none">
          The app didn't keep the details for this one: it was written before they were saved, on another device, or long enough ago that it made room for newer ones (the last 200 are kept, on this device only).
        </p>
      )}
      {info && (
        <>
          <ul className="gi-facts ri-facts" data-testid="reply-info-facts">
            {facts.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
          {info.direction && <p className="gi-brief">You asked: “{info.direction}”</p>}
          {info.continuity && (
            <section className="gi-block ri-fixed" data-testid="reply-info-continuity">
              <div className="gi-label">
                <span>🧩 The continuity check changed it</span>
              </div>
              <p className="hint">{info.continuity.why}</p>
              <pre className="gi-text ri-before">{info.continuity.before}</pre>
            </section>
          )}
          <Block label="What it answered, before clean-up" text={info.raw} testId="reply-info-raw" copy />
          <Block label={`Its instructions (${(info.system ?? '').length.toLocaleString()} characters)`} text={info.system} testId="reply-info-system" copy open={false} />
          <Block label={`The conversation it saw (${info.messages?.length ?? 0} messages)`} text={convo} testId="reply-info-convo" open={false} />
          <Block label="What it remembered" text={memory} testId="reply-info-memory" open={false} />
          {info.pinned?.length > 0 && <Block label="Pinned notes" text={info.pinned.map((p) => `📌 ${p}`).join('\n')} testId="reply-info-pinned" open={false} />}
        </>
      )}
      {teach && <TeachDown messageId={messageId} name={first} onClose={() => setTeach(false)} />}
    </Floating>
  )
}

const WHY = ['Too long', 'Too short', 'Out of character', 'Too formal', 'Too much', 'Too flat', 'Repeats itself', 'Forgot something', 'Too many emojis', 'Not a real texter']

// 👎 with a reason, so the lesson is specific.
export function TeachDown({ messageId, name, onClose }) {
  const app = useApp()
  const [why, setWhy] = useState('')
  const done = (reason) => {
    onClose()
    app.rateReply(messageId, 'down', reason)
  }
  return (
    <Floating
      title={`What was off?`}
      onClose={onClose}
      testId="teach-down"
      footer={
        <>
          <button type="button" className="btn" onClick={() => done('')} data-testid="teach-skip">
            Just 👎
          </button>
          <button type="button" className="btn primary" disabled={!why.trim()} onClick={() => done(why)} data-testid="teach-send">
            Teach {name}
          </button>
        </>
      }
    >
      <div className="chip-wrap" data-testid="teach-reasons">
        {WHY.map((w) => (
          <button key={w} type="button" className="chip" onClick={() => done(w)}>
            {w}
          </button>
        ))}
      </div>
      <label className="field">
        Or say it in your words
        <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Too sweet, they'd tease me more…" data-testid="teach-why" />
      </label>
    </Floating>
  )
}
