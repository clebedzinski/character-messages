// The cast on screen (Batch 8): the people in a character's life and the
// characters they know (contact card), peeking at the texts between two of
// them, bringing someone into a chat, polls, a group's running jokes, and the
// world book.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { Avatar, isRealPerson } from '../main.js'
import { linkKind, linkKindsFor, groupColor } from '../cast.js'

const face = (c, size = 32) => <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={size} />
const ago = (t) => {
  const d = Math.round((Date.now() - t) / 86400_000)
  return d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`
}

// ---------- people in their life ----------
export function CastSection({ c, first }) {
  const app = useApp()
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState('')
  const real = isRealPerson(c)
  const cast = c.cast ?? []
  if (app.settings.castLife === false && !cast.length) return null
  const run = (what, fn) => {
    setBusy(what)
    Promise.resolve(fn()).finally(() => setBusy(''))
  }
  return (
    <section className="cc-section" data-testid="cc-cast">
      <h2>People in {first}&apos;s life</h2>
      {editing != null ? (
        <>
          <label className="field">
            One person per line: name | who they are | a detail
            <textarea rows={6} value={editing} onChange={(e) => setEditing(e.target.value)} data-testid="cc-cast-edit" placeholder="Maya | sister | always borrowing the car" />
          </label>
          <div className="row-actions">
            <button type="button" className="text-action" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="text-action"
              data-testid="cc-cast-save"
              onClick={() => {
                const rows = editing
                  .split('\n')
                  .map((l) => l.split('|').map((x) => x.trim()))
                  .filter(([name]) => name)
                  .map(([name, role = '', note = '']) => {
                    const old = cast.find((p) => p.name.toLowerCase() === name.toLowerCase())
                    return { ...(old ?? { emoji: '🙂' }), name, role, note }
                  })
                app.saveCast(c.id, rows)
                setEditing(null)
              }}
            >
              Save
            </button>
          </div>
        </>
      ) : cast.length ? (
        <ul className="cast-list" data-testid="cast-list">
          {cast.map((p) => (
            <li key={p.id} data-testid="cast-person">
              <span className="cast-emoji">{p.emoji || '🙂'}</span>
              <div>
                <b>{p.name}</b> <small>{p.role}</small>
                {p.note && <p>{p.note}</p>}
                {p.news && (
                  <p className="cast-news" data-testid="cast-news">
                    🗞️ {p.news} <small>· {ago(p.newsAt ?? Date.now())}</small>
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">
          {real
            ? `Add the people ${first} talks about, so they stay the same every time.`
            : `Family, friends, the coworker they complain about. ${first} keeps their names straight and passes on their news.`}
        </p>
      )}
      {editing == null && (
        <div className="row-actions">
          {!real && app.settings.castLife !== false && (
            <button type="button" className="text-action" disabled={!!busy} data-testid="cc-cast-fill" onClick={() => run('fill', () => app.fillCast(c.id))}>
              {busy === 'fill' ? 'Thinking…' : cast.length ? '✨ More people' : '✨ Fill in their people'}
            </button>
          )}
          {!real && cast.length > 0 && app.settings.castLife !== false && (
            <button type="button" className="text-action" disabled={!!busy} data-testid="cc-cast-news" onClick={() => run('news', () => app.castNews(c.id))}>
              {busy === 'news' ? 'Asking around…' : '🗞️ Any news?'}
            </button>
          )}
          <button type="button" className="text-action" data-testid="cc-cast-edit-open" onClick={() => setEditing(cast.map((p) => [p.name, p.role, p.note].filter((x, i) => x || i < 2).join(' | ')).join('\n'))}>
            Edit
          </button>
        </div>
      )}
    </section>
  )
}

// ---------- characters who know each other ----------
export function LinksSection({ c, first }) {
  const app = useApp()
  const [adding, setAdding] = useState(false)
  const [who, setWho] = useState('')
  const [kind, setKind] = useState('friend')
  const [note, setNote] = useState('')
  const [peek, setPeek] = useState(null)
  const links = (c.links ?? []).map((l) => ({ ...l, other: app.characters.find((x) => x.id === l.with) })).filter((l) => l.other)
  const others = app.characters.filter((x) => x.id !== c.id && !links.some((l) => l.with === x.id)).sort((a, b) => a.name.localeCompare(b.name))
  const target = app.characters.find((x) => x.id === who)
  const kinds = target ? linkKindsFor(c, target) : linkKindsFor(c, c)
  if (!links.length && !others.length) return null
  return (
    <section className="cc-section" data-testid="cc-links">
      <h2>Who {first} knows</h2>
      {links.length > 0 ? (
        <div className="people-rows">
          {links.map((l) => {
            const k = linkKind(l.kind)
            const canPeek = !isRealPerson(c) && !isRealPerson(l.other)
            return (
              <div key={l.with} className="person-row" data-testid="cc-link-row">
                {face(l.other, 36)}
                <span className="grow">
                  {l.other.name}
                  <small className="link-kind">
                    {k.icon} {k.label}
                    {l.note ? ` · ${l.note}` : ''}
                  </small>
                </span>
                {canPeek && (
                  <button type="button" className="text-action" data-testid={`cc-peek-${l.with}`} onClick={() => setPeek(l.other)} title="Read their texts about you">
                    👀 Peek
                  </button>
                )}
                <button type="button" className="link danger-text" data-testid={`cc-unlink-${l.with}`} onClick={() => app.unlinkCharacters(c.id, l.with)} aria-label={`Unlink ${l.other.name}`}>
                  ✕
                </button>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="hint">Connect {first} with your other characters. They&apos;ll mention each other, pass on news, and you can peek at what they text about you.</p>
      )}
      {adding ? (
        <div className="link-form">
          <select value={who} onChange={(e) => setWho(e.target.value)} data-testid="cc-link-who">
            <option value="">Choose someone…</option>
            {others.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <select value={kinds.some((k) => k.id === kind) ? kind : 'friend'} onChange={(e) => setKind(e.target.value)} data-testid="cc-link-kind">
            {kinds.map((k) => (
              <option key={k.id} value={k.id}>
                {k.icon} {k.label}
              </option>
            ))}
          </select>
          <input className="float-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="How they know each other (optional)" data-testid="cc-link-note" maxLength={140} />
          <div className="row-actions">
            <button type="button" className="text-action" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="text-action"
              disabled={!who}
              data-testid="cc-link-add"
              onClick={() => {
                app.linkCharacters(c.id, who, kind, note)
                setAdding(false)
                setWho('')
                setNote('')
              }}
            >
              Connect
            </button>
          </div>
        </div>
      ) : (
        others.length > 0 && (
          <div className="row-actions">
            <button type="button" className="text-action" data-testid="cc-link-open" onClick={() => setAdding(true)}>
              ＋ Connect someone
            </button>
          </div>
        )
      )}
      {peek && <PeekWindow a={c} b={peek} onClose={() => setPeek(null)} />}
    </section>
  )
}

// ---------- peek at their chats ----------
export function PeekWindow({ a, b, onClose }) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  const peek = app.peekOf(a.id, b.id)
  const load = (force) => {
    setBusy(true)
    app.peekChat(a.id, b.id, { force }).finally(() => setBusy(false))
  }
  useEffect(() => {
    if (!peek || Date.now() - peek.at > 86400_000) load(false)
  }, [])
  const msgs = peek?.messages ?? []
  return (
    <Floating title={`${a.name.split(' ')[0]} & ${b.name.split(' ')[0]}`} onClose={onClose} testId="peek-window" className="peek-card">
      <p className="hint">Their private texts. They don&apos;t know you can see this.</p>
      <div className="peek-thread">
        {msgs.map((m, i) => {
          const mine = m.from === a.id
          const who = mine ? a : b
          return (
            <div key={i} className={`peek-msg ${mine ? 'right' : 'left'}`} data-testid="peek-msg">
              {!mine && (i === 0 || msgs[i - 1].from !== m.from) ? face(who, 24) : <span className="peek-gap" />}
              <p>{m.text}</p>
            </div>
          )
        })}
        {busy && <p className="hint peek-loading">Opening their chat…</p>}
        {!busy && !msgs.length && <p className="float-text">Nothing to see yet.</p>}
      </div>
      {peek && (
        <div className="row-actions">
          <small className="hint">Read {ago(peek.at)}</small>
          <button type="button" className="text-action" disabled={busy} data-testid="peek-again" onClick={() => load(true)}>
            ↻ Peek again
          </button>
        </div>
      )}
    </Floating>
  )
}

// ---------- bring someone in ----------
export function BringInWindow({ conversation, onClose }) {
  const app = useApp()
  const [pick, setPick] = useState(null)
  const [scene, setScene] = useState('')
  const [query, setQuery] = useState('')
  const hosts = conversation.characterIds
  const knows = (id) => hosts.some((h) => app.characters.find((x) => x.id === h)?.links?.some((l) => l.with === id))
  const q = query.trim().toLowerCase()
  const people = app.characters.filter((c) => !hosts.includes(c.id) && !c.blocked && (!q || c.name.toLowerCase().includes(q) || c.id === pick)).sort((a, b) => Number(knows(b.id)) - Number(knows(a.id)) || a.name.localeCompare(b.name))
  return (
    <Floating
      title="Bring someone in"
      onClose={onClose}
      testId="bring-in-window"
      footer={
        <button
          type="button"
          className="btn primary wide"
          disabled={!pick}
          data-testid="bring-in-go"
          onClick={() => {
            app.bringIn(conversation.id, pick, scene.trim())
            onClose()
          }}
        >
          🚪 Bring them in
        </button>
      }
    >
      <p className="hint">They drop into this chat for a scene and leave again after a while. You can send them off any time.</p>
      <input className="float-input" placeholder="Search contacts" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="bring-in-search" />
      <div className="pick-list bring-in-list">
        {people.map((c) => (
          <button key={c.id} type="button" className={`pick-row ${pick === c.id ? 'on' : ''}`} onClick={() => setPick(c.id)} data-testid="bring-in-pick">
            {face(c)}
            <span className="grow">{c.name}</span>
            {knows(c.id) && <small className="link-kind">knows them</small>}
          </button>
        ))}
        {!people.length && <p className="float-text">Everyone&apos;s already here.</p>}
      </div>
      <input className="float-input" value={scene} onChange={(e) => setScene(e.target.value)} placeholder="The scene (optional): crashes the date, needs a favor…" data-testid="bring-in-scene" maxLength={200} />
    </Floating>
  )
}
export function CameoPill({ conversation }) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  const id = conversation.cameo?.id
  const c = id && conversation.characterIds.includes(id) ? app.characters.find((x) => x.id === id) : null
  if (!c) return null
  return (
    <span className="cameo-pill" data-testid="cameo-pill">
      {face(c, 20)}
      <span>{c.name.split(' ')[0]} dropped in</span>
      <button
        type="button"
        disabled={busy}
        data-testid="cameo-send-off"
        onClick={() => {
          setBusy(true)
          app.sendOff(conversation.id).finally(() => setBusy(false))
        }}
      >
        {busy ? 'Leaving…' : 'Send off'}
      </button>
    </span>
  )
}

// ---------- polls ----------
export function PollWindow({ conversation, onClose }) {
  const app = useApp()
  const [q, setQ] = useState('')
  const [opts, setOpts] = useState(['', ''])
  const ok = q.trim() && opts.filter((o) => o.trim()).length >= 2
  return (
    <Floating
      title="Poll"
      onClose={onClose}
      testId="poll-window"
      footer={
        <button
          type="button"
          className="btn primary wide"
          disabled={!ok}
          data-testid="poll-post"
          onClick={() => {
            app.createPoll(conversation.id, q, opts)
            onClose()
          }}
        >
          📊 Post poll
        </button>
      }
    >
      <input className="float-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask something" data-testid="poll-question" maxLength={140} />
      {opts.map((o, i) => (
        <input
          key={i}
          className="float-input"
          value={o}
          onChange={(e) => setOpts((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
          placeholder={`Option ${i + 1}`}
          data-testid="poll-option"
          maxLength={60}
        />
      ))}
      {opts.length < 4 && (
        <button type="button" className="text-action" onClick={() => setOpts((all) => [...all, ''])} data-testid="poll-more">
          ＋ Option
        </button>
      )}
      <p className="hint">Everyone in the chat votes in character, then argues about it.</p>
    </Floating>
  )
}
export function PollCard({ message }) {
  const app = useApp()
  const p = message.poll
  const conv = app.conversations.find((x) => x.id === message.conversationId)
  const votes = Object.entries(p.votes ?? {}).filter(([, v]) => v != null)
  const total = votes.length
  return (
    <div className="poll-card" data-testid="poll-card" onPointerDown={(e) => e.stopPropagation()}>
      <b className="poll-q">{p.question}</b>
      {p.options.map((o, i) => {
        const who = votes.filter(([, v]) => v === i).map(([id]) => id)
        const pct = total ? Math.round((who.length / total) * 100) : 0
        return (
          <button key={i} type="button" className={`poll-option ${p.votes?.you === i ? 'mine' : ''}`} onClick={() => app.votePoll(message.id, i)} data-testid="poll-option-row">
            <i style={{ width: `${pct}%` }} />
            <span className="grow">{o}</span>
            <span className="poll-voters" data-testid="poll-voters">
              {who.map((id) => {
                if (id === 'you') return <em key={id}>You</em>
                const c = app.characters.find((x) => x.id === id)
                return c ? (
                  <span key={id} title={p.why?.[id] ? `${c.name}: ${p.why[id]}` : c.name} className="poll-face" style={{ '--who': groupColor(conv, id) ?? undefined }}>
                    {face(c, 18)}
                  </span>
                ) : null
              })}
            </span>
            <b>{total ? `${pct}%` : ''}</b>
          </button>
        )
      })}
      <small className="hint">
        {total} vote{total === 1 ? '' : 's'} · tap to vote
      </small>
    </div>
  )
}

// ---------- running jokes ----------
export function JokesSection({ conversation }) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  if (conversation.characterIds.length < 2) return null
  const jokes = conversation.jokes ?? []
  return (
    <div className="jokes" data-testid="people-jokes">
      <h3>😂 Running jokes</h3>
      {jokes.length ? (
        <ul>
          {jokes.map((j) => (
            <li key={j.text} data-testid="joke">
              <span className="grow">{j.text}</span>
              <button type="button" className="link" aria-label="Forget this joke" onClick={() => app.removeJoke(conversation.id, j.text)}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="float-hint">The group&apos;s inside jokes show up here as they build up, and everyone calls back to them.</p>
      )}
      <button
        type="button"
        className="text-action"
        disabled={busy}
        data-testid="jokes-find"
        onClick={() => {
          setBusy(true)
          app.maybeInsideJokes(conversation.id, { force: true }).finally(() => setBusy(false))
        }}
      >
        {busy ? 'Reading back…' : 'Find them now'}
      </button>
    </div>
  )
}

// ---------- world book ----------
const blank = () => ({ title: '', keys: [], text: '', always: false, on: true })
export function WorldBookWindow({ onClose }) {
  const app = useApp()
  const [entries, setEntries] = useState(() => (app.settings.worldBook ?? []).map((e) => ({ ...e, keyText: (e.keys ?? []).join(', ') })))
  const [open, setOpen] = useState(null)
  const edit = (i, patch) => setEntries((all) => all.map((e, j) => (j === i ? { ...e, ...patch } : e)))
  return (
    <Floating
      title="World book"
      onClose={onClose}
      testId="world-book"
      wide
      footer={
        <>
          <button
            type="button"
            className="btn"
            data-testid="wb-add"
            onClick={() => {
              setEntries((all) => [...all, { ...blank(), keyText: '' }])
              setOpen(entries.length)
            }}
          >
            ＋ Entry
          </button>
          <button
            type="button"
            className="btn primary"
            data-testid="wb-save"
            onClick={() => {
              app.saveWorldBook(entries.map(({ keyText, ...e }) => ({ ...e, keys: keyText.split(',') })))
              app.showToast?.('📚 World book saved')
              onClose()
            }}
          >
            Save
          </button>
        </>
      }
    >
      <p className="hint">Places, groups, history, rules of your world. Every character knows an entry when one of its keywords comes up in the chat (or always, if you pin it).</p>
      {!entries.length && <p className="float-text">No entries yet.</p>}
      {entries.map((e, i) => (
        <div key={e.id ?? `new${i}`} className={`wb-entry ${e.on === false ? 'off' : ''}`} data-testid="wb-entry">
          {open === i ? (
            <>
              <input className="float-input" value={e.title} onChange={(ev) => edit(i, { title: ev.target.value })} placeholder="Title (The Lantern Café)" data-testid="wb-title" maxLength={60} />
              <input className="float-input" value={e.keyText} onChange={(ev) => edit(i, { keyText: ev.target.value })} placeholder="Keywords, comma separated (lantern, café)" data-testid="wb-keys" />
              <textarea rows={4} value={e.text} onChange={(ev) => edit(i, { text: ev.target.value })} placeholder="What everyone knows about it" data-testid="wb-text" maxLength={1500} />
              <label className="wb-check">
                <input type="checkbox" checked={!!e.always} onChange={(ev) => edit(i, { always: ev.target.checked })} data-testid="wb-always" /> Always known (no keyword needed)
              </label>
              <div className="row-actions">
                <button type="button" className="link danger-text" data-testid="wb-delete" onClick={() => setEntries((all) => all.filter((_, j) => j !== i))}>
                  Delete
                </button>
                <button type="button" className="text-action" onClick={() => setOpen(null)}>
                  Done
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="wb-row" onClick={() => setOpen(i)} data-testid="wb-open">
              <b>{e.always ? '📌 ' : ''}{e.title || 'Untitled'}</b>
              <small>{e.keyText || (e.always ? 'always' : 'no keywords')}</small>
              <span className="wb-text">{e.text}</span>
            </button>
          )}
          {open !== i && (
            <label className="wb-on" title="On or off">
              <input type="checkbox" checked={e.on !== false} onChange={(ev) => edit(i, { on: ev.target.checked })} data-testid="wb-on" />
            </label>
          )}
        </div>
      ))}
    </Floating>
  )
}
