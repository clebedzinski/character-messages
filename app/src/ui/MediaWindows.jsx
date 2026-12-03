// Small windows for pictures and voice: ask for a different shot, lock a
// character's look, design a voice.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { isRealPerson } from '../main.js'
import { Floating } from './Floating.jsx'
import { designVoices, saveDesignedVoice, playBlob, stopVoice } from '../voice.js'

const SHOT_IDEAS = ['at night', 'closer up', 'from further away', 'smiling', 'in a different outfit', 'in black and white', 'from a different angle', 'in the morning light']

export function DifferentShot({ message, onClose }) {
  const app = useApp()
  const [ask, setAsk] = useState('')
  const v = message.versions[message.versionIndex]
  const src = app.images.find((i) => i.id === v?.photo?.imageId)?.src
  const go = (wish) => {
    if (!wish.trim()) return
    onClose()
    app.askDifferentShot(message.id, wish.trim())
  }
  return (
    <Floating
      title="Ask for a different shot"
      onClose={onClose}
      testId="shot-window"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={!ask.trim()} onClick={() => go(ask)} data-testid="shot-go">
            Ask
          </button>
        </>
      }
    >
      {src && <img className="shot-thumb" src={src} alt="" />}
      <label className="field">
        <span>Same photo, but…</span>
        <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="at night, closer, with the dog…" onKeyDown={(e) => e.key === 'Enter' && go(ask)} data-testid="shot-ask" autoFocus />
      </label>
      <div className="chip-wrap">
        {SHOT_IDEAS.map((x) => (
          <button key={x} type="button" className="chip" onClick={() => go(x)} data-testid="shot-chip">
            {x}
          </button>
        ))}
      </div>
    </Floating>
  )
}

