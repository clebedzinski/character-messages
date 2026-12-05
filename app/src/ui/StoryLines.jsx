// Story pieces drawn inside a chat: scene cards, narration, chapter dividers,
// scenario cards, and the "Previously on…" recap.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { ViewableImage, messageText } from '../main.js'

function hue(s) {
  return [...String(s)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 17)
}

export function SceneCard({ m }) {
  const app = useApp()
  const sc = m.scene
  const img = sc.imageId ? app.images.find((i) => i.id === sc.imageId) : null
  const h = hue(sc.place)
  return (
    <div className={`scene-card ${img?.src ? 'has-pic' : ''}`} data-testid="scene-card" data-mid={m.id} style={{ '--scene-h': h }}>
      {img?.src ? <ViewableImage src={img.src} name={`scene-${sc.place}`} alt={sc.place} className="scene-pic" /> : <div className={`scene-pic blank ${sc.status === 'painting' ? 'painting' : ''}`} />}
      <div className="scene-copy">
        {sc.time && <small>{sc.time}</small>}
        <b>{sc.place}</b>
        {sc.desc && <p>{sc.desc}</p>}
        {sc.status === 'failed' && (
          <button type="button" className="scene-retry" onClick={() => app.paintScene(m.id)}>
            Paint it again
          </button>
        )}
      </div>
    </div>
  )
}

