// Memory windows: what a character remembers about themselves and about you,
// for this chat or all chats, plus what every character knows about you.
import { useState } from 'react'
import { useApp } from '../store.js'
import { Avatar } from '../main.js'
import { Floating } from './Floating.jsx'

function NoteList({ notes, onAdd, onEdit, onDelete, placeholder, testId }) {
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
        <button type="button" className="mem-link" onClick={() => setGlobal(true)} data-testid="memory-global-link">
          What all characters remember about you..
        </button>
        <p className="float-hint">✨ notes were picked up from your conversation. Tap any note to edit it. Every reply takes these into account.</p>
      </Floating>
      {global && <GlobalMemoryWindow onClose={() => setGlobal(false)} />}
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
