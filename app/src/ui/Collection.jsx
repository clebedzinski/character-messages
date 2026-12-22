// Global Collection: every generated picture, across every character.
import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { IconBack, ViewableImage } from '../main.js'
import { Confirm } from './Floating.jsx'
import { filterCollection, sortCollection } from '../collection.js'

export function CollectionScreen() {
  const app = useApp()
  const [sort, setSort] = useState('newest')
  const [characterId, setCharacterId] = useState('')
  const [query, setQuery] = useState('')
  const [doomed, setDoomed] = useState(null)
  const [busy, setBusy] = useState('')
  const rows = useMemo(
    () => sortCollection(filterCollection(app.collection ?? [], { characterId, query }), sort),
    [app.collection, characterId, query, sort],
  )
  const people = app.characters.filter((c) => (app.collection ?? []).some((r) => r.characterId === c.id))

  return (
    <div className="screen settings" data-testid="collection">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">Collection</h1>
      </header>
      <div className="settings-body">
        <p className="hint">A copy of every generated picture, kept even if a chat photo is deleted.</p>
        <div className="story-tools">
          <label>
            Sort
            <select value={sort} onChange={(e) => setSort(e.target.value)} data-testid="collection-sort">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="character">By character</option>
              <option value="scene">By scene</option>
              <option value="provider">By service</option>
              <option value="kind">By kind</option>
            </select>
          </label>
          <label>
            Character
            <select value={characterId} onChange={(e) => setCharacterId(e.target.value)} data-testid="collection-character">
              <option value="">Everyone</option>
              {people.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          Find
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Scene, prompt, or service" data-testid="collection-find" />
        </label>
        <div className="story-actions">
          <button
            type="button"
            className="primary"
            data-testid="collection-grab"
            disabled={!!busy}
            onClick={() => {
              setBusy('grab')
              app.grabCollection().finally(() => setBusy(''))
            }}
          >
            {busy === 'grab' ? 'Grabbing…' : 'Grab now'}
          </button>
          <button type="button" className="text-action" data-testid="collection-backup" onClick={() => app.go({ name: 'settings' })}>
            Backup & restore in Settings
          </button>
        </div>
        {rows.length === 0 && (
          <div className="empty">
            <p>Nothing here yet. Tap Grab now to copy every picture already on this phone.</p>
          </div>
        )}
        <div className="story-grid" data-testid="collection-grid">
          {rows.map((p) => (
            <figure key={p.id}>
              <ViewableImage src={p.src} name={p.scene || 'picture'} alt={p.prompt || p.scene} />
              <figcaption data-text-menu>
                {app.characters.find((c) => c.id === p.characterId)?.name || 'Someone'} · {p.scene}
              </figcaption>
              <button type="button" onClick={() => setDoomed(p.id)}>
                Delete
              </button>
            </figure>
          ))}
        </div>
      </div>
      {doomed && (
        <Confirm
          title="Delete this copy?"
          text="The Collection copy is removed. The original chat picture stays unless you delete it there."
          confirmLabel="Delete"
          danger
          onCancel={() => setDoomed(null)}
          onConfirm={() => {
            app.deleteCollectionItem(doomed)
            setDoomed(null)
          }}
        />
      )}
    </div>
  )
}