function CallCard({ m }) {
  const app = useApp()
  const [open, setOpen] = useState(false)
  const call = m.call
  const name = (id) => app.characters.find((c) => c.id === id)?.name?.split(' ')[0] ?? 'Them'
  const conv = app.conversations.find((c) => c.id === m.conversationId)
  const them = conv?.characterIds[0]
  if (call.kind !== 'done')
    return (
      <div className={`system-line call-line ${call.kind}`} data-testid="call-line" data-mid={m.id}>
        {messageText(m)}
        {conv?.characterIds.length === 1 && (
          <button type="button" className="link" onClick={() => app.startCall(m.conversationId)} data-testid="call-back">
            Call back
          </button>
        )}
      </div>
    )
  const mins = Math.max(0, Math.round(call.seconds ?? 0))
  return (
    <div className="call-card" data-testid="call-card" data-mid={m.id}>
      <button type="button" className="call-card-head" onClick={() => setOpen(!open)} disabled={!call.lines?.length}>
        <span className="call-card-icon">{call.slept || call.purpose === 'night' ? '🌙' : call.purpose === 'wake' ? '⏰' : call.video ? '🎥' : '📞'}</span>
        <span>
          <b>{call.slept ? 'Fell asleep on a call' : call.purpose === 'wake' ? 'Wake-up call' : call.purpose === 'night' ? 'Goodnight call' : call.video ? 'Video call' : 'Voice call'}</b>
          <small>
            {Math.floor(mins / 60)}:{String(mins % 60).padStart(2, '0')} · {call.direction === 'in' ? 'Incoming' : 'Outgoing'}
            {call.engine && call.engine !== 'turns' ? ' · live' : ''}
          </small>
        </span>
        {!!call.lines?.length && <span className="chev">{open ? '▾' : '▸'}</span>}
      </button>
      {open && (
        <div className="call-transcript" data-testid="call-transcript">
          {call.lines.map((l, i) => (
            <p key={i} className={l.who === 'me' ? 'me' : ''}>
              <b>{l.who === 'me' ? 'You' : name(them)}</b> {l.text}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

export function StoryLine({ m }) {
  if (m.call) return <CallCard m={m} />
  if (m.scene) return <SceneCard m={m} />
  if (m.narration)
    return (
      <p className="narration" data-testid="narration" data-mid={m.id}>
        {messageText(m)}
      </p>
    )
  if (m.timeSkip)
    return (
      <div className="skip-card" data-testid="time-skip-card" data-mid={m.id}>
        <span className="skip-icon" aria-hidden="true">
          ⏩
        </span>
        <span className="skip-copy">
          <b>{m.timeSkip.label}</b>
          {m.timeSkip.summary && <small>{m.timeSkip.summary}</small>}
        </span>
      </div>
    )
  if (m.twistLine)
    return (
      <div className={`twist-line twist-${m.twist ?? 'spicy'}`} data-testid="twist-line" data-mid={m.id}>
        <span>{messageText(m)}</span>
      </div>
    )
  if (m.scenarioCard)
    return (
      <div className="scenario-line" data-testid="scenario-line" data-mid={m.id}>
        {messageText(m)}
      </div>
    )
  const cls = m.dateStart || m.dateEnd || m.datePlan ? 'system-line date-line' : m.gameLine ? 'system-line game-line' : m.countdownLine ? 'system-line countdown-line' : 'system-line'
  return (
    <div className={cls} data-testid="system-line" data-mid={m.id}>
      {messageText(m)}
    </div>
  )
}

export function ChapterDivider({ chapter }) {
  const [open, setOpen] = useState(false)
  return (
    <button type="button" className={`chapter-divider ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} data-testid="chapter-divider">
      <span>
        Chapter {chapter.n} · {chapter.title}
      </span>
      {open && chapter.summary && <small>{chapter.summary}</small>}
    </button>
  )
}

// Shown when you come back to a chat after six hours or more.
export function RecapCard({ conv, messages }) {
  const app = useApp()
  const real = messages.filter((m) => m.sender !== 'system' && m.sender !== 'sensory')
  const last = real.at(-1)
  const staleAtOpen = useRef(null)
  if (staleAtOpen.current === null) staleAtOpen.current = !!last && Date.now() - last.createdAt > 6 * 3_600_000 && real.length >= 8
  const [loading, setLoading] = useState(false)
  const want = app.settings.recaps !== false && staleAtOpen.current
  useEffect(() => {
    if (!want || !last || conv.recap?.forId === last.id) return
    setLoading(true)
    app
      .recapFor(conv.id)
      .catch(() => null)
      .finally(() => setLoading(false))
  }, [want, conv.id])
  if (!want || !last) return null
  const recap = conv.recap?.forId === last.id ? conv.recap : null
  if (recap?.dismissed || (!recap && !loading)) return null
  return (
    <div className="recap-card" data-testid="recap-card">
      <div className="recap-head">
        <b>Previously on…</b>
        <button type="button" className="icon-btn small" aria-label="Dismiss recap" onClick={() => app.dismissRecap(conv.id)} data-testid="recap-dismiss">
          ✕
        </button>
      </div>
      {recap ? <p>{recap.text}</p> : <p className="shimmer-text">Catching you up…</p>}
    </div>
  )
}

export function ChapterList({ conv }) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  const chapters = [...(conv.chapters ?? [])].reverse()
  return (
    <section className="chapters" data-testid="chapters">
      <div className="chapters-head">
        <h2>Chapters</h2>
        <button
          type="button"
          className="text-action"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            app.chapterNow(conv.id).finally(() => setBusy(false))
          }}
          data-testid="chapter-now"
        >
          {busy ? 'Writing…' : 'Make a chapter now'}
        </button>
      </div>
      {chapters.length === 0 && <p className="hint">Every {app.settings.chapterSize ?? 40} messages or so, your story gets a new chapter with a name, a summary and a cover.</p>}
      {chapters.map((ch) => {
        const img = ch.imageId ? app.images.find((i) => i.id === ch.imageId) : null
        return (
          <article key={ch.id} className="chapter-card" data-testid="chapter-card">
            {img?.src ? <ViewableImage src={img.src} name={`chapter-${ch.n}`} alt={ch.title} className="chapter-cover" /> : <div className={`chapter-cover blank ${ch.status === 'painting' ? 'painting' : ''}`} style={{ '--scene-h': hue(ch.title) }} />}
            <div>
              <small>Chapter {ch.n}</small>
              <h3>{ch.title}</h3>
              <p>{ch.summary}</p>
              {ch.status === 'failed' && (
                <button type="button" className="link" onClick={() => app.paintChapter(conv.id, ch.id)}>
                  Paint the cover again
                </button>
              )}
            </div>
          </article>
        )
      })}
    </section>
  )
}
