// Settings → Private mode: download a small AI model that runs on this device.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { LOCAL_MODELS, checkDevice, isDownloaded, loadLocal, deleteLocal, unloadLocal, localChat, localState, subscribeLocal, localName } from '../local.js'

const gb = (n) => `${n.toFixed(1)} GB`

export function PrivateMode({ Toggle }) {
  const app = useApp()
  const s = app.settings
  const set = app.updateSettings
  const [device, setDevice] = useState(null)
  const [state, setState] = useState({ ...localState })
  const [have, setHave] = useState({})
  const [pick, setPick] = useState(s.localModel || LOCAL_MODELS[0].id)
  const [hello, setHello] = useState('')
  const [space, setSpace] = useState(null)

  async function refresh() {
    const out = {}
    for (const m of LOCAL_MODELS) out[m.id] = await isDownloaded(m.id)
    setHave(out)
    try {
      const e = await navigator.storage?.estimate?.()
      if (e?.quota) setSpace({ free: (e.quota - (e.usage ?? 0)) / 1e9 })
    } catch {
      /* ignore */
    }
  }
  useEffect(() => subscribeLocal(setState), [])
  useEffect(() => {
    checkDevice().then(setDevice)
    refresh()
  }, [])

  const loadingThis = state.status === 'loading' && state.modelId === pick
  const chosen = LOCAL_MODELS.find((m) => m.id === pick)

  async function download() {
    setHello('')
    // Ask the browser to keep the model even when space runs low.
    try {
      await navigator.storage?.persist?.()
    } catch {
      /* ignore */
    }
    try {
      await loadLocal(pick)
      set({ localModel: pick })
      app.noteEvent?.('local')
    } catch {
      /* the error shows from localState */
    }
    refresh()
  }
  async function remove(id) {
    if (!window.confirm(`Delete ${localName(id)} from this device? You can download it again later.`)) return
    await deleteLocal(id)
    if (s.localModel === id) set({ localModel: '', localOnly: false })
    setHello('')
    refresh()
  }
  async function sayHello() {
    setHello('…')
    try {
      const t = await localChat({
        modelId: s.localModel,
        system: 'You are a friendly assistant inside a texting app. Reply with one short, warm sentence.',
        messages: [{ role: 'user', content: 'Say hello!' }],
        maxTokens: 48,
        temperature: 0.8,
      })
      setHello(t.trim() || '(empty reply)')
    } catch (err) {
      setHello(`Didn't work: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return (
    <>
      <p className="hint">
        A small AI model that runs on this device. Once it's downloaded, characters can reply without anything you write leaving the device, and without internet. It is slower and simpler
        than the online models, and the download is big, so use Wi-Fi.
      </p>
      <p className={`local-device ${device?.ok ? 'ok-text' : device ? 'bad-text' : ''}`} data-testid="local-device">
        {!device ? 'Checking this device…' : device.ok ? `✓ This device can run it (${device.gpu}).` : `✗ ${device.why}`}
      </p>
      <div className="local-models" role="radiogroup" aria-label="On-device model">
        {LOCAL_MODELS.map((m) => (
          <label key={m.id} className={`local-model ${pick === m.id ? 'picked' : ''}`} data-testid="local-model" data-id={m.id}>
            <input type="radio" name="local-model" checked={pick === m.id} onChange={() => setPick(m.id)} />
            <span className="local-copy">
              <strong>
                {m.name}
                {m.best && <em className="local-tag">recommended</em>}
                {s.localModel === m.id && <em className="local-tag on">in use</em>}
              </strong>
              <small>
                {m.note} · {gb(m.gb)}
                {have[m.id] ? ' · downloaded' : ''}
              </small>
            </span>
          </label>
        ))}
      </div>
      {space && chosen && !have[pick] && space.free < chosen.gb * 1.2 && <p className="hint bad-text">This device may not have enough free space ({gb(space.free)} free).</p>}
      {loadingThis && (
        <div className="local-progress" data-testid="local-progress">
          <div className="local-bar">
            <span style={{ width: `${Math.round(state.progress * 100)}%` }} />
          </div>
          <small>
            {state.text} {Math.round(state.progress * 100)}%
          </small>
        </div>
      )}
      {state.status === 'error' && state.modelId === pick && (
        <p className="hint bad-text" data-testid="local-error">
          {state.error}
        </p>
      )}
      <div className="model-tools">
        {s.localModel !== pick && (
          <button type="button" className="primary" disabled={!device?.ok || state.status === 'loading'} onClick={download} data-testid="local-download">
            {loadingThis ? 'Downloading…' : have[pick] ? 'Use this model' : `Download (${gb(chosen?.gb ?? 0)})`}
          </button>
        )}
        {s.localModel && (
          <button type="button" disabled={hello === '…'} onClick={sayHello} data-testid="local-hello">
            Say hello
          </button>
        )}
        {s.localModel && (
          <button
            type="button"
            className="text-action"
            onClick={() => {
              set({ localModel: '', localOnly: false })
              unloadLocal()
            }}
            data-testid="local-off"
          >
            Stop using it
          </button>
        )}
        {have[pick] && (
          <button type="button" className="text-action danger-text" onClick={() => remove(pick)} data-testid="local-delete">
            Delete download
          </button>
        )}
      </div>
      {hello && (
        <p className="test-result" data-testid="local-hello-text">
          {hello}
        </p>
      )}
      {s.localModel && (
        <>
          <Toggle
            label="Private mode"
            hint="Every reply, title, memory and suggestion comes from the on-device model, never an online AI. Pictures, AI voices, web search and transcription still use their own services: turn those off in their sections if nothing should leave the device."
            checked={s.localOnly}
            onChange={(v) => set({ localOnly: v })}
            testId="toggle-local-only"
          />
          {!s.localOnly && <p className="hint">Without private mode, the online models answer first. The on-device model steps in when you're offline or every online model is busy.</p>}
        </>
      )}
    </>
  )
}
