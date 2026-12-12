// The pieces of a character you can change: who they are, their voice,
// replies, daily routine and how they text you. The profile page shows them
// in place (everything saves on its own), and the new-character form uses
// them too.
import { useEffect, useRef, useState } from 'react'
import { TunerWindow } from './Tuner.jsx'
import { useApp } from '../store.js'
import { listVoices, isRealPerson, REPLY_CAPS, textHabit } from '../main.js'
import { VOICE_ENGINES, activeEngine, listEngineVoices, voiceFor, speak, canMakeSounds } from '../voice.js'
import { VoiceDesigner } from './MediaWindows.jsx'
import { VoiceBuilder } from './VoiceBuilder.jsx'
import { SoundPicker, VibePicker } from './SoundPickers.jsx'
import { DAYS, defaultSchedule, describeSchedule, availability, generateSchedule, timeIn } from '../schedule.js'
import { INTRO_MAX_LINES, introDraft, introPatch } from '../intro.js'

let ZONES = null
export function allZones() {
  if (!ZONES) {
    try {
      ZONES = Intl.supportedValuesOf('timeZone')
    } catch {
      ZONES = ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Kolkata', 'Australia/Sydney']
    }
  }
  return ZONES
}

// A working copy of a character that saves itself a moment after each change
// (and right away when you leave). Changes made elsewhere flow in for
// anything you are not editing.
export function useLiveDraft(stored, save, delay = 600) {
  const [draft, setDraft] = useState(stored)
  const dirty = useRef(new Set())
  const latest = useRef(draft)
  latest.current = draft
  const [savedAt, setSavedAt] = useState(0)
  const flush = () => {
    if (!dirty.current.size) return
    const keys = [...dirty.current]
    dirty.current.clear()
    const p = Object.fromEntries(keys.map((k) => [k, latest.current[k]]))
    // Never save a contact without a name.
    if ('name' in p && !String(p.name ?? '').trim()) delete p.name
    if (Object.keys(p).length) {
      save(p)
      setSavedAt(Date.now())
    }
  }
  useEffect(() => {
    setDraft((d) => {
      if (!stored) return d
      const next = { ...stored }
      for (const k of dirty.current) next[k] = d[k]
      return next
    })
  }, [stored])
  useEffect(() => {
    if (!dirty.current.size) return
    const t = window.setTimeout(flush, delay)
    return () => window.clearTimeout(t)
  }, [draft])
  useEffect(() => flush, [])
  const patch = (p) => {
    for (const k of Object.keys(p)) dirty.current.add(k)
    setDraft((d) => ({ ...d, ...p }))
  }
  return [draft, patch, savedAt]
}

// Persona, tuner, introduction and gender.
export function PersonaFields({ c, patch, withDescription = false }) {
  const [tuning, setTuning] = useState(false)
  const [undoPersona, setUndoPersona] = useState(null)
  return (
    <>
      {withDescription && (
        <label className="field">
          Description
          <textarea value={c.description} onChange={(e) => patch({ description: e.target.value })} />
        </label>
      )}
      <label className="field">
        Persona
        <textarea rows={8} value={c.persona} onChange={(e) => patch({ persona: e.target.value })} data-testid="persona" />
      </label>
      <div className="persona-tools">
        <button type="button" className="text-action" onClick={() => setTuning(true)} data-testid="open-tuner">
          🎚️ Tune personality
        </button>
        {undoPersona != null && (
          <button type="button" className="text-action" onClick={() => (patch({ persona: undoPersona }), setUndoPersona(null))} data-testid="tuner-undo">
            Undo tuning
          </button>
        )}
      </div>
      {tuning && (
        <TunerWindow
          character={c}
          onClose={() => setTuning(false)}
          onApply={(persona, levels) => {
            setUndoPersona(c.persona)
            patch({ persona, tunedAt: Date.now(), tuning: levels })
          }}
        />
      )}
      <IntroEditor lines={introDraft(c)} onChange={(lines) => patch(introPatch(lines))} name={c.name} />
      <label className="field">
        Gender
        <select value={c.gender} onChange={(e) => patch({ gender: e.target.value })}>
          <option value="female">Female</option>
          <option value="male">Male</option>
          <option value="nonbinary">Nonbinary</option>
          <option value="creature">Creature</option>
          <option value="object">Object</option>
        </select>
      </label>
    </>
  )
}

