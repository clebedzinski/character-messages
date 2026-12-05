// The Calls tab (Batch 9): every call in one list, missed ones in red,
// transcripts you can search, and wake-up and goodnight calls you set up.
import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { Avatar, IconBack, formatListDate, makeId } from '../main.js'
import { Floating } from './Floating.jsx'

const ICON = { missed: '↙️', declined: '📵', 'no-answer': '↗️' }
function callIcon(call) {
  if (call.slept) return '🌙'
  if (call.kind !== 'done') return ICON[call.kind] ?? '📞'
  if (call.purpose === 'wake') return '⏰'
  if (call.purpose === 'night') return '🌙'
  return call.video ? '🎥' : '📞'
}
const dur = (s) => {
  const n = Math.max(0, Math.round(s ?? 0))
  const h = Math.floor(n / 3600)
  const m = Math.floor((n % 3600) / 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` : `${m}:${String(n % 60).padStart(2, '0')}`
}
function callWords(call) {
  if (call.kind === 'missed') return 'Missed'
  if (call.kind === 'declined') return 'Declined'
  if (call.kind === 'no-answer') return "Didn't pick up"
  const what = call.slept ? 'Fell asleep' : call.purpose === 'wake' ? 'Wake-up call' : call.purpose === 'night' ? 'Goodnight call' : call.direction === 'in' ? 'Incoming' : 'Outgoing'
  return `${what}${call.video ? ' · video' : ''} · ${dur(call.seconds)}`
}
function Mark({ text, words }) {
  if (!words.length) return text
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}

export function CallsScreen() {
  const app = useApp()
  const [query, setQuery] = useState('')
  const [missedOnly, setMissedOnly] = useState(false)
  const [open, setOpen] = useState(null)
  const [alarms, setAlarms] = useState(false)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const byId = useMemo(() => new Map(app.characters.map((c) => [c.id, c])), [app.characters])
  const convs = useMemo(() => new Map(app.conversations.map((c) => [c.id, c])), [app.conversations])
  const rows = useMemo(() => {
    const out = []
    for (const m of app.messages) {
      if (!m.call) continue
      const conv = convs.get(m.conversationId)
      const c = byId.get(conv?.characterIds?.[0])
      if (!c) continue
      if (missedOnly && m.call.kind !== 'missed') continue
      let hit = null
      if (words.length) {
        const name = c.name.toLowerCase()
        const line = (m.call.lines ?? []).find((l) => words.every((w) => `${name} ${l.text.toLowerCase()}`.includes(w)))
        if (line) hit = line
        else if (!words.every((w) => name.includes(w))) continue
      }
      out.push({ m, c, hit })
    }
    return out.sort((a, b) => b.m.createdAt - a.m.createdAt)
  }, [app.messages, byId, convs, missedOnly, query])
  const scheduled = (app.settings.wakeCalls ?? []).filter((w) => w.on).length
  return (
    <div className="screen calls-screen" data-testid="calls-screen">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">Calls</h1>
        <button type="button" className="text-action" onClick={() => setAlarms(true)} data-testid="open-wake-calls">
          ⏰ {scheduled ? `${scheduled} scheduled` : 'Schedule'}
        </button>
      </header>
      <div className="calls-tools">
        <input className="calls-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search names and what was said" data-testid="calls-search" />
        <div className="chip-row">
          <button type="button" className={`chip ${!missedOnly ? 'on' : ''}`} onClick={() => setMissedOnly(false)}>
            All
          </button>
          <button type="button" className={`chip ${missedOnly ? 'on' : ''}`} onClick={() => setMissedOnly(true)} data-testid="calls-missed">
            Missed
          </button>
        </div>
      </div>
      <div className="calls-list">
        {!rows.length && <p className="hint empty-hint">{words.length || missedOnly ? 'No calls match.' : 'No calls yet. Call someone from the 📞 in a chat, or schedule a wake-up call.'}</p>}
        {rows.map(({ m, c, hit }) => (
          <button key={m.id} type="button" className={`call-row ${m.call.kind}`} onClick={() => setOpen(m.id)} data-testid="call-row">
            <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={42} />
            <span className="call-row-copy">
              <b>{c.name}</b>
              <small>
                {callIcon(m.call)} {callWords(m.call)}
              </small>
              {hit && (
                <small className="call-hit">
                  “<Mark text={hit.text.slice(0, 120)} words={words} />”
                </small>
              )}
            </span>
            <span className="call-row-when">{formatListDate(m.createdAt)}</span>
          </button>
        ))}
      </div>
      {open && <CallDetail id={open} words={words} onClose={() => setOpen(null)} />}
      {alarms && <WakeCallsWindow onClose={() => setAlarms(false)} />}
    </div>
  )
}

function CallDetail({ id, words, onClose }) {
  const app = useApp()
  const m = app.messages.find((x) => x.id === id)
  if (!m?.call) return null
  const conv = app.conversations.find((x) => x.id === m.conversationId)
  const c = app.characters.find((x) => x.id === conv?.characterIds?.[0])
  const first = c?.name.split(' ')[0] ?? 'Them'
  const lines = m.call.lines ?? []
  return (
    <Floating title={`${callIcon(m.call)} ${c?.name ?? 'Call'}`} onClose={onClose} testId="call-detail">
      <p className="float-text">
        {new Date(m.createdAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {callWords(m.call)}
      </p>
      {lines.length ? (
        <div className="call-transcript tall" data-testid="call-detail-transcript">
          {lines.map((l, i) => (
            <p key={i} className={l.who === 'me' ? 'me' : ''}>
              <b>{l.who === 'me' ? 'You' : first}</b> <Mark text={l.text} words={words} />
            </p>
          ))}
        </div>
      ) : (
        <p className="hint">{m.call.kind === 'done' ? 'Nothing was written down from this call.' : 'No transcript for this one.'}</p>
      )}
      <div className="row-actions">
        <button
          type="button"
          className="text-action"
          onClick={() => {
            onClose()
            app.go({ name: 'chat', id: m.conversationId })
          }}
          data-testid="call-open-chat"
        >
          💬 Open chat
        </button>
        {app.canCall(m.conversationId) && (
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              onClose()
              app.startCall(m.conversationId)
            }}
            data-testid="call-detail-back"
          >
            📞 Call back
          </button>
        )}
      </div>
    </Floating>
  )
}

// Wake-up and goodnight calls: they ring you at the time you pick.
export function WakeCallsWindow({ onClose, characterId }) {
  const app = useApp()
  const people = app.characters.filter((c) => !c.blocked && app.conversations.some((v) => v.characterIds.length === 1 && v.characterIds[0] === c.id))
  const fresh = (kind = 'wake') => ({ id: makeId('wake'), characterId: characterId ?? people[0]?.id ?? '', kind, time: kind === 'wake' ? '07:30' : '23:00', days: 'daily', on: true })
  const [list, setList] = useState(() => {
    const now = app.settings.wakeCalls ?? []
    return characterId && !now.some((w) => w.characterId === characterId) ? [...now, fresh()] : now
  })
  const patch = (id, p) => setList((l) => l.map((w) => (w.id === id ? { ...w, ...p, ...(p.time || p.days ? { lastDay: undefined } : {}) } : w)))
  return (
    <Floating title="⏰ Wake-up & goodnight calls" onClose={onClose} testId="wake-calls">
      <p className="float-text">They call you at the time you pick: a wake-up call in the morning, or a soft goodnight call that lets you fall asleep on the line. If the app isn&apos;t open, it&apos;s a missed call and a voicemail.</p>
      {!people.length && <p className="hint">Start a chat with someone first.</p>}
      {list.map((w) => (
        <div key={w.id} className={`wake-row ${w.on ? '' : 'off'}`} data-testid="wake-row">
          <select value={w.characterId} onChange={(e) => patch(w.id, { characterId: e.target.value })} aria-label="Who calls" data-testid="wake-who">
            {people.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select value={w.kind} onChange={(e) => patch(w.id, { kind: e.target.value })} aria-label="Kind of call" data-testid="wake-kind">
            <option value="wake">⏰ Wake me up</option>
            <option value="night">🌙 Say goodnight</option>
          </select>
          <input type="time" value={w.time} onChange={(e) => patch(w.id, { time: e.target.value })} aria-label="Time" data-testid="wake-time" />
          <select value={w.days} onChange={(e) => patch(w.id, { days: e.target.value })} aria-label="Days" data-testid="wake-days">
            <option value="daily">Every day</option>
            <option value="weekdays">Weekdays</option>
          </select>
          <label className="wake-on">
            <input type="checkbox" checked={!!w.on} onChange={(e) => patch(w.id, { on: e.target.checked })} data-testid="wake-on" /> On
          </label>
          <button type="button" className="link danger" onClick={() => setList((l) => l.filter((x) => x.id !== w.id))} aria-label="Delete" data-testid="wake-delete">
            ✕
          </button>
        </div>
      ))}
      <div className="row-actions">
        {!!people.length && (
          <>
            <button type="button" className="text-action" onClick={() => setList((l) => [...l, fresh('wake')])} data-testid="wake-add">
              + Wake-up call
            </button>
            <button type="button" className="text-action" onClick={() => setList((l) => [...l, fresh('night')])} data-testid="night-add">
              + Goodnight call
            </button>
          </>
        )}
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            app.saveWakeCalls(list.filter((w) => w.characterId))
            app.showToast(list.some((w) => w.on) ? '⏰ Calls scheduled' : 'Saved', 2500)
            onClose()
          }}
          data-testid="wake-save"
        >
          Save
        </button>
      </div>
    </Floating>
  )
}
