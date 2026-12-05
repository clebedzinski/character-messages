// Windows and bits of UI for the real world around the story: time skip, plot
// twist, countdowns (window and the pill at the top of a chat), the place
// picker for weather and time zones, and the seasonal touches on the chat list.
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { SKIPS, TWISTS, countdownLabel, daysUntil, fmtDay, guessEmoji } from '../world.js'
import { parseDay } from '../texting.js'
import { findPlaces } from '../weather.js'
import { holidayChip, regionOf, seasonalTouch } from '../seasons.js'

export function TimeSkipWindow({ conversation, onClose }) {
  const app = useApp()
  const [custom, setCustom] = useState('')
  const go = (skip) => {
    onClose()
    app.timeSkip(conversation.id, skip)
  }
  return (
    <Floating title="Time skip" onClose={onClose} testId="time-skip-window">
      <p className="float-text">The story jumps ahead with a card saying what happened in between, then they text you from the other side of the gap.</p>
      <div className="skip-options">
        {SKIPS.map((s) => (
          <button key={s.id} type="button" className="schedule-option" onClick={() => go(s)} data-testid={`skip-${s.id}`}>
            <span>{s.icon}</span> {s.label}
          </button>
        ))}
      </div>
      <label className="field">
        Or say how far
        <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Two years later, after the wedding…" data-testid="skip-custom" />
      </label>
      <button type="button" className="btn primary" disabled={!custom.trim()} onClick={() => go({ id: 'custom', label: custom.trim(), phrase: custom.trim() })} data-testid="skip-custom-go">
        Skip ahead
      </button>
    </Floating>
  )
}

