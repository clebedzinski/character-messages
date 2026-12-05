// Their lives on screen (Batch 7a): the diary, the mood calendar, their notes
// app, and the contact card sections for today's outfit, music, secrets and
// the things that have happened to them. Plus the "pick my outfit" card.
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { isRealPerson, stripHiddenTags, messageText } from '../main.js'
import { dayKey, niceDay, SECRET_STEPS } from '../lives.js'

// ---------- diary ----------
export function DiaryWindow({ character, onClose }) {
  const app = useApp()
  const c = app.characters.find((x) => x.id === character.id) ?? character
  const entries = [...(c.diary ?? [])].reverse()
  const [busy, setBusy] = useState(false)
  const first = c.name.split(' ')[0]
  const today = dayKey()
  const talkedToday = app.messages.some((m) => dayKey(m.createdAt) === today && (m.characterId === c.id || (m.sender === 'user' && app.conversations.find((cv) => cv.id === m.conversationId)?.characterIds.includes(c.id))))
  return (
    <Floating title={`${first}'s diary`} onClose={onClose} testId="diary-window" className="diary-card">
      <p className="hint">Private. After a day you've talked (a few messages or more), {first} writes about it here: what they really thought.</p>
      {talkedToday && !entries.some((e) => e.day === today) && (
        <button
          type="button"
          className="chip"
          disabled={busy}
          data-testid="diary-write-now"
          onClick={() => {
            setBusy(true)
            app.writeDiary(c.id, today, { force: true }).finally(() => setBusy(false))
          }}
        >
          {busy ? `${first} is writing…` : `✍️ Tonight's entry, now`}
        </button>
      )}
      {!entries.length && <p className="float-text">Nothing yet. Come back after a day of texting.</p>}
      <div className="diary">
        {entries.map((e) => (
          <article key={e.id} className="diary-entry" data-testid="diary-entry">
            <header>
              <b>{niceDay(e.day)}</b>
              {e.mood && <span>{e.mood}</span>}
            </header>
            <p>{e.text}</p>
          </article>
        ))}
      </div>
    </Floating>
  )
}

// ---------- mood calendar ----------
export function MoodWindow({ character, onClose }) {
  const app = useApp()
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [picked, setPicked] = useState(null)
  const days = useMemo(() => {
    const map = new Map()
    for (const m of app.messages) {
      if (m.sender !== 'character' || m.characterId !== character.id || m.unsent) continue
      const v = m.versions?.[m.versionIndex]
      if (!v?.mood) continue
      const k = dayKey(m.createdAt)
      if (!map.has(k)) map.set(k, [])
      map.get(k).push({ mood: v.mood, text: stripHiddenTags(messageText(m)), at: m.createdAt, id: m.id, conv: m.conversationId })
    }
    return map
  }, [app.messages, character.id])
  const top = (list) => {
    const n = new Map()
    for (const x of list) n.set(x.mood, (n.get(x.mood) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  }
  const y = month.getFullYear()
  const mo = month.getMonth()
  const lead = (new Date(y, mo, 1).getDay() + 6) % 7
  const count = new Date(y, mo + 1, 0).getDate()
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => dayKey(new Date(y, mo, i + 1)))]
  const inMonth = cells.filter(Boolean).filter((k) => days.has(k))
  const tally = new Map()
  for (const k of inMonth) for (const x of days.get(k)) tally.set(x.mood, (tally.get(x.mood) ?? 0) + 1)
  const moments = picked ? days.get(picked) ?? [] : []
  const first = character.name.split(' ')[0]
  return (
    <Floating title={`${first}'s moods`} onClose={onClose} testId="mood-window">
      <div className="mood-nav">
        <button type="button" className="icon-btn small" aria-label="Previous month" onClick={() => (setMonth(new Date(y, mo - 1, 1)), setPicked(null))}>
          ‹
        </button>
        <b data-testid="mood-month">{month.toLocaleDateString([], { month: 'long', year: 'numeric' })}</b>
        <button type="button" className="icon-btn small" aria-label="Next month" onClick={() => (setMonth(new Date(y, mo + 1, 1)), setPicked(null))}>
          ›
        </button>
      </div>
      <div className="mood-grid" role="grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <small key={`h${i}`}>{d}</small>
        ))}
        {cells.map((k, i) =>
          k ? (
            <button
              key={k}
              type="button"
              className={`mood-day ${days.has(k) ? 'has' : ''} ${picked === k ? 'on' : ''} ${k === dayKey() ? 'today' : ''}`}
              disabled={!days.has(k)}
              onClick={() => setPicked(picked === k ? null : k)}
              data-testid={days.has(k) ? 'mood-day' : undefined}
              aria-label={`${niceDay(k)}${days.has(k) ? `: ${top(days.get(k))}` : ''}`}
            >
              <span>{Number(k.slice(-2))}</span>
              {days.has(k) && <i>{top(days.get(k))}</i>}
            </button>
          ) : (
            <span key={`e${i}`} />
          ),
        )}
      </div>
      {tally.size > 0 && (
        <p className="mood-tally" data-testid="mood-tally">
          {[...tally.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([m, n]) => `${m} ${n}`)
            .join('  ·  ')}
        </p>
      )}
      {!inMonth.length && <p className="hint">No moods this month. Every text of theirs carries one.</p>}
      {picked && (
        <div className="mood-moments" data-testid="mood-moments">
          <b>{niceDay(picked)}</b>
          {moments.map((x) => (
            <button
              key={x.id}
              type="button"
              className="mood-moment"
              onClick={() => {
                onClose()
                app.go({ name: 'chat', id: x.conv, tab: 'chat' })
                window.setTimeout(() => app.setFocus({ messageId: x.id, at: Date.now() }), 300)
              }}
            >
              <span>{x.mood}</span>
              <small>{new Date(x.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>
              <em>{x.text.length > 90 ? `${x.text.slice(0, 89)}…` : x.text}</em>
            </button>
          ))}
        </div>
      )}
    </Floating>
  )
}

