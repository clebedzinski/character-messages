// Memory windows: what a character remembers about themselves and about you,
// for this chat or all chats, plus what every character knows about you.
import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { Avatar, isRealPerson, keepsNonSexual } from '../main.js'
import { Floating } from './Floating.jsx'
import { ago } from '../recall.js'

export function NoteList({ notes, onAdd, onEdit, onDelete, placeholder, testId }) {
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(null)
  const [value, setValue] = useState('')
  return (
    <div className="note-list" data-testid={testId}>
      {notes.length === 0 && <p className="float-hint">Nothing yet.</p>}
      {notes.map((n) =>
        editing === n.id ? (
          <form
            key={n.id}
            className="note-row editing"
            onSubmit={(e) => {
              e.preventDefault()
              onEdit(n.id, value)
              setEditing(null)
            }}
          >
            <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => (onEdit(n.id, value), setEditing(null))} />
          </form>
        ) : (
          <div key={n.id} className="note-row">
            <button
              type="button"
              className="note-text"
              onClick={() => {
                setEditing(n.id)
                setValue(n.text)
              }}
              title="Tap to edit"
            >
              {n.auto && <span className="note-auto" title="Noticed in conversation">✨</span>}
              {n.imported && <span className="note-auto" title="From the import">📥</span>}
              {n.text}
            </button>
            <button type="button" className="note-x" aria-label="Forget" onClick={() => onDelete(n.id)}>
              ✕
            </button>
          </div>
        ),
      )}
      <form
        className="note-add"
        onSubmit={(e) => {
          e.preventDefault()
          if (!draft.trim()) return
          onAdd(draft)
          setDraft('')
        }}
      >
        <input value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" disabled={!draft.trim()}>
          Add
        </button>
      </form>
    </div>
  )
}

function Scope({ value, onChange, testId }) {
  return (
    <div className="scope-seg" data-testid={testId}>
      <button type="button" className={value === 'chat' ? 'on' : ''} onClick={() => onChange('chat')}>
        in this chat..
      </button>
      <button type="button" className={value === 'all' ? 'on' : ''} onClick={() => onChange('all')}>
        in all our chats..
      </button>
    </div>
  )
}

export function MemoryWindow({ conversation, members, onClose }) {
  const app = useApp()
  const [who, setWho] = useState(members[0]?.id)
  const [selfWhere, setSelfWhere] = useState('all')
  const [userWhere, setUserWhere] = useState('all')
  const [global, setGlobal] = useState(false)
  const [working, setWorking] = useState(false)
  const c = members.find((m) => m.id === who) ?? members[0]
  if (!c) return null
  const mem = app.memoryOf(conversation.id, c.id)
  const userName = app.settings.displayName || 'You'
  const ops = (about, where) => ({
    onAdd: (t) => app.addNote(conversation.id, c.id, about, where, t),
    onEdit: (id, t) => app.editNote(conversation.id, c.id, about, where, id, t),
    onDelete: (id) => app.deleteNote(conversation.id, c.id, about, where, id),
  })
  const selfNotes = selfWhere === 'all' ? mem.selfAll : mem.selfChat
  const userNotes = userWhere === 'all' ? mem.userAll : mem.userChat
  return (
    <>
      <Floating
        title="Memory"
        onClose={onClose}
        testId="memory-window"
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={working}
              onClick={async () => {
                setWorking(true)
                await app.rememberNow(conversation.id, c.id)
                setWorking(false)
              }}
              data-testid="memory-update"
            >
              {working ? 'Remembering…' : '🔄 Update from this chat'}
            </button>
            <button type="button" className="btn primary" onClick={onClose}>
              Done
            </button>
          </>
        }
      >
        {members.length > 1 && (
          <div className="who-picks">
            {members.map((m) => (
              <button key={m.id} type="button" className={m.id === c.id ? 'on' : ''} onClick={() => setWho(m.id)}>
                <Avatar id={m.id} name={m.name} description={m.description} category={m.category} gender={m.gender} override={m.avatarOverride} size={28} />
                {m.name.split(' ')[0]}
              </button>
            ))}
          </div>
        )}
        <section className="mem-section">
          <h3>Right now we&apos;re</h3>
          <div className="scope-seg" data-testid="situation">
            {[
              ['texting', '💬 texting'],
              ['in_person', '🤝 together in person'],
            ].map(([v, l]) => (
              <button key={v} type="button" className={app.situationOf(conversation.id, c.id) === v ? 'on' : ''} onClick={() => app.setSituation(conversation.id, c.id, v)}>
                {l}
              </button>
            ))}
          </div>
        </section>
        <section className="mem-section">
          <h3>What I remember about me</h3>
          <Scope value={selfWhere} onChange={setSelfWhere} testId="scope-self" />
          <NoteList
            notes={selfNotes}
            {...ops('self', selfWhere)}
            placeholder={selfWhere === 'all' ? `Something always true about ${c.name.split(' ')[0]}` : `Something true about ${c.name.split(' ')[0]} right now`}
            testId="notes-self"
          />
        </section>
        <LooksAndBody convId={conversation.id} c={c} mem={mem} ops={ops} />
        <section className="mem-section">
          <h3>What I remember about you</h3>
          <Scope value={userWhere} onChange={setUserWhere} testId="scope-user" />
          <NoteList
            notes={userNotes}
            {...ops('user', userWhere)}
            placeholder={userWhere === 'all' ? `Something always true about ${userName}` : `Something true about ${userName} right now`}
            testId="notes-user"
          />
        </section>
        {app.settings.longMemory !== false && <LongMemory convId={conversation.id} c={c} />}
        <button type="button" className="mem-link" onClick={() => setGlobal(true)} data-testid="memory-global-link">
          What all characters remember about you..
        </button>
        <p className="float-hint">✨ notes were picked up from your conversation. Tap any note to edit it. Every reply takes these into account.</p>
      </Floating>
      {global && <GlobalMemoryWindow onClose={() => setGlobal(false)} />}
    </>
  )
}