// On the contact card: lock how a character looks from a few pictures.
export function LookSection({ c, first, sharedPhotos = [] }) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [chosen, setChosen] = useState([])
  const refs = c.look?.refs ?? []
  if (isRealPerson(c))
    return (
      <section className="cc-section" data-testid="cc-look">
        <h2>Look</h2>
        <p className="hint">Looks can't be locked for contacts based on real people.</p>
      </section>
    )
  async function save(sources) {
    setBusy(true)
    try {
      await app.setLook(c.id, sources)
    } finally {
      setBusy(false)
    }
  }
  const selfies = sharedPhotos.filter((p) => p.src)
  return (
    <section className="cc-section" data-testid="cc-look">
      <h2>Look</h2>
      <p className="hint">
        {refs.length
          ? `Every selfie, Storybook picture and comic of ${first} starts from these.`
          : `Add one to four pictures of ${first} and every selfie, Storybook picture and comic will show the same person. Works best with Gemini, OpenAI, fal or Replicate for images.`}
      </p>
      {refs.length > 0 && (
        <div className="look-refs" data-testid="look-refs">
          {refs.map((r, i) => (
            <span key={i} className="look-ref">
              <img src={r} alt="" />
              <button type="button" aria-label="Remove picture" onClick={() => save(refs.filter((_, k) => k !== i))}>
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
      {c.look?.description && (
        <label className="field">
          <span>How {first} looks</span>
          <textarea rows={3} defaultValue={c.look.description} onBlur={(e) => e.target.value !== c.look.description && app.setLookDescription(c.id, e.target.value)} data-testid="look-description" />
        </label>
      )}
      <div className="look-actions">
        <label className="text-action file-btn">
          {busy ? 'Saving…' : '＋ Add pictures'}
          <input
            type="file"
            accept="image/*"
            multiple
            hidden
            disabled={busy}
            data-testid="look-upload"
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              if (files.length) await save([...refs, ...files].slice(0, 4))
            }}
          />
        </label>
        {c.avatarSource !== 'web' && (
          <button
            type="button"
            className="text-action"
            disabled={busy}
            onClick={async () => {
              const pic = await app.profilePictureOf(c.id)
              if (pic) await save([...refs, pic].slice(0, 4))
            }}
            data-testid="look-use-avatar"
          >
            Use profile picture
          </button>
        )}
        {selfies.length > 0 && (
          <button type="button" className="text-action" disabled={busy} onClick={() => setPicking(true)} data-testid="look-pick">
            Pick from their photos
          </button>
        )}
        {refs.length > 0 && (
          <button type="button" className="text-action danger-text" disabled={busy} onClick={() => save([])} data-testid="look-clear">
            Unlock
          </button>
        )}
      </div>
      {picking && (
        <Floating
          title={`Pictures of ${first}`}
          onClose={() => setPicking(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setPicking(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={!chosen.length}
                onClick={async () => {
                  setPicking(false)
                  const srcs = selfies.filter((p) => chosen.includes(p.id)).map((p) => p.src)
                  setChosen([])
                  await save([...refs, ...srcs].slice(0, 4))
                }}
                data-testid="look-pick-go"
              >
                Use {chosen.length || ''}
              </button>
            </>
          }
        >
          <div className="pick-grid">
            {selfies.slice(0, 24).map((p) => (
              <button
                key={p.id}
                type="button"
                className={`pick ${chosen.includes(p.id) ? 'on' : ''}`}
                onClick={() => setChosen((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id].slice(0, 4 - refs.length)))}
              >
                <img src={p.src} alt="" />
              </button>
            ))}
          </div>
        </Floating>
      )}
    </section>
  )
}

// ElevenLabs: describe a voice, hear three takes, keep one.
export function VoiceDesigner({ c, onSaved, onClose }) {
  const app = useApp()
  const [desc, setDesc] = useState(() => [c.gender && c.gender !== 'any' ? c.gender : '', c.description].filter(Boolean).join(', ').slice(0, 300))
  const [takes, setTakes] = useState([])
  const [busy, setBusy] = useState('')
  const [playing, setPlaying] = useState(null)
  useEffect(() => () => stopVoice(), [])
  const sample = c.greeting && c.greeting.length >= 100 ? c.greeting : null
  async function make() {
    setBusy('making')
    setTakes([])
    try {
      setTakes(await designVoices(app.settings, desc.trim(), sample))
    } catch (e) {
      app.showToast(`Couldn't design a voice: ${e.message}`, 5000)
    } finally {
      setBusy('')
    }
  }
  async function keep(t) {
    setBusy(t.id)
    try {
      const id = await saveDesignedVoice(app.settings, `${c.name || 'Character'} (designed)`, desc.trim(), t.id)
      onSaved({ id, name: `${c.name || 'Character'} (designed)` })
      app.showToast('Voice saved to your ElevenLabs voices')
      onClose()
    } catch (e) {
      app.showToast(`Couldn't save the voice: ${e.message}`, 5000)
      setBusy('')
    }
  }
  return (
    <Floating title="Design a voice" onClose={onClose} testId="voice-designer">
      <label className="field">
        <span>Describe how they sound</span>
        <textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Warm, low voice, thirties, slight Irish accent, speaks slowly with a smile" data-testid="vd-desc" />
        <small className="hint">Age, accent, pitch, pace, texture, mood. ElevenLabs makes three versions to choose from.</small>
      </label>
      <button type="button" className="btn primary" disabled={!!busy || desc.trim().length < 20} onClick={make} data-testid="vd-make">
        {busy === 'making' ? 'Making voices…' : takes.length ? 'Try again' : 'Make voices'}
      </button>
      {takes.length > 0 && (
        <div className="vd-takes">
          {takes.map((t, i) => (
            <div key={t.id} className="vd-take" data-testid="vd-take">
              <button
                type="button"
                className="sense-play"
                aria-label={playing === t.id ? 'Stop' : `Play version ${i + 1}`}
                onClick={async () => {
                  if (playing === t.id) {
                    stopVoice()
                    return setPlaying(null)
                  }
                  setPlaying(t.id)
                  await playBlob(t.blob)
                  setPlaying((p) => (p === t.id ? null : p))
                }}
              >
                {playing === t.id ? '■' : '▶'}
              </button>
              <span>Version {i + 1}</span>
              <button type="button" className="text-action" disabled={!!busy} onClick={() => keep(t)} data-testid="vd-keep">
                {busy === t.id ? 'Saving…' : 'Use this'}
              </button>
            </div>
          ))}
        </div>
      )}
    </Floating>
  )
}