// ---------- their notes app ----------
const strike = (t) => t.split(/(~~[^~]+~~)/g).map((part, i) => (/^~~.*~~$/.test(part) ? <s key={i}>{part.slice(2, -2)}</s> : <span key={i}>{part}</span>))
export function NotesWindow({ character, onClose }) {
  const app = useApp()
  const c = app.characters.find((x) => x.id === character.id) ?? character
  const [busy, setBusy] = useState(false)
  const first = c.name.split(' ')[0]
  useEffect(() => {
    if (!c.notesApp || Date.now() - c.notesApp.at > 2 * 86400_000) {
      setBusy(true)
      app.peekNotes(c.id).finally(() => setBusy(false))
    }
  }, [c.id])
  const notes = c.notesApp?.notes ?? []
  return (
    <Floating title={`${first}'s notes`} onClose={onClose} testId="notes-window" className="notes-card">
      <p className="hint">A peek at the notes app on {first}'s phone. Don't tell them you looked.</p>
      {busy && !notes.length && <p className="float-text">Unlocking their phone…</p>}
      <div className="phone-notes">
        {notes.map((n, i) => (
          <article key={i} className="phone-note" data-testid="phone-note">
            <b>
              {n.emoji} {n.title}
            </b>
            <ul>
              {n.lines.map((l, j) => (
                <li key={j}>{strike(l)}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      {c.notesApp && (
        <button
          type="button"
          className="text-action"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            app.peekNotes(c.id, { force: true }).finally(() => setBusy(false))
          }}
          data-testid="notes-again"
        >
          {busy ? 'Peeking…' : `Peek again · seen ${new Date(c.notesApp.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}`}
        </button>
      )}
    </Floating>
  )
}

// ---------- contact card sections ----------
const ago = (t) => {
  const d = Math.round((Date.now() - t) / 86400_000)
  if (d <= 0) return 'today'
  if (d === 1) return 'yesterday'
  if (d < 14) return `${d} days ago`
  if (d < 60) return `${Math.round(d / 7)} weeks ago`
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })
}
export function LivesButtons({ c, onOpen }) {
  return (
    <div className="lives-buttons" data-testid="lives-buttons">
      <button type="button" onClick={() => onOpen('diary')} data-testid="cc-diary">
        <span>📔</span>Diary{c.diary?.length ? <small>{c.diary.length}</small> : null}
      </button>
      <button type="button" onClick={() => onOpen('moods')} data-testid="cc-moods">
        <span>📅</span>Moods
      </button>
      <button type="button" onClick={() => onOpen('notes')} data-testid="cc-notes">
        <span>🗒️</span>Notes
      </button>
    </div>
  )
}
export function TodaySection({ c, first }) {
  const app = useApp()
  const [busy, setBusy] = useState('')
  const real = isRealPerson(c)
  const outfit = !real && c.outfit?.day === dayKey() ? c.outfit : null
  const np = c.nowPlaying
  const run = (k, p) => {
    setBusy(k)
    p.finally(() => setBusy(''))
  }
  return (
    <section className="cc-section" data-testid="cc-today">
      <h2>{first} today</h2>
      {!real && app.settings.outfits !== false && (
        <div className="today-row" data-testid="cc-outfit">
          <span className="today-icon">{outfit?.emoji ?? '👕'}</span>
          <span className="today-copy">
            <small>Wearing</small>
            {outfit ? <b>{outfit.text}</b> : <em className="hint">Not decided yet</em>}
          </span>
          <span className="today-actions">
            {!outfit && (
              <button type="button" className="text-action" disabled={!!busy} onClick={() => run('outfit', app.outfitToday(c.id, { force: true }))} data-testid="cc-outfit-see">
                {busy === 'outfit' ? '…' : 'See'}
              </button>
            )}
            <button
              type="button"
              className="text-action"
              disabled={!!busy}
              data-testid="cc-outfit-help"
              onClick={() =>
                run(
                  'help',
                  app.askOutfit(c.id).then((m) => m && app.go({ name: 'chat', id: m.conversationId, tab: 'chat' })),
                )
              }
            >
              {busy === 'help' ? '…' : 'Help pick'}
            </button>
          </span>
        </div>
      )}
      <div className="today-row" data-testid="cc-now-playing">
        <span className="today-icon">🎵</span>
        <span className="today-copy">
          <small>{np ? `Listening · ${ago(np.at)}` : 'Listening to'}</small>
          {np ? (
            <b>
              {np.title}
              {np.artist ? ` · ${np.artist}` : ''}
            </b>
          ) : (
            <em className="hint">Nothing yet</em>
          )}
        </span>
        <span className="today-actions">
          <button type="button" className="text-action" disabled={!!busy} onClick={() => run('song', app.askNowPlaying(c.id))} data-testid="cc-now-playing-ask">
            {busy === 'song' ? '…' : np ? 'Now?' : 'Ask'}
          </button>
        </span>
      </div>
      {c.playlist?.length > 1 && (
        <details className="fold" data-testid="cc-playlist">
          <summary>Their playlist ({c.playlist.length})</summary>
          <ol className="cc-playlist">
            {[...c.playlist].reverse().map((x, i) => (
              <li key={i}>
                <span>{x.mood || '🎵'}</span>
                <b>{x.title}</b>
                {x.artist && <small>{x.artist}</small>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  )
}
export function SecretsSection({ c, first }) {
  const app = useApp()
  const off = isRealPerson(c) || app.settings.secrets === false
  const st = app.secretState(c.id)
  // Close enough already: their secrets are decided the first time you look.
  useEffect(() => {
    if (!off && !c.secrets?.length && (st.count >= 30 || st.closeness >= 28)) app.makeSecrets(c.id)
  }, [c.id, off])
  if (off) return null
  const list = st.secrets.length ? st.secrets : SECRET_STEPS.map(() => null)
  return (
    <section className="cc-section" data-testid="cc-secrets">
      <h2>Secrets</h2>
      <ul className="cc-secrets">
        {list.map((x, i) => (
          <li key={x?.id ?? i} className={x?.unlocked ? 'open' : ''} data-testid="cc-secret">
            <span>{x?.unlocked ? '🔓' : st.ready && st.ready.id === x?.id ? '🔐' : '🔒'}</span>
            {x?.unlocked ? (
              <span>
                {x.text}
                <small>told you {ago(x.unlockedAt)}</small>
              </span>
            ) : (
              <em>{st.ready && st.ready.id === x?.id ? `${first} is ready to tell you this one` : `Unlocks at closeness ${SECRET_STEPS[i].closeness} or ${SECRET_STEPS[i].messages} messages`}</em>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
export function LifeSection({ c, first }) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  if (isRealPerson(c)) return null
  const events = [...(c.lifeEvents ?? [])].reverse()
  if (app.settings.lifeEvents === false && !events.length) return null
  return (
    <section className="cc-section" data-testid="cc-life">
      <h2>{first}&apos;s life</h2>
      {events.length ? (
        <ol className="life-events">
          {events.map((e) => (
            <li key={e.id} data-testid="life-event">
              <span>{e.emoji}</span>
              <span>
                <b>{e.title}</b>
                <small>
                  {ago(e.at)} · {e.detail}
                </small>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="hint">Every week or so, something happens to {first}: a new job, a move, a pet. They'll tell you about it.</p>
      )}
      <button
        type="button"
        className="text-action"
        disabled={busy}
        data-testid="cc-life-event"
        onClick={() => {
          setBusy(true)
          app.lifeEvent(c.id, { force: true }).finally(() => setBusy(false))
        }}
      >
        {busy ? 'Something is happening…' : '✨ Make something happen'}
      </button>
    </section>
  )
}

// ---------- the "which one?" card in a text ----------
export function OutfitPick({ message }) {
  const app = useApp()
  const p = message.outfitPick
  return (
    <div className="outfit-pick" data-testid="outfit-pick" onPointerDown={(e) => e.stopPropagation()}>
      {p.options.map((o, i) => (
        <button key={i} type="button" className={p.picked === i ? 'on' : p.picked != null ? 'off' : ''} disabled={p.picked != null} onClick={() => app.pickOutfit(message.id, i)} data-testid="outfit-option">
          <span className="outfit-letter">{i === 0 ? 'A' : 'B'}</span>
          <span>{o}</span>
          {p.picked === i && <b>✓</b>}
        </button>
      ))}
    </div>
  )
}