// Lasting looks and body: the same in every chat. Selfies follow the looks.
function LooksAndBody({ convId, c, mem, ops }) {
  const app = useApp()
  const [filling, setFilling] = useState(false)
  const first = c.name.split(' ')[0]
  const real = isRealPerson(c)
  return (
    <>
      <section className="mem-section" data-testid="mem-looks">
        <h3>How I look</h3>
        <p className="hint">{real ? `Lasting features, the same in every chat.` : `Lasting features, the same in every chat. ${first}'s selfies follow them.`}</p>
        <NoteList notes={mem.selfLooks} {...ops('looks', 'all')} placeholder={`e.g. Hazel eyes, 5'7"`} testId="notes-looks" />
      </section>
      <section className="mem-section" data-testid="mem-body">
        <h3>My body &amp; habits</h3>
        <p className="hint">How {first} looks after themselves{keepsNonSexual(c) ? '' : ', and their tendencies'}. Always true.</p>
        <NoteList notes={mem.selfBody} {...ops('body', 'all')} placeholder="e.g. Never skips sunscreen" testId="notes-body" />
        <button
          type="button"
          className="text-action"
          disabled={filling}
          onClick={async () => {
            setFilling(true)
            await app.fillLooks(convId, c.id)
            setFilling(false)
          }}
          data-testid="memory-fill-looks"
        >
          {filling ? 'Filling in…' : real ? `✨ Fill in from ${first}'s profile and chats` : `✨ Fill in how ${first} looks`}
        </button>
      </section>
    </>
  )
}

export function GlobalMemoryWindow({ onClose }) {
  const app = useApp()
  const notes = app.settings.userMemory ?? []
  return (
    <Floating title="What all characters remember about you.." onClose={onClose} testId="memory-global">
      <p className="float-hint">Every character knows these. Only you can add or change them.</p>
      <NoteList
        notes={notes}
        onAdd={(t) => app.addNote(null, null, 'user', 'global', t)}
        onEdit={(id, t) => app.editNote(null, null, 'user', 'global', id, t)}
        onDelete={(id) => app.deleteNote(null, null, 'user', 'global', id)}
        placeholder="e.g. My eyes are green. I work nights."
        testId="notes-global"
      />
    </Floating>
  )
}

// What the last reply pulled up from far back, and a search to try it out.
function LongMemory({ convId, c }) {
  const app = useApp()
  const [q, setQ] = useState('')
  const [found, setFound] = useState(null)
  const last = app.lastRecall(convId)
  const size = useMemo(() => app.memoryPoolSize(convId, c.id), [convId, c.id, app.messages])
  const first = c.name.split(' ')[0]
  const list = (moments) => (
    <ul className="recall-list">
      {moments.map((m, i) => (
        <li key={i} data-testid="recall-moment">
          <small>{ago(m.at)}{m.where ? ` · ${m.where}` : ''}</small>
          {m.lines.map((l, j) => (
            <span key={j} className={l.hit ? 'hit' : ''}>
              <b>{l.who.split(' ')[0]}:</b> {l.text.length > 180 ? `${l.text.slice(0, 179)}…` : l.text}
            </span>
          ))}
        </li>
      ))}
    </ul>
  )
  return (
    <section className="mem-section" data-testid="long-memory">
      <h3>Long memory</h3>
      <p className="hint">
        Before each reply, {first} looks through {size.toLocaleString()} older message{size === 1 ? '' : 's'} for moments that matter to what you're talking about.
      </p>
      {last?.characterId === c.id &&
        (last.moments.length ? (
          <>
            <p className="hint">Brought back for the last reply:</p>
            {list(last.moments)}
          </>
        ) : (
          <p className="hint" data-testid="recall-none">Nothing from far back was needed for the last reply.</p>
        ))}
      <form
        className="recall-search"
        onSubmit={(e) => {
          e.preventDefault()
          if (q.trim()) setFound(app.searchMemory(convId, c.id, q))
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`What does ${first} remember about…`} data-testid="recall-query" />
        <button type="submit" className="text-action" data-testid="recall-search">
          Search
        </button>
      </form>
      {found && (found.length ? list(found) : <p className="hint" data-testid="recall-empty">Nothing found further back than the latest messages.</p>)}
    </section>
  )
}