// The introduction: how a new chat starts, as their texts and yours in order.
export function IntroEditor({ lines, onChange, name, testId = 'intro-editor' }) {
  const first = (name || '').trim().split(' ')[0] || 'Them'
  const set = (i, p) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const move = (i, d) => {
    const j = i + d
    if (j < 0 || j >= lines.length) return
    const next = [...lines]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  const add = (from) => onChange([...lines, { from, text: '' }])
  const full = lines.length >= INTRO_MAX_LINES
  return (
    <div className="field intro-editor" data-testid={testId} data-keywords="greeting first message opening introduction">
      Introduction
      <small className="hint">How a new chat with {first} starts: their texts and yours, in order. Tap a name to switch who sends it.</small>
      {lines.length === 0 && <p className="intro-empty">No introduction, so a new chat starts empty.</p>}
      {lines.length > 0 && (
        <ol className="intro-lines">
          {lines.map((l, i) => (
            <li key={i} className={`intro-line ${l.from}`} data-testid="intro-line" data-from={l.from}>
              <span className="intro-head">
                <button type="button" className="intro-who" onClick={() => set(i, { from: l.from === 'me' ? 'them' : 'me' })} aria-label={`Sent by ${l.from === 'me' ? 'you' : first}. Tap to switch.`} data-testid="intro-who">
                  {l.from === 'me' ? 'You' : first}
                </button>
                <span className="intro-tools">
                  <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button type="button" aria-label="Move down" disabled={i === lines.length - 1} onClick={() => move(i, 1)}>
                    ↓
                  </button>
                  <button type="button" aria-label="Remove" onClick={() => onChange(lines.filter((_, j) => j !== i))} data-testid="intro-remove">
                    ✕
                  </button>
                </span>
              </span>
              <textarea rows={2} value={l.text} onChange={(e) => set(i, { text: e.target.value })} placeholder={l.from === 'me' ? 'What you text' : `What ${first} texts`} data-testid="intro-text" />
            </li>
          ))}
        </ol>
      )}
      <span className="intro-add">
        <button type="button" className="chip" disabled={full} onClick={() => add('them')} data-testid="intro-add-them">
          + {first} texts
        </button>
        <button type="button" className="chip" disabled={full} onClick={() => add('me')} data-testid="intro-add-me">
          + You text
        </button>
      </span>
      {lines.at(-1)?.from === 'me' && lines.at(-1)?.text.trim() && (
        <small className="hint" data-testid="intro-answers">
          It ends with your text, so {first} answers it when a new chat starts.
        </small>
      )}
      {lines.some((l) => /\{\{\s*(user|char)\s*\}\}/i.test(l.text)) && <small className="hint">{'{{user}}'} becomes your name and {'{{char}}'} becomes theirs.</small>}
    </div>
  )
}

// How long their replies are: up to them, the story and their mood. A
// texting habit nudges it; the only hard limit is a cap you set.
export function RepliesFields({ c, patch }) {
  const app = useApp()
  const first = (c.name || '').trim().split(' ')[0] || 'They'
  const habit = textHabit(c)
  const appCap = Number(app.settings.replyCapWords) || 0
  const own = c.replyCapWords == null || c.replyCapWords === '' ? '' : String(c.replyCapWords)
  return (
    <>
      <p className="hint">The length of each text comes from who {first} is, what is happening in the story and how they feel.</p>
      <div className="field" data-keywords="length short long brief chatty texting habit">
        Texting habit
        <div className="seg" role="radiogroup" data-testid="text-habit">
          {[
            ['', 'Up to them'],
            ['brief', 'Usually brief'],
            ['chatty', 'Usually chatty'],
          ].map(([v, label]) => (
            <button key={v || 'any'} type="button" role="radio" aria-checked={habit === v} className={habit === v ? 'on' : ''} onClick={() => patch({ textHabit: v })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <label className="field" data-keywords="reply length limit cap max words tokens">
        Longest reply
        <select value={own} onChange={(e) => patch({ replyCapWords: e.target.value === '' ? undefined : Number(e.target.value) })} data-testid="char-reply-cap">
          <option value="">Same as Settings ({appCap ? `about ${appCap} words` : 'no limit'})</option>
          {REPLY_CAPS.map((w) => (
            <option key={w} value={String(w)}>
              {w ? `About ${w} words` : 'No limit'}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}

// Their AI voice, a preview, voice design and the device fallback.
export function VoiceFields({ c, patch }) {
  const app = useApp()
  const [deviceVoices, setDeviceVoices] = useState([])
  const [engine, setEngine] = useState(() => activeEngine(app.settings))
  const [aiVoices, setAiVoices] = useState([])
  const [previewing, setPreviewing] = useState(false)
  const [designing, setDesigning] = useState(false)
  const [builder, setBuilder] = useState(false)
  useEffect(() => {
    const load = () => setDeviceVoices(listVoices())
    load()
    if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.addEventListener('voiceschanged', load)
      return () => speechSynthesis.removeEventListener('voiceschanged', load)
    }
  }, [])
  useEffect(() => {
    let live = true
    if (engine === 'browser') setAiVoices([])
    else listEngineVoices(engine, app.settings).then((v) => live && setAiVoices(v))
    return () => {
      live = false
    }
  }, [engine])
  const currentVoice = voiceFor(c, engine)
  return (
    <>
      <div className="voice-row">
        <label className="field grow">
          Engine
          <select value={engine} onChange={(e) => setEngine(e.target.value)}>
            {VOICE_ENGINES.filter((v) => v.id !== 'auto').map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
                {v.id === activeEngine(app.settings) ? ' (in use)' : ''}
              </option>
            ))}
          </select>
        </label>
        {engine !== 'browser' && (
          <label className="field grow">
            AI voice
            <select value={currentVoice} onChange={(e) => patch({ aiVoices: { ...(c.aiVoices ?? {}), [engine]: e.target.value } })} data-testid="ai-voice">
              {aiVoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.g && v.g !== 'any' ? ` · ${v.g}` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <button
        type="button"
        className="key-panel-btn"
        disabled={previewing}
        onClick={async () => {
          setPreviewing(true)
          const settings = { ...app.settings, voiceProvider: engine }
          await speak(c.greeting || `Hi, I'm ${c.name}.`, c, settings, (why) => app.showToast(`AI voice failed, used device voice. ${why}`, 4000))
          setPreviewing(false)
        }}
      >
        {previewing ? 'Speaking…' : '🔊 Preview voice'}
      </button>
      <button type="button" className="key-panel-btn" onClick={() => setBuilder(true)} data-testid="open-voice-builder">
        🎙️ Custom HD voice{c.hdVoiceId ? ' (assigned)' : ''}
      </button>
      {builder && <VoiceBuilder assignTo={c.id} onClose={() => setBuilder(false)} />}
      {engine === 'elevenlabs' && canMakeSounds(app.settings) && !isRealPerson(c) && (
        <button type="button" className="key-panel-btn" onClick={() => setDesigning(true)} data-testid="design-voice">
          ✨ Design a voice from a description
        </button>
      )}
      {designing && (
        <VoiceDesigner
          c={c}
          onClose={() => setDesigning(false)}
          onSaved={(v) => {
            setAiVoices((list) => [{ id: v.id, name: v.name, g: 'any' }, ...list.filter((x) => x.id !== v.id)])
            patch({ aiVoices: { ...(c.aiVoices ?? {}), elevenlabs: v.id } })
          }}
        />
      )}
      <details className="fold">
        <summary>Device voice (fallback)</summary>
        <label className="field">
          Voice
          <select value={c.voiceURI} onChange={(e) => patch({ voiceURI: e.target.value })}>
            <option value="">Match pitch</option>
            {deviceVoices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Pitch {c.pitch.toFixed(2)}
          <input type="range" min={0.5} max={2} step={0.01} value={c.pitch} onChange={(e) => patch({ pitch: Number(e.target.value) })} />
        </label>
        <label className="field">
          Rate {c.rate.toFixed(2)}
          <input type="range" min={0.5} max={1.6} step={0.01} value={c.rate} onChange={(e) => patch({ rate: Number(e.target.value) })} />
        </label>
      </details>
    </>
  )
}

// Their time zone: follows where they live unless you pick one.
export function ZoneField({ c, patch }) {
  return (
    <label className="field" data-keywords="time zone timezone clock">
      Their time zone
      <select value={c.timeZone ?? ''} onChange={(e) => patch({ timeZone: e.target.value || undefined })} data-testid="char-timezone">
        <option value="">{c.place?.tz ? `Same as where they live (${c.place.tz.replace(/_/g, ' ')})` : 'Same as yours'}</option>
        {allZones().map((z) => (
          <option key={z} value={z}>
            {z.replace(/_/g, ' ')}
          </option>
        ))}
      </select>
      {(c.timeZone || c.place?.tz) && <small className="hint">It's {timeIn(c.timeZone || c.place.tz, new Date(), true)} there now. They live on their own clock: their schedule shifts to match.</small>}
    </label>
  )
}

// Text me, blocked, typos, their sound and vibration.
export function TextingFields({ c, patch }) {
  return (
    <>
      <label className="toggle-row">
        <span className="toggle-copy">
          <span>Text me</span>
          <small>They may text you first while the app is open.</small>
        </span>
        <input
          type="checkbox"
          className="switch"
          checked={!!c.textMe}
          onChange={(e) => {
            patch({ textMe: e.target.checked })
            if (e.target.checked && typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission()
          }}
          data-testid="char-text-me"
        />
      </label>
      <label className="toggle-row">
        <span className="toggle-copy">
          <span>Blocked</span>
          <small>Blocked characters never reply or text you.</small>
        </span>
        <input type="checkbox" className="switch" checked={!!c.blocked} onChange={(e) => patch({ blocked: e.target.checked, textMe: e.target.checked ? false : c.textMe })} data-testid="char-blocked" />
      </label>
      <label className="field">
        Typos when texting
        <select value={c.typos ?? 'auto'} onChange={(e) => patch({ typos: e.target.value })} data-testid="char-typos">
          <option value="auto">Automatic (fits who they are)</option>
          <option value="never">Never</option>
          <option value="sometimes">Sometimes</option>
          <option value="often">Often</option>
        </select>
        <small className="hint">They slip now and then, and fix it with an *correction or a quiet edit.</small>
      </label>
      <SoundPicker value={c.notifySound} onChange={(v) => patch({ notifySound: v })} allowDefault label="Their message sound" testId="char-sound" />
      <VibePicker value={c.notifyVibe} onChange={(v) => patch({ notifyVibe: v })} allowDefault label="Their vibration" />
    </>
  )
}

export function ImportedFrom({ c }) {
  if (!c.imported || !c.importSources?.length) return null
  return (
    <details className="fold">
      <summary>Imported from {c.importSources.length} sources</summary>
      <ul className="plain-list">
        {c.importSources.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>
    </details>
  )
}

// Daily routine: when they sleep and work. Shapes when they can text you.
export function ScheduleEditor({ c, patch, heading = true }) {
  const app = useApp()
  const [working, setWorking] = useState(false)
  const sched = c.schedule ?? defaultSchedule(c)
  const set = (next) => patch({ schedule: { ...sched, ...next, generated: 'edited' } })
  const a = availability(sched)
  const time = (d) => d?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return (
    <>
      {heading && <h2>Daily routine</h2>}
      <p className="hint">
        {c.schedule ? describeSchedule(sched) : `Using a default routine: ${describeSchedule(sched)}`}
        <br />
        Right now: {a.state === 'asleep' ? 'asleep' : a.label}
        {a.until ? ` until ${time(a.until)}` : ''}. With simulated texting on, this decides how fast they answer and when they text you.
      </p>
      <div className="sched-grid" data-testid="schedule">
        <span>😴 Sleeps</span>
        <input type="time" value={sched.sleep.start} onChange={(e) => set({ sleep: { ...sched.sleep, start: e.target.value } })} />
        <span>to</span>
        <input type="time" value={sched.sleep.end} onChange={(e) => set({ sleep: { ...sched.sleep, end: e.target.value } })} />
        <span>💼 Works</span>
        {sched.work ? (
          <>
            <input type="time" value={sched.work.start} onChange={(e) => set({ work: { ...sched.work, start: e.target.value } })} />
            <span>to</span>
            <input type="time" value={sched.work.end} onChange={(e) => set({ work: { ...sched.work, end: e.target.value } })} />
          </>
        ) : (
          <button type="button" className="chip span3" onClick={() => set({ work: { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00', label: 'at work' } })}>
            ＋ Add a job
          </button>
        )}
      </div>
      {sched.work && (
        <>
          <div className="day-chips">
            {DAYS.map((d, i) => (
              <button
                key={d}
                type="button"
                className={sched.work.days?.includes(i) ? 'on' : ''}
                onClick={() => {
                  const days = sched.work.days?.includes(i) ? sched.work.days.filter((x) => x !== i) : [...(sched.work.days ?? []), i].sort()
                  set({ work: { ...sched.work, days } })
                }}
              >
                {d[0]}
              </button>
            ))}
            <button type="button" className="chip" onClick={() => set({ work: null })}>
              No job
            </button>
          </div>
          <label className="field">
            While working they are…
            <input value={sched.work.label ?? ''} placeholder="at work" onChange={(e) => set({ work: { ...sched.work, label: e.target.value } })} />
          </label>
        </>
      )}
      <button
        type="button"
        className="key-panel-btn"
        disabled={working}
        onClick={async () => {
          setWorking(true)
          const schedule = await generateSchedule(app.settings, c)
          patch({ schedule })
          setWorking(false)
        }}
      >
        {working ? 'Thinking…' : '✨ Make a routine that fits them'}
      </button>
    </>
  )
}
