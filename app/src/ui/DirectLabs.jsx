// Direct picture labs: send a prompt and/or a picture straight to one service.
import { useState } from 'react'
import { useApp } from '../store.js'

const LABS = [
  ['pollinations', 'Direct to Pollinations.ai'],
  ['gemini', 'Direct to Gemini'],
  ['horde', 'Direct to AI Horde'],
]

export function DirectLabs() {
  const app = useApp()
  return (
    <div className="direct-labs" data-testid="direct-labs">
      {LABS.map(([id, title]) => (
        <Lab key={id} id={id} title={title} app={app} />
      ))}
    </div>
  )
}

function Lab({ id, title, app }) {
  const [prompt, setPrompt] = useState('')
  const [image, setImage] = useState('')
  const [characterId, setCharacterId] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')

  async function run() {
    setBusy(true)
    setError('')
    try {
      const rec = await app.directLab({ providerId: id, prompt, image, characterId })
      setResult(rec?.src || '')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="fold" data-testid={`lab-${id}`}>
      <summary>{title}</summary>
      <p className="hint">Send a prompt, a picture, or both. A picture is used as the reference for the new one.</p>
      <label className="field">
        Prompt
        <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="a rainy street at night" data-testid={`lab-${id}-prompt`} />
      </label>
      <label className="field">
        Picture (optional)
        <input
          type="file"
          accept="image/*"
          data-testid={`lab-${id}-image`}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (!file) return setImage('')
            const reader = new FileReader()
            reader.onload = () => setImage(String(reader.result || ''))
            reader.readAsDataURL(file)
          }}
        />
      </label>
      {image && <img src={image} alt="" className="gi-thumb" />}
      <label className="field">
        Save into a character's Storybook
        <select value={characterId} onChange={(e) => setCharacterId(e.target.value)} data-testid={`lab-${id}-character`}>
          <option value="">Collection only</option>
          {app.characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="primary" disabled={busy || (!prompt.trim() && !image)} onClick={run} data-testid={`lab-${id}-go`}>
        {busy ? 'Making…' : 'Generate'}
      </button>
      {error && <p className="hint bad-text">{error}</p>}
      {result && <img src={result} alt="Lab result" className="lab-result" />}
    </details>
  )
}
