// Story windows from a chat's ⋮ menu: scenario starters, plan a date, and the
// story map (every timeline and swipe). Plus the date bar above the composer.
import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { messageText, stripHiddenTags } from '../main.js'
import { Floating } from './Floating.jsx'
import { SCENARIOS, DATE_PLACES, familyTree } from '../life.js'

// ---------- scenario starters ----------
export function ScenarioWindow({ conversation, onClose }) {
  const app = useApp()
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false)
  async function begin(sc) {
    setBusy(true)
    try {
      await app.startScenario(conversation.id, sc)
    } finally {
      setBusy(false)
      onClose()
    }
  }
  return (
    <Floating title="New scenario" onClose={onClose} wide testId="scenario-window">
      <p className="float-text">Starts a new history with the same people, beginning with this setup. This chat stays as it is.</p>
      <div className="scenario-grid">
        {SCENARIOS.map((sc) => (
          <button key={sc.id} type="button" className="scenario-card" disabled={busy} onClick={() => begin(sc)} data-testid={`scenario-${sc.id}`}>
            <span className="scenario-icon">{sc.icon}</span>
            <b>{sc.title}</b>
            <small>{sc.setup}</small>
          </button>
        ))}
      </div>
      <label className="field">
        Or write your own
        <textarea rows={3} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="We're the last two people awake on a night train across Europe…" data-testid="scenario-custom" />
      </label>
      <button type="button" className="btn primary" disabled={busy || !custom.trim()} onClick={() => begin({ custom: true, setup: custom.trim() })} data-testid="scenario-custom-go">
        {busy ? 'Setting the scene…' : 'Start this story'}
      </button>
    </Floating>
  )
}