export function PlotTwistWindow({ conversation, onClose }) {
  const app = useApp()
  const [level, setLevel] = useState('spicy')
  return (
    <Floating title="Plot twist" onClose={onClose} testId="plot-twist-window">
      <p className="float-text">Something unexpected happens in their next message. How wild?</p>
      <div className="segmented twist-dial" role="radiogroup" aria-label="How wild">
        {Object.entries(TWISTS).map(([id, t]) => (
          <button key={id} type="button" role="radio" aria-checked={level === id} className={level === id ? 'on' : ''} onClick={() => setLevel(id)} data-testid={`twist-${id}`}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>
      <p className="hint">{TWISTS[level].what.replace(/^./, (c) => c.toUpperCase())}.</p>
      <button
        type="button"
        className="btn primary"
        onClick={() => {
          onClose()
          app.plotTwist(conversation.id, level)
        }}
        data-testid="twist-go"
      >
        Twist it
      </button>
    </Floating>
  )
}

const today = () => {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function CountdownWindow({ conversation, onClose }) {
  const app = useApp()
  const list = app.countdownsOf(conversation.id)
  const [title, setTitle] = useState('')
  const [day, setDay] = useState('')
  const at = day ? parseDay(day) : null
  async function add() {
    if (!title.trim() || !at) return
    await app.addCountdown(conversation.id, { title: title.trim(), at }, { quiet: false })
    setTitle('')
    setDay('')
  }
  return (
    <Floating title="Countdowns" onClose={onClose} testId="countdown-window">
      {list.length === 0 && <p className="float-text">Nothing to count down to yet. Add a trip, a date or a concert; they get more excited as it gets close, and they can add their own when you make plans.</p>}
      <div className="countdown-list">
        {list.map((cd) => (
          <div key={cd.id} className="countdown-row" data-testid="countdown-row">
            <span className="cd-emoji">{cd.emoji}</span>
            <span className="cd-copy">
              <b>{cd.title}</b>
              <small>
                {fmtDay(cd.at)} · {countdownLabel(cd)}
                {cd.by && cd.by !== 'user' ? ` · added by ${app.characters.find((c) => c.id === cd.by)?.name.split(' ')[0] ?? 'them'}` : ''}
              </small>
            </span>
            <button type="button" className="icon-btn small" aria-label={`Remove ${cd.title}`} onClick={() => app.removeCountdown(conversation.id, cd.id)}>
              ✕
            </button>
          </div>
        ))}
      </div>
      <div className="countdown-add">
        <input className="float-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`What's coming up? ${guessEmoji(title)}`} data-testid="countdown-title" />
        <input className="float-input" type="date" min={today()} value={day} onChange={(e) => setDay(e.target.value)} data-testid="countdown-date" aria-label="The day" />
        <button type="button" className="btn primary" disabled={!title.trim() || !at} onClick={add} data-testid="countdown-add">
          Add countdown
        </button>
      </div>
    </Floating>
  )
}

// The nearest countdown, pinned at the top of the chat.
export function CountdownPill({ conversation, onOpen }) {
  const app = useApp()
  const next = app.countdownsOf(conversation.id).find((cd) => daysUntil(cd.at) >= 0)
  if (!next) return null
  const d = daysUntil(next.at)
  return (
    <button type="button" className={`countdown-pill ${d === 0 ? 'today' : ''}`} onClick={onOpen} data-testid="countdown-pill">
      <span>{next.emoji}</span> {next.title} · <b>{d === 0 ? 'today!' : d === 1 ? 'tomorrow' : `${d} days`}</b>
    </button>
  )
}

// Search for a city (Open-Meteo), for the weather and a character's time zone.
export function PlacePicker({ value, onChange, label, testId, placeholder = 'Search for a city' }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (q.trim().length < 2) return setResults(null)
    let alive = true
    const t = window.setTimeout(async () => {
      try {
        const list = await findPlaces(q)
        if (alive) {
          setResults(list)
          setError('')
        }
      } catch {
        if (alive) setError("Couldn't search for places just now.")
      }
    }, 350)
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [q])
  return (
    <div className="place-picker" data-testid={testId}>
      <span className="place-label">{label}</span>
      {value?.label ? (
        <div className="place-chosen">
          <span>📍 {value.label}</span>
          <button type="button" className="text-action" onClick={() => onChange(null)} data-testid={`${testId}-clear`}>
            Change
          </button>
        </div>
      ) : (
        <>
          <input className="float-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} data-testid={`${testId}-input`} />
          {error && <small className="bad-text">{error}</small>}
          {results?.length === 0 && <small className="hint">No places by that name.</small>}
          {results?.length > 0 && (
            <div className="place-results">
              {results.map((p) => (
                <button
                  key={`${p.lat},${p.lon}`}
                  type="button"
                  onClick={() => {
                    onChange(p)
                    setQ('')
                    setResults(null)
                  }}
                  data-testid={`${testId}-result`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

// Snow on the chat list in December, pumpkins at Halloween, hearts before Valentine's.
export function SeasonalLayer() {
  const app = useApp()
  const touch = app.settings.seasonal === false ? null : seasonalTouch(new Date(), regionOf(app.settings))
  const flakes = useMemo(() => {
    if (!touch) return []
    const ch = touch === 'snow' ? ['❄', '❅', '•', '•', '•'] : touch === 'halloween' ? ['🎃', '🦇', '👻'] : touch === 'hearts' ? ['💗', '💕'] : ['✨']
    const n = touch === 'snow' ? 28 : 10
    return Array.from({ length: n }, (_, i) => ({
      ch: ch[i % ch.length],
      style: { left: `${(i * 37) % 100}%`, animationDelay: `${-((i * 1.7) % 14)}s`, animationDuration: `${10 + ((i * 3) % 9)}s`, fontSize: `${touch === 'snow' ? 8 + ((i * 5) % 9) : 14 + ((i * 3) % 8)}px` },
    }))
  }, [touch])
  if (!touch || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null
  return (
    <div className={`seasonal seasonal-${touch}`} aria-hidden="true" data-testid="seasonal-layer" data-touch={touch}>
      {flakes.map((f, i) => (
        <i key={i} style={f.style}>
          {f.ch}
        </i>
      ))}
    </div>
  )
}

export function HolidayChip() {
  const app = useApp()
  if (app.settings.holidays === false) return null
  const chip = holidayChip(new Date(), regionOf(app.settings))
  if (!chip) return null
  return (
    <div className="holiday-chip" data-testid="holiday-chip">
      <span>{chip.emoji}</span> {chip.text}
    </div>
  )
}
