// Batch 10: compare models. The same moment answered by up to three models
// side by side; tap "Use this" on the one you like and it becomes the text
// (the old one stays a swipe away).
import { useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { PROVIDER_LABELS, stripHiddenTags } from '../main.js'

const short = (id) => id.replace(/^local::/, '').split('/').pop()

export function CompareModels({ messageId, name, onClose }) {
  const app = useApp()
  const choices = app.compareChoices()
  // One per service to start with, the models you picked most often first.
  const picks = app.settings.comparePicks ?? {}
  const firstPicks = [...choices].sort((a, b) => (picks[b.key] ?? 0) - (picks[a.key] ?? 0) || b.first - a.first)
  const [chosen, setChosen] = useState(() => firstPicks.slice(0, 3).map((c) => c.key))
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const [used, setUsed] = useState('')
  const [all, setAll] = useState(false)
  // The picked ones and one per service up front; the rest behind "More".
  const shown = all ? choices : choices.filter((c) => c.first || chosen.includes(c.key))

  async function run() {
    setBusy(true)
    setUsed('')
    setResults(Object.fromEntries(chosen.map((k) => [k, null])))
    await app.compareModels(messageId, chosen, (r) => setResults((prev) => ({ ...prev, [r.key]: r })))
    setBusy(false)
  }
  const toggle = (key) => setChosen((c) => (c.includes(key) ? c.filter((k) => k !== key) : c.length >= 3 ? [...c.slice(1), key] : [...c, key]))
  const label = (key) => {
    const c = choices.find((x) => x.key === key)
    return c ? `${short(c.id)} · ${PROVIDER_LABELS[c.provider] ?? (c.provider === 'local' ? 'On this phone' : c.provider)}` : key
  }

  if (choices.length < 2)
    return (
      <Floating title="⚖️ Compare models" onClose={onClose} testId="compare-models">
        <p className="float-text">Comparing needs at least two models you can use. Add another API key in Settings → API keys, or check more models there.</p>
      </Floating>
    )

  return (
    <Floating title="⚖️ Compare models" onClose={onClose} testId="compare-models">
      <p className="float-text">See how different models would answer as {name} right here. Pick up to three.</p>
      <div className="compare-pick" data-testid="compare-pick">
        {shown.map((c) => (
          <button key={c.key} type="button" className={`chip ${chosen.includes(c.key) ? 'on' : ''}`} aria-pressed={chosen.includes(c.key)} onClick={() => toggle(c.key)}>
            {label(c.key)}
          </button>
        ))}
        {!all && choices.length > shown.length && (
          <button type="button" className="chip" onClick={() => setAll(true)} data-testid="compare-more">
            More models ({choices.length - shown.length})
          </button>
        )}
      </div>
      <div className="float-actions">
        <button type="button" className="primary" disabled={busy || chosen.length < 2} onClick={run} data-testid="compare-run">
          {busy ? 'Asking…' : results ? 'Ask again' : `Ask ${chosen.length}`}
        </button>
      </div>
      {results && (
        <div className="compare-grid" data-testid="compare-results">
          {Object.keys(results).map((k) => {
            const r = results[k]
            return (
              <div key={k} className={`compare-cell ${used === k ? 'used' : ''}`} data-testid="compare-cell">
                <div className="compare-model">
                  {label(k)}
                  {r && <span className="hint"> · {(r.ms / 1000).toFixed(1)}s</span>}
                </div>
                {!r ? (
                  <div className="typing compare-typing" aria-label="Writing">
                    <i />
                    <i />
                    <i />
                  </div>
                ) : r.ok ? (
                  <>
                    <p className="compare-text">{stripHiddenTags(r.text)}</p>
                    <button
                      type="button"
                      className="chip"
                      disabled={used === k}
                      onClick={async () => {
                        await app.pickCompared(messageId, r)
                        setUsed(k)
                        app.showToast(`Using ${short(choices.find((x) => x.key === k)?.id ?? k)}'s reply`)
                      }}
                      data-testid="compare-use"
                    >
                      {used === k ? '✓ Using this' : 'Use this'}
                    </button>
                  </>
                ) : (
                  <p className="compare-text hint">Didn't answer: {r.error || 'empty reply'}</p>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Floating>
  )
}
