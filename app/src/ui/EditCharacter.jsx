import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { Avatar, IconBack, BLANK_CHARACTER, listVoices, imagePrompt, fileToDataUrl, isRealPerson } from '../main.js'
import { VOICE_ENGINES, activeEngine, listEngineVoices, voiceFor, speak } from '../voice.js'
import { makeImage } from '../images.js'
import { Confirm } from './Floating.jsx'
import { ConsentChoice } from './ConsentChoice.jsx'

export function EditCharacter({ id }) {
  const app = useApp()
  const existing = app.characters.find((c) => c.id === id)
  const [c, setC] = useState(existing ?? BLANK_CHARACTER)
  const [prompt, setPrompt] = useState('')
  const [drafting, setDrafting] = useState(false)
  const [portrait, setPortrait] = useState(false)
  const [deviceVoices, setDeviceVoices] = useState([])
  const [engine, setEngine] = useState(() => activeEngine(app.settings))
  const [aiVoices, setAiVoices] = useState([])
  const [previewing, setPreviewing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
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

  async function generatePortrait() {
    setPortrait(true)
    try {
      const r = await makeImage(app.settings, imagePrompt(`portrait of ${c.name || 'a character'}. ${c.description}`), 0)
      if (r.demo) throw new Error('No image service answered.')
      const src = r.blob ? await fileToDataUrl(r.blob) : r.url
      patch({ avatarOverride: src })
    } catch (err) {
      app.setNotice(`Portrait failed: ${err instanceof Error ? err.message : err}`)
    } finally {
      setPortrait(false)
    }
  }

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
                    .then((d) => setC((x) => ({ ...x, ...d })))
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
          <label className="text-action">
            Upload
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) fileToDataUrl(f).then((src) => patch({ avatarOverride: src }))
              }}
            />
          </label>
          <button type="button" className="text-action" disabled={portrait} onClick={generatePortrait}>
            {portrait ? 'Painting…' : 'Generate portrait'}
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
          <textarea rows={8} value={c.persona} onChange={(e) => patch({ persona: e.target.value })} />
        </label>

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
