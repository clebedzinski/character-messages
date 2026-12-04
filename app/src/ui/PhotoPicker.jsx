// Choose a profile picture: found online, uploaded, from a link, or (only
// when asked) generated.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { fileToDataUrl, imagePrompt } from '../main.js'
import { findPhotos, photoToDataUrl, imageLoads } from '../research.js'
import { makeImage } from '../images.js'
import { Floating } from './Floating.jsx'
import { noteGen } from '../gen.js'

export function PhotoPicker({ character, onPick, onClose, autoSearch = true }) {
  const app = useApp()
  const [results, setResults] = useState([])
  const [status, setStatus] = useState('')
  const [link, setLink] = useState('')
  const [query, setQuery] = useState(character.name ?? '')
  const fileRef = useRef(null)

  async function search(q = query) {
    setStatus('Searching…')
    try {
      const list = await findPhotos({ name: q, description: q === character.name ? character.description : q }, setStatus)
      setResults(list)
      setStatus(list.length ? '' : 'No photos found. Try other words, upload one, or paste a link.')
    } catch {
      setStatus('Search failed. Upload one or paste a link instead.')
    }
  }
  useEffect(() => {
    if (autoSearch && character.name) search(character.name)
  }, [])

  async function choose(url, source) {
    setStatus('Saving…')
    const src = url.startsWith('data:') ? url : await photoToDataUrl(url, fileToDataUrl)
    onPick({ avatarOverride: src, avatarSource: source })
    onClose()
  }

  return (
    <Floating title="Profile picture" onClose={onClose} testId="photo-picker">
      <form
        className="pp-search"
        onSubmit={(e) => {
          e.preventDefault()
          search()
        }}
      >
        <input value={query} placeholder="Search the internet" onChange={(e) => setQuery(e.target.value)} data-testid="pp-query" />
        <button type="submit">🔎</button>
      </form>
      {status && <p className="float-hint">{status}</p>}
      <div className="pp-grid" data-testid="pp-results">
        {results.map((r) => (
          <button key={r.url} type="button" onClick={() => choose(r.url, 'web')} title={r.label}>
            <img src={r.url} alt="" referrerPolicy="no-referrer" />
            <small>{r.label}</small>
          </button>
        ))}
      </div>
      <form
        className="pp-search"
        onSubmit={async (e) => {
          e.preventDefault()
          const url = link.trim()
          if (!/^https?:\/\//.test(url)) return setStatus('Paste a full link starting with http.')
          setStatus('Loading…')
          if (!(await imageLoads(url))) return setStatus('That link did not load as a picture.')
          choose(url, 'link')
        }}
      >
        <input value={link} placeholder="…or paste a link to a picture" onChange={(e) => setLink(e.target.value)} data-testid="pp-link" />
        <button type="submit">Use</button>
      </form>
      <div className="pp-actions">
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          📁 Upload a picture
        </button>
        <button
          type="button"
          className="btn"
          onClick={async () => {
            setStatus('Generating…')
            const r = await makeImage(app.settings, imagePrompt(`portrait photo of ${character.name || 'a person'}. ${character.description ?? ''}`), 0)
            if (r.demo) return setStatus('No image service answered.')
            const src = r.blob ? await fileToDataUrl(r.blob) : r.url
            const avatarGen = r.gen ? { ...r.gen, brief: 'A generated profile picture.', from: `Built by the app from the name and description: ${character.name || 'a person'}. ${character.description ?? ''}` } : undefined
            if (avatarGen) noteGen(src, { gen: avatarGen })
            onPick({ avatarOverride: src, avatarSource: 'generated', avatarGen })
            onClose()
          }}
        >
          ✨ Generate one
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (f) {
            onPick({ avatarOverride: await fileToDataUrl(f), avatarSource: 'upload' })
            onClose()
          }
        }}
      />
    </Floating>
  )
}
