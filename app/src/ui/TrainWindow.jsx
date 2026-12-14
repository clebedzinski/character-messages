// A small draggable card for thumbs on a picture: what the prompt tried, and
// whether that detail should be kept, dropped, or replaced.
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../store.js'
import { LIKENESS, SCENE, guessAttempt, charactersInPicture } from '../looktrain.js'

function Row({ label, attempted, value, onChange }) {
  return (
    <div className="train-row" data-testid="train-row">
      <div className="train-attempt">
        <b>{label}</b>
        <span>{attempted || 'Not specified in the prompt'}</span>
      </div>
      <div className="train-votes">
        <button type="button" className={value.vote === 'up' ? 'on' : ''} aria-label={`${label} thumbs up`} onClick={() => onChange({ ...value, vote: value.vote === 'up' ? '' : 'up' })}>
          👍
        </button>
        <button type="button" className={value.vote === 'down' ? 'on' : ''} aria-label={`${label} thumbs down`} onClick={() => onChange({ ...value, vote: value.vote === 'down' ? '' : 'down' })}>
          👎
        </button>
      </div>
      <input
        value={value.correction}
        placeholder="should be…"
        onChange={(e) => onChange({ ...value, correction: e.target.value })}
        data-testid="train-correction"
      />
    </div>
  )
}

function blankVotes(fields, gen, character) {
  return Object.fromEntries(fields.map(([key]) => [key, { vote: '', correction: '', attempted: guessAttempt(key, gen, character) }]))
}

export function TrainWindow({ src, info, onClose }) {
  const app = useApp()
  const record = info.recordId ? app.images.find((i) => i.id === info.recordId) : null
  const gen = record?.gen ?? info.gen ?? {}
  const people = charactersInPicture(gen, app.characters)
  const [pos, setPos] = useState({ x: 12, y: 72 })
  const drag = useRef(null)
  const [likeness, setLikeness] = useState(() => Object.fromEntries(people.map((c) => [c.id, blankVotes(LIKENESS, gen, c)])))
  const [scene, setScene] = useState(() => blankVotes(SCENE, gen, null))
  const [busy, setBusy] = useState(false)

  function onHeadDown(e) {
    if (e.button != null && e.button !== 0) return
    drag.current = { id: e.pointerId, x: e.clientX - pos.x, y: e.clientY - pos.y }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  function onHeadMove(e) {
    if (!drag.current || e.pointerId !== drag.current.id) return
    setPos({
      x: Math.max(0, Math.min(window.innerWidth - 80, e.clientX - drag.current.x)),
      y: Math.max(0, Math.min(window.innerHeight - 80, e.clientY - drag.current.y)),
    })
  }
  function onHeadUp(e) {
    if (drag.current?.id === e.pointerId) drag.current = null
  }

  async function save() {
    setBusy(true)
    try {
      const likenessById = {}
      for (const [id, rows] of Object.entries(likeness)) {
        likenessById[id] = Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, { attempted: row.attempted, vote: row.vote, correction: row.correction }]))
      }
      await app.saveLookTraining({ likenessById, sceneVotes: scene })
      app.showToast('Trained look saved')
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <section className="train-card" style={{ left: pos.x, top: pos.y }} data-testid="train-window" role="dialog" aria-label="Train this picture">
      <header className="train-head" onPointerDown={onHeadDown} onPointerMove={onHeadMove} onPointerUp={onHeadUp}>
        <b>Train</b>
        <button type="button" aria-label="Close" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
          ✕
        </button>
      </header>
      <div className="train-body">
        {src && <img src={src} alt="" className="train-thumb" />}
        <p className="hint">Thumbs up keeps a detail. Thumbs down avoids it. A correction replaces it next time.</p>
        {people.map((c) => (
          <div key={c.id} data-testid="train-character">
            <h3>{c.name}</h3>
            {LIKENESS.map(([key, label]) => (
              <Row
                key={key}
                label={label}
                attempted={likeness[c.id]?.[key]?.attempted}
                value={likeness[c.id][key]}
                onChange={(row) => setLikeness({ ...likeness, [c.id]: { ...likeness[c.id], [key]: row } })}
              />
            ))}
          </div>
        ))}
        {!people.length && <p className="hint">This picture isn't tied to a character, so only the scene notes below are saved.</p>}
        <h3>Scene & action</h3>
        {SCENE.map(([key, label]) => (
          <Row key={key} label={label} attempted={scene[key].attempted} value={scene[key]} onChange={(row) => setScene({ ...scene, [key]: row })} />
        ))}
      </div>
      <footer className="train-foot">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn primary" disabled={busy} onClick={save} data-testid="train-save">
          {busy ? 'Saving…' : 'Save'}
        </button>
      </footer>
    </section>,
    document.body,
  )
}
