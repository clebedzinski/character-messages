// Your own personas: several versions of you (name, look, backstory) to pick
// from per chat. Managed in Settings, chosen per chat from the ⋮ menu.
import { useState } from 'react'
import { useApp } from '../store.js'
import { makeId } from '../main.js'
import { Floating, Confirm } from './Floating.jsx'

function PersonaEditor({ initial, onSave, onCancel }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [about, setAbout] = useState(initial?.about ?? '')
  const [looks, setLooks] = useState(initial?.looks ?? '')
  return (
    <Floating
      title={initial?.id ? 'Edit persona' : 'New persona'}
      onClose={onCancel}
      testId="persona-editor"
      footer={
        <>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={!name.trim()} onClick={() => onSave({ id: initial?.id ?? makeId('me'), name: name.trim(), about: about.trim(), looks: looks.trim() })} data-testid="persona-save">
            Save
          </button>
        </>
      }
    >
      <label className="field">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="What they call you" autoFocus data-testid="persona-name" />
      </label>
      <label className="field">
        Look and backstory
        <textarea
          rows={5}
          value={about}
          onChange={(e) => setAbout(e.target.value)}
          placeholder="Age, how you look, what you do, your history with people… Characters treat this as who you are."
          data-testid="persona-about"
        />
      </label>
      <label className="field">
        How you look in photos (optional)
        <input value={looks} onChange={(e) => setLooks(e.target.value)} placeholder="For photos of the two of you: hair, build, style" data-testid="persona-looks" />
      </label>
    </Floating>
  )
}

// Settings → You.
export function PersonaManager() {
  const app = useApp()
  const s = app.settings
  const personas = s.personas ?? []
  const [editing, setEditing] = useState(null)
  const [removing, setRemoving] = useState(null)
  function save(p) {
    const exists = personas.some((x) => x.id === p.id)
    app.updateSettings({ personas: exists ? personas.map((x) => (x.id === p.id ? p : x)) : [...personas, p] })
    setEditing(null)
  }
  return (
    <div className="personas" data-testid="personas" data-keywords="persona personas backstory versions of you">
      <p className="hint">Several versions of you. Pick one per chat from the ⋮ menu (🎬 Story → 🎭 You as…). Characters see its name and backstory.</p>
      <div className="persona-row default">
        <span className="persona-dot">🙂</span>
        <span className="persona-copy">
          <b>{s.displayName || 'You'}</b>
          <small>Your name above, with no backstory</small>
        </span>
        <label className="persona-default">
          <input type="radio" name="default-persona" checked={!s.defaultPersonaId} onChange={() => app.updateSettings({ defaultPersonaId: '' })} />
          Default
        </label>
      </div>
      {personas.map((p) => (
        <div key={p.id} className="persona-row">
          <span className="persona-dot">🎭</span>
          <button type="button" className="persona-copy" onClick={() => setEditing(p)}>
            <b>{p.name}</b>
            <small>{p.about || 'No backstory'}</small>
          </button>
          <label className="persona-default">
            <input type="radio" name="default-persona" checked={s.defaultPersonaId === p.id} onChange={() => app.updateSettings({ defaultPersonaId: p.id })} />
            Default
          </label>
          <button type="button" className="icon-btn small" aria-label={`Delete ${p.name}`} onClick={() => setRemoving(p)}>
            ✕
          </button>
        </div>
      ))}
      <button type="button" className="text-action" onClick={() => setEditing({})} data-testid="persona-add">
        + Add a persona
      </button>
      {editing && <PersonaEditor initial={editing} onSave={save} onCancel={() => setEditing(null)} />}
      {removing && (
        <Confirm
          title={`Delete ${removing.name}?`}
          text="Chats that used this persona go back to your default."
          confirmLabel="Delete"
          danger
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            app.updateSettings({ personas: personas.filter((x) => x.id !== removing.id), defaultPersonaId: s.defaultPersonaId === removing.id ? '' : s.defaultPersonaId })
            setRemoving(null)
          }}
        />
      )}
    </div>
  )
}

// ⋮ → You as…
export function PersonaWindow({ conversation, onClose }) {
  const app = useApp()
  const s = app.settings
  const personas = s.personas ?? []
  const [editing, setEditing] = useState(null)
  const current = conversation.personaId ?? ''
  const pick = (id) => {
    app.patchConversation(conversation.id, { personaId: id || undefined })
    const p = personas.find((x) => x.id === id)
    app.showToast(`You're ${p?.name ?? (s.defaultPersonaId ? personas.find((x) => x.id === s.defaultPersonaId)?.name : s.displayName) ?? 'yourself'} in this chat`)
    onClose()
  }
  return (
    <Floating title="You as…" onClose={onClose} testId="persona-window">
      <div className="persona-pick">
        <button type="button" className={!current ? 'on' : ''} onClick={() => pick('')}>
          <span>🙂</span>
          <span className="persona-copy">
            <b>Default</b>
            <small>{s.defaultPersonaId ? personas.find((x) => x.id === s.defaultPersonaId)?.name : s.displayName || 'You'}</small>
          </span>
        </button>
        {personas.map((p) => (
          <button key={p.id} type="button" className={current === p.id ? 'on' : ''} onClick={() => pick(p.id)} data-testid="persona-option">
            <span>🎭</span>
            <span className="persona-copy">
              <b>{p.name}</b>
              <small>{p.about || 'No backstory'}</small>
            </span>
          </button>
        ))}
      </div>
      <button type="button" className="text-action" onClick={() => setEditing({})} data-testid="persona-new">
        + New persona
      </button>
      {editing && (
        <PersonaEditor
          initial={editing}
          onCancel={() => setEditing(null)}
          onSave={(p) => {
            app.updateSettings({ personas: [...personas, p] })
            setEditing(null)
            app.patchConversation(conversation.id, { personaId: p.id })
            app.showToast(`You're ${p.name} in this chat`)
            onClose()
          }}
        />
      )}
    </Floating>
  )
}
