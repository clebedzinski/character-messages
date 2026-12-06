// Batch 10: the memory budget. What a reply's prompt is made of, how much
// room each part takes, and how many messages of the chat go in.
import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'

const tokens = (chars) => Math.round(chars / 4)
const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n))
const COLORS = { persona: '#e8457f', rules: '#9aa0a6', self: '#a142f4', you: '#1a73e8', pinned: '#f29900', extras: '#12b5cb', chat: '#34a853' }

export function MemoryBudgetWindow({ conversation, members, onClose }) {
  const app = useApp()
  const [who, setWho] = useState(members[0]?.id)
  const [, bump] = useState(0)
  const b = useMemo(() => (who ? app.promptBudget(conversation.id, who) : null), [who, conversation.id, app.messages, app.settings.historyLength, app.characters])
  const n = app.settings.historyLength ?? 40
  return (
    <Floating title="🧮 Memory budget" onClose={onClose} testId="budget-window">
      <p className="float-text">Each reply is written from one prompt: who they are, the rules, their memories, the extras and the latest messages. Here is how much room each part takes, so you can see what they can keep in mind.</p>
      {members.length > 1 && (
        <label className="field">
          For
          <select value={who} onChange={(e) => setWho(e.target.value)} data-testid="budget-who">
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {b && (
        <>
          <div className="budget-bar" aria-hidden="true">
            {b.parts
              .filter((p) => p.chars)
              .map((p) => (
                <i key={p.id} style={{ flexGrow: p.chars, background: COLORS[p.id] }} title={p.label} />
              ))}
          </div>
          <p className="budget-total" data-testid="budget-total">
            About <b>{fmt(tokens(b.chars))}</b> tokens per reply{b.model ? ` · ${b.model}` : ''}
          </p>
          <ul className="budget-parts" data-testid="budget-parts">
            {b.parts.map((p) => (
              <li key={p.id} data-testid={`budget-${p.id}`}>
                <span className="dot" style={{ background: COLORS[p.id] }} />
                <span className="what">
                  {p.label}
                  {p.items?.length > 0 && (
                    <details>
                      <summary>Biggest extras</summary>
                      {p.items.map((x, i) => (
                        <small key={i}>
                          {x.text} · {fmt(tokens(x.chars))}
                        </small>
                      ))}
                    </details>
                  )}
                </span>
                <b>{fmt(tokens(p.chars))}</b>
                <small>{b.chars ? `${Math.round((p.chars / b.chars) * 100)}%` : ''}</small>
              </li>
            ))}
          </ul>
          <label className="field">
            Messages of the chat in each prompt: {n}
            <input
              type="range"
              min={10}
              max={150}
              step={10}
              value={n}
              onChange={(e) => {
                app.updateSettings({ historyLength: Number(e.target.value) })
                bump((x) => x + 1)
              }}
              data-testid="budget-history"
            />
            <small className="hint">More messages: they remember more of the scene, replies cost more and can be slower. Pinned memories always go in, and long memory brings back older moments when they matter.</small>
          </label>
        </>
      )}
    </Floating>
  )
}
