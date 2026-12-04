import { useEffect, useState } from 'react'
import { TunerWindow } from './Tuner.jsx'
import { useApp } from '../store.js'
import { Avatar, IconBack, BLANK_CHARACTER, listVoices, imagePrompt, fileToDataUrl, isRealPerson } from '../main.js'
import { VOICE_ENGINES, activeEngine, listEngineVoices, voiceFor, speak, canMakeSounds } from '../voice.js'
import { VoiceDesigner } from './MediaWindows.jsx'
import { Confirm } from './Floating.jsx'
import { ConsentChoice } from './ConsentChoice.jsx'
import { PhotoPicker } from './PhotoPicker.jsx'
import { SoundPicker, VibePicker } from './SoundPickers.jsx'
import { findPhotos } from '../research.js'
import { DAYS, defaultSchedule, describeSchedule, availability, generateSchedule, timeIn } from '../schedule.js'
import { PlacePicker } from './WorldWindows.jsx'

let ZONES = null
function allZones() {
  if (!ZONES) {
    try {
      ZONES = Intl.supportedValuesOf('timeZone')
    } catch {
      ZONES = ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Kolkata', 'Australia/Sydney']
    }
  }
  return ZONES
}

export function EditCharacter({ id }) {
  const app = useApp()
  const existing = app.characters.find((c) => c.id === id)
  const [c, setC] = useState(existing ?? BLANK_CHARACTER)
  const [prompt, setPrompt] = useState('')
  const [drafting, setDrafting] = useState(false)
  const [deviceVoices, setDeviceVoices] = useState([])
  const [engine, setEngine] = useState(() => activeEngine(app.settings))
  const [aiVoices, setAiVoices] = useState([])
  const [previewing, setPreviewing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [picker, setPicker] = useState(false)
  const [designing, setDesigning] = useState(false)
  const [tuning, setTuning] = useState(false)
  const [undoPersona, setUndoPersona] = useState(null)
  const patch = (p) => setC((x) => ({ ...x, ...p }))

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
    <div className="screen settings" data-testid="edit-character">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">{existing ? 'Edit' : 'New character'}</h1>
        {existing && (
          <button type="button" className={`fav-btn ${c.favorite ? 'on' : ''}`} aria-label="Favorite" onClick={() => patch({ favorite: !c.favorite })}>
            {c.favorite ? '★' : '☆'}
          </button>
        )}
      </header>
      <form
        className="settings-body"
        onSubmit={(e) => {
          e.preventDefault()
          if (c.name.trim()) app.saveCharacter(c, !existing)
        }}
      >
        {!existing && (
          <>
            <div className="prompt-box">
              <textarea value={prompt} placeholder="make me a grumpy pirate cat" onChange={(e) => setPrompt(e.target.value)} />
              <button
                type="button"
                disabled={drafting || !prompt.trim()}
                onClick={() => {
                  setDrafting(true)
                  app
                    .draftFromPrompt(prompt)
                    .then(async (d) => {
                      setC((x) => ({ ...x, ...d }))
                      // A real picture from the internet, not a generated one.
                      const found = await findPhotos({ name: d.name, description: `${prompt} ${d.description}` }).catch(() => [])
                      if (found[0]) setC((x) => ({ ...x, avatarOverride: found[0].url, avatarSource: 'web' }))
                    })
                    .finally(() => setDrafting(false))
                }}
              >
                {drafting ? 'Writing…' : 'Fill from description'}
              </button>
            </div>
            <button type="button" className="import-link" onClick={() => app.go({ name: 'import' })}>
              📥 Or import someone from their profiles, chats, photos or a Character.AI character →
            </button>
          </>
        )}
        <div className="editor-hero">
          <Avatar
            press="view"
            testId="profile-photo"
            id={c.id || 'draft'}
            name={c.name || 'New'}
            description={c.description}
            category={c.category}
            gender={c.gender}
            override={c.avatarOverride}
            size={96}
          />
          <button type="button" className="text-action" onClick={() => setPicker(true)} data-testid="change-photo">
            {c.avatarOverride ? 'Change photo' : 'Add a photo'}
          </button>
        </div>
        <label className="field">
          Name
          <input required value={c.name} onChange={(e) => patch({ name: e.target.value })} />
        </label>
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
        <label className="field">
          Greeting
          <textarea value={c.greeting} onChange={(e) => patch({ greeting: e.target.value })} />
        </label>
        <label className="field">
          Description
          <textarea value={c.description} onChange={(e) => patch({ description: e.target.value })} />
        </label>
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

        <h2>Voice</h2>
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

        <h2>Replies</h2>
        <div className="segmented">
          {['short', 'medium', 'long'].map((len) => (
            <button key={len} type="button" className={c.length === len ? 'on' : ''} onClick={() => patch({ length: len, maxTokens: len === 'short' ? 80 : len === 'long' ? 500 : 200 })}>
              {len}
            </button>
          ))}
        </div>
        <label className="field">
          Tokens {c.maxTokens}
          <input type="range" min={40} max={1200} step={10} value={c.maxTokens} onChange={(e) => patch({ maxTokens: Number(e.target.value) })} />
        </label>

        <ScheduleEditor c={c} patch={patch} />

        <h2>Contact</h2>
        <label className="toggle-row">
          <span className="toggle-copy">
            <span>Favorite</span>
          </span>
          <input type="checkbox" className="switch" checked={!!c.favorite} onChange={(e) => patch({ favorite: e.target.checked })} />
        </label>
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
          />
        </label>
        <label className="toggle-row">
          <span className="toggle-copy">
            <span>Blocked</span>
            <small>Blocked characters never reply or text you.</small>
          </span>
          <input type="checkbox" className="switch" checked={!!c.blocked} onChange={(e) => patch({ blocked: e.target.checked, textMe: e.target.checked ? false : c.textMe })} />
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
        <label className="field">
          Their birthday
          <input type="date" value={c.birthday ?? ''} onChange={(e) => patch({ birthday: e.target.value })} data-testid="char-birthday" />
          <small className="hint">On the day, they know it and you get a reminder.</small>
        </label>
        <PlacePicker
          label="Where they live"
          value={c.place}
          onChange={(p) => patch({ place: p ?? undefined })}
          testId="char-place"
          placeholder="A city, for their weather and time zone"
        />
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
        <SoundPicker value={c.notifySound} onChange={(v) => patch({ notifySound: v })} allowDefault label="Their message sound" testId="char-sound" />
        <VibePicker value={c.notifyVibe} onChange={(v) => patch({ notifyVibe: v })} allowDefault label="Their vibration" />
        {(isRealPerson(c) || c.realPerson === false) && <ConsentChoice character={c} onChange={patch} />}
        {c.imported && c.importSources?.length > 0 && (
          <details className="fold">
            <summary>Imported from {c.importSources.length} sources</summary>
            <ul className="plain-list">
              {c.importSources.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </details>
        )}

        <button className="primary" type="submit">
          Save
        </button>
        {existing && !existing.premade && (
          <button type="button" className="danger-btn" onClick={() => setConfirmDelete(true)}>
            Delete contact
          </button>
        )}
        {existing?.premade && (
          <button type="button" onClick={() => app.resetCharacter(existing.id).then(() => setC(app.characters.find((x) => x.id === existing.id) ?? existing))}>
            Reset premade
          </button>
        )}
      </form>
      {picker && <PhotoPicker character={c} onPick={patch} onClose={() => setPicker(false)} />}
      {confirmDelete && (
        <Confirm
          title={`Delete ${existing.name}?`}
          text="Their chats stay, but the contact is gone."
          confirmLabel="Delete"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            app.deleteCharacter(existing.id)
            app.back()
          }}
        />
      )}
    </div>
  )
}

// Daily routine: when they sleep and work. Shapes when they can text you.
function ScheduleEditor({ c, patch }) {
  const app = useApp()
  const [working, setWorking] = useState(false)
  const sched = c.schedule ?? defaultSchedule(c)
  const set = (next) => patch({ schedule: { ...sched, ...next, generated: 'edited' } })
  const a = availability(sched)
  const time = (d) => d?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return (
    <>
      <h2>Daily routine</h2>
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
