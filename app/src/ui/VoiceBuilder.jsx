// Custom HD voices: build one, hear it change feeling mid-sentence, export it.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { EMOTIONS, emotionSegments } from '../emotions.js'
import { HD_PROVIDERS, blankVoice, voiceJson, voiceZip, lineSsml, downloadBytes } from '../hdvoice.js'
import { speak, lastSpokenClip } from '../voice.js'

const SAMPLE = '[surprised] omg i cannot believe that happened!! [angry] and NOW I am furious [sad] ...actually I think I might be a little sad now.'

export function VoiceBuilder({ onClose, assignTo }) {
  const app = useApp()
  const [list, setList] = useState([])
  const [voice, setVoice] = useState(null)
  const [line, setLine] = useState(SAMPLE)
  const [busy, setBusy] = useState('')
  const [emotion, setEmotion] = useState('surprised')
  const fileRef = useRef(null)
  const reload = async () => setList((await app.listHdVoices()) ?? [])
  useEffect(() => {
    reload()
  }, [])
  const preset = voice?.emotions?.[emotion] ?? {}
  const patchEmotion = (p) => setVoice({ ...voice, emotions: { ...voice.emotions, [emotion]: { ...preset, ...p } } })
  async function save() {
    const saved = await app.saveHdVoice(voice)
    setVoice(saved)
    await reload()
    app.showToast('Voice saved')
  }
  return (
    <Floating
      title="Custom HD voices"
      onClose={onClose}
      testId="voice-builder"
      className="gi-card"
      footer={
        voice ? (
          <>
            <button type="button" className="btn" onClick={() => setVoice(null)}>
              All voices
            </button>
            <button type="button" className="btn primary" onClick={save} data-testid="voice-save">
              Save
            </button>
          </>
        ) : (
          <button type="button" className="btn primary" onClick={() => setVoice(blankVoice())} data-testid="voice-new">
            New voice
          </button>
        )
      }
    >
      {!voice && (
        <>
          <p className="hint">A voice can change feeling in the middle of one reply. Export it as a .voice.json or a zip (prosody map, emotion presets, samples) and bring it back later, or into another project.</p>
          <ul className="voice-list" data-testid="voice-list">
            {list.map((v) => (
              <li key={v.id}>
                <button type="button" onClick={() => setVoice(v)}>
                  <b>{v.name}</b>
                  <small>{HD_PROVIDERS.find((p) => p.id === v.provider)?.label}</small>
                </button>
                {assignTo && (
                  <button type="button" onClick={() => (app.assignHdVoice(assignTo, v.id), app.showToast(`Assigned to this character`), onClose())} data-testid="voice-assign">
                    Use
                  </button>
                )}
                <button type="button" className="danger-text" onClick={() => app.deleteHdVoice(v.id).then(reload)}>
                  Delete
                </button>
              </li>
            ))}
            {!list.length && <li className="hint">No custom voices yet.</li>}
          </ul>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()} data-testid="voice-import">
            Import a voice file
          </button>
          <input
            ref={fileRef}
            hidden
            type="file"
            accept=".json,.zip,application/json,application/zip"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              await app.importHdVoice(f)
              await reload()
              app.showToast('Voice imported')
            }}
          />
        </>
      )}
      {voice && (
        <div className="voice-editor" data-testid="voice-editor">
          <label className="field">
            Name
            <input value={voice.name} onChange={(e) => setVoice({ ...voice, name: e.target.value })} data-testid="voice-name" />
          </label>
          <label className="field">
            Provider
            <select value={voice.provider} onChange={(e) => setVoice({ ...voice, provider: e.target.value })} data-testid="voice-provider">
              {HD_PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Voice id
            <input value={voice.voiceId} placeholder="The id this provider uses" onChange={(e) => setVoice({ ...voice, voiceId: e.target.value })} data-testid="voice-id" />
          </label>
          <label className="field">
            Model
            <input value={voice.model} placeholder="Optional" onChange={(e) => setVoice({ ...voice, model: e.target.value })} />
          </label>
          {voice.provider === 'kokoro' && (
            <label className="field">
              Server address
              <input value={voice.baseUrl} placeholder="http://127.0.0.1:8880" onChange={(e) => setVoice({ ...voice, baseUrl: e.target.value })} />
            </label>
          )}
          <label className="field">
            Feeling to tune
            <select value={emotion} onChange={(e) => setEmotion(e.target.value)} data-testid="voice-emotion">
              {EMOTIONS.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Pitch {Number(preset.pitch ?? 1).toFixed(2)}
            <input type="range" min={0.5} max={1.8} step={0.01} value={preset.pitch ?? 1} onChange={(e) => patchEmotion({ pitch: Number(e.target.value) })} />
          </label>
          <label className="field">
            Rate {Number(preset.rate ?? 1).toFixed(2)}
            <input type="range" min={0.6} max={1.6} step={0.01} value={preset.rate ?? 1} onChange={(e) => patchEmotion({ rate: Number(e.target.value) })} />
          </label>
          <label className="field">
            Volume {Number(preset.volume ?? 1).toFixed(2)}
            <input type="range" min={0.2} max={1} step={0.01} value={preset.volume ?? 1} onChange={(e) => patchEmotion({ volume: Number(e.target.value) })} />
          </label>
          <label className="field">
            Pause before it (ms)
            <input type="number" min={0} max={800} value={preset.pauseMs ?? 0} onChange={(e) => patchEmotion({ pauseMs: Number(e.target.value) || 0 })} />
          </label>
          <label className="field">
            Test line
            <textarea rows={4} value={line} onChange={(e) => setLine(e.target.value)} data-testid="voice-line" />
          </label>
          <p className="hint" data-testid="voice-segments">
            {emotionSegments(line).length} stretch{emotionSegments(line).length === 1 ? '' : 'es'}: {emotionSegments(line).map((s) => s.emotion).join(' → ')}
          </p>
          <div className="model-tools">
            <button
              type="button"
              className="btn"
              disabled={!!busy}
              data-testid="voice-test"
              onClick={async () => {
                setBusy('Speaking…')
                try {
                  await speak(line, { id: 'voice-test', name: voice.name, pitch: voice.prosody?.pitch, rate: voice.prosody?.rate }, { ...app.settings, voiceEmotion: true }, (why) => app.showToast(why, 4000), undefined, {
                    script: line,
                    profile: voice,
                    fresh: true,
                  })
                } finally {
                  setBusy('')
                }
              }}
            >
              {busy || 'Play test'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                const clip = lastSpokenClip()
                if (!clip) return app.showToast('Play the test first, then save the audio.')
                const ext = /wav/i.test(clip.type) ? 'wav' : 'mp3'
                downloadBytes(clip, `${voice.name || 'voice'}-test.${ext}`, clip.type || 'audio/mpeg')
              }}
              data-testid="voice-audio"
            >
              Save audio
            </button>
            <button type="button" className="btn" onClick={() => downloadBytes(new TextEncoder().encode(voiceJson(voice)), `${voice.name || 'voice'}.voice.json`, 'application/json')} data-testid="voice-export-json">
              Export .voice.json
            </button>
            <button type="button" className="btn" onClick={() => downloadBytes(voiceZip(voice, voice.samples || []), `${voice.name || 'voice'}.zip`, 'application/zip')} data-testid="voice-export-zip">
              Export zip
            </button>
            <button type="button" className="btn" onClick={() => downloadBytes(new TextEncoder().encode(lineSsml(line, voice)), `${voice.name || 'line'}.ssml`, 'application/ssml+xml')} data-testid="voice-export-ssml">
              Export SSML
            </button>
          </div>
        </div>
      )}
    </Floating>
  )
}