// ---------- plan a date ----------
function at(h, m = 0, dayOffset = 0) {
  const d = new Date()
  d.setDate(d.getDate() + dayOffset)
  d.setHours(h, m, 0, 0)
  return d.getTime()
}
function localInput(t) {
  const d = new Date(t)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export function DateWindow({ conversation, members, onClose }) {
  const app = useApp()
  const free = members.filter((c) => !c.blocked)
  const [who, setWho] = useState(free[0]?.id ?? '')
  const [place, setPlace] = useState('')
  const [when, setWhen] = useState('now')
  const [custom, setCustom] = useState(() => localInput(Date.now() + 3 * 3_600_000))
  const tonight = at(20) > Date.now() + 30 * 60_000 ? at(20) : null
  const choices = [
    ['now', 'Right now', Date.now()],
    ['hour', 'In an hour', Date.now() + 3_600_000],
    ...(tonight ? [['tonight', 'Tonight, 8 PM', tonight]] : []),
    ['tomorrow', 'Tomorrow, 7 PM', at(19, 0, 1)],
    ['custom', 'Pick a time', new Date(custom).getTime()],
  ]
  const planned = conversation.dates ?? []
  const target = members.find((c) => c.id === who)
  async function go() {
    const t = when === 'now' ? Date.now() : choices.find(([k]) => k === when)?.[2]
    if (!place.trim() || !who || !t || Number.isNaN(t)) return
    onClose()
    await app.planDate(conversation.id, who, { place: place.trim(), at: t })
  }
  return (
    <Floating
      title={target ? `A date with ${target.name.split(' ')[0]}` : 'Plan a date'}
      onClose={onClose}
      wide
      testId="date-window"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={!place.trim() || !who} onClick={go} data-testid="date-go">
            {when === 'now' ? 'Start the date' : 'Ask them out'}
          </button>
        </>
      }
    >
      {conversation.activeDate && <p className="float-text">You're on a date at {conversation.activeDate.place} right now. End it from the bar above the message box.</p>}
      {free.length > 1 && (
        <label className="field">
          With
          <select value={who} onChange={(e) => setWho(e.target.value)}>
            {free.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="float-label">Where</div>
      <div className="date-places">
        {DATE_PLACES.map(([icon, p]) => (
          <button key={p} type="button" className={`chip ${place === p ? 'on' : ''}`} onClick={() => setPlace(p)} data-testid="date-place">
            {icon} {p}
          </button>
        ))}
      </div>
      <input className="date-place-input" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Or anywhere you like…" data-testid="date-place-input" />
      <div className="float-label">When</div>
      <div className="date-places">
        {choices.map(([k, label]) => (
          <button key={k} type="button" className={`chip ${when === k ? 'on' : ''}`} onClick={() => setWhen(k)} data-testid={`date-when-${k}`}>
            {label}
          </button>
        ))}
      </div>
      {when === 'custom' && <input type="datetime-local" className="date-place-input" value={custom} onChange={(e) => setCustom(e.target.value)} />}
      {planned.length > 0 && (
        <>
          <div className="float-label">Coming up</div>
          <ul className="date-planned">
            {planned.map((d) => (
              <li key={d.id}>
                <span>
                  📅 {d.place} · {new Date(d.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
                </span>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    onClose()
                    app.startDate(conversation.id, d)
                  }}
                >
                  Start now
                </button>
                <button type="button" className="link danger-text" onClick={() => app.cancelDate(conversation.id, d.id)}>
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Floating>
  )
}

// The strip above the message box while a date is on.
export function DateBar({ conversation }) {
  const app = useApp()
  const d = conversation.activeDate
  if (!d) return null
  const c = app.characters.find((x) => x.id === d.characterId)
  const mins = Math.max(1, Math.round((Date.now() - d.startedAt) / 60_000))
  return (
    <div className="date-bar" data-testid="date-bar">
      <span>
        💘 On a date with {c?.name.split(' ')[0] ?? 'them'} · {d.place} · {mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`}
      </span>
      <button type="button" onClick={() => app.endDate(conversation.id)} data-testid="date-end">
        End date
      </button>
    </div>
  )
}

// ---------- story map ----------
function convLabel(conv, started) {
  return conv.title || conv.autoTitle || `Started ${new Date(started).toLocaleDateString([], { month: 'short', day: 'numeric' })}`
}
function TreeNode({ node, currentId, onOpen, depth = 0 }) {
  const here = node.conv.id === currentId
  return (
    <li className={`map-node ${here ? 'here' : ''}`}>
      <button type="button" onClick={() => !here && onOpen(node.conv.id)} data-testid="map-timeline">
        <span className="map-dot" />
        <span className="map-copy">
          <b>{convLabel(node.conv, node.started)}</b>
          <small>
            {node.msgs.length} messages
            {node.parent ? ` · branched after message ${node.forkAt}` : ''}
            {here ? ' · you are here' : ''}
          </small>
        </span>
      </button>
      {node.children.length > 0 && (
        <ul>
          {node.children
            .sort((a, b) => a.forkAt - b.forkAt)
            .map((ch) => (
              <TreeNode key={ch.conv.id} node={ch} currentId={currentId} onOpen={onOpen} depth={depth + 1} />
            ))}
        </ul>
      )}
    </li>
  )
}
export function StoryMapWindow({ conversation, onClose }) {
  const app = useApp()
  const roots = useMemo(() => familyTree(conversation, app.conversations, app.messages), [conversation, app.conversations, app.messages])
  const swiped = useMemo(
    () =>
      app.messages
        .filter((m) => m.conversationId === conversation.id && m.versions?.length > 1)
        .sort((a, b) => a.createdAt - b.createdAt),
    [app.messages, conversation.id],
  )
  const total = roots.reduce(function count(n, r) {
    return n + 1 + r.children.reduce(count, 0)
  }, 0)
  const who = (m) => (m.sender === 'user' ? 'You' : app.characters.find((c) => c.id === m.characterId)?.name.split(' ')[0] ?? 'Them')
  return (
    <Floating title="Story map" onClose={onClose} wide testId="story-map">
      <div className="float-label">Timelines ({total})</div>
      <ul className="map-tree">
        {roots.map((r) => (
          <TreeNode
            key={r.conv.id}
            node={r}
            currentId={conversation.id}
            onOpen={(id) => {
              onClose()
              app.openHistory(id)
            }}
          />
        ))}
      </ul>
      <p className="hint">Branch from any message (hold it → Branch) or start a scenario to grow a new timeline.</p>
      <div className="float-label">Swipes in this timeline ({swiped.length})</div>
      {swiped.length === 0 ? (
        <p className="hint">No swipes yet. Swipe a reply sideways to see another take; every take is kept here.</p>
      ) : (
        <ol className="map-swipes">
          {swiped.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="map-swipe-text"
                onClick={() => {
                  onClose()
                  app.setFocus({ messageId: m.id, at: Date.now() })
                }}
              >
                <b>{who(m)}</b> {stripHiddenTags(messageText(m)).slice(0, 90) || '…'}
              </button>
              <span className="map-versions">
                {m.versions.map((v, i) => (
                  <button
                    key={i}
                    type="button"
                    className={i === (m.versionIndex ?? 0) ? 'on' : ''}
                    title={stripHiddenTags(v.text ?? '').slice(0, 140)}
                    aria-label={`Take ${i + 1}`}
                    onClick={() => app.setVersion(m.id, i)}
                    data-testid="map-version"
                  >
                    {i + 1}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Floating>
  )
}
