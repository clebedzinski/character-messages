// Character tuner: sliders that rewrite the persona for you.
import { useState } from 'react'
import { useApp } from '../store.js'
import { completeOnce, stripHiddenTags, isRealPerson, hasUsableModel } from '../main.js'
import { Floating } from './Floating.jsx'

const TRAITS = [
  ['flirty', 'Flirty', '😏'],
  ['sarcastic', 'Sarcastic', '🙄'],
  ['talkative', 'Talkative', '💬'],
  ['mysterious', 'Mysterious', '🌫️'],
  ['warm', 'Warm', '🤗'],
]
const LEVEL = { '-2': 'much less', '-1': 'a bit less', 0: 'as now', 1: 'a bit more', 2: 'much more' }

export function TunerWindow({ character, onApply, onClose }) {
  const app = useApp()
  const real = isRealPerson(character)
  // The consent rule: no flirting with contacts based on real people unless they agreed.
  const traits = TRAITS.filter(([id]) => id !== 'flirty' || !real || character.adultConsent === true)
  const [levels, setLevels] = useState({})
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changes = traits.filter(([id]) => levels[id]).map(([id, label]) => `${LEVEL[levels[id]]} ${label.toLowerCase()}`)
  async function rewrite() {
    setBusy(true)
    setError('')
    try {
      const out = await completeOnce(
        app.settings,
        "You rewrite a roleplay character's persona. Keep everything that makes them who they are: name, age, background, facts, relationships, speech quirks and texting style. Change only the traits you are asked to, and show the change through concrete behaviour (how they text, what they notice, what they say), not by naming the trait. Everyone is an adult. Return only the new persona text, no preamble.",
        [
          `Character: ${character.name}`,
          character.description ? `Description: ${character.description}` : '',
          `Current persona:\n${character.persona || '(empty)'}`,
          `Make them:\n${changes.map((c) => `- ${c}`).join('\n')}`,
          'Keep about the same length (within a quarter).',
          real ? 'This contact is based on a real person: keep it respectful and true to who they are.' : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
        1800,
        { temperature: 0.7, maxAttempts: 4 },
      )
      const text = stripHiddenTags(out).trim()
      if (!text) throw new Error('The AI sent back an empty persona. Try again.')
      setDraft(text)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Floating
      title={`Tune ${character.name.split(' ')[0]}`}
      onClose={onClose}
      testId="tuner"
      footer={
        draft ? (
          <>
            <button type="button" className="btn" disabled={busy} onClick={rewrite} data-testid="tuner-again">
              {busy ? 'Rewriting…' : 'Try again'}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                onApply(draft, levels)
                onClose()
              }}
              data-testid="tuner-apply"
            >
              Use this persona
            </button>
          </>
        ) : (
          <button type="button" className="btn primary" disabled={busy || !changes.length || !hasUsableModel(app.settings)} onClick={rewrite} data-testid="tuner-rewrite">
            {busy ? 'Rewriting…' : 'Rewrite persona'}
          </button>
        )
      }
    >
      <p className="float-text">Slide what you'd like to change. The AI rewrites the persona and keeps everything else about them.</p>
      <div className="tuner-sliders">
        {traits.map(([id, label, icon]) => (
          <label key={id} className="tuner-row" data-testid={`tune-${id}`}>
            <span className="tuner-name">
              {icon} {label}
            </span>
            <input type="range" min={-2} max={2} step={1} value={levels[id] ?? 0} onChange={(e) => setLevels((l) => ({ ...l, [id]: Number(e.target.value) }))} aria-label={label} />
            <small>{LEVEL[levels[id] ?? 0]}</small>
          </label>
        ))}
      </div>
      {real && character.adultConsent !== true && <p className="hint">Flirty isn't offered for contacts based on real people.</p>}
      {error && <p className="hint danger-text">{error}</p>}
      {draft && (
        <label className="field">
          <span>New persona (you can still edit it)</span>
          <textarea rows={9} value={draft} onChange={(e) => setDraft(e.target.value)} data-testid="tuner-draft" />
        </label>
      )}
    </Floating>
  )
}
