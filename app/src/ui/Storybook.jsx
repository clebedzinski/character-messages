import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { ViewableImage, imagePrompt, messageText, stripHiddenTags } from '../main.js'
import { Confirm } from './Floating.jsx'
import { ChapterList } from './StoryLines.jsx'
import { Journal, ComicShelf } from './ArtWindows.jsx'

export function Storybook({ id, conv, names, messages }) {
  const app = useApp()
  const photos = app.images.filter((i) => i.conversationId === id && !['wallpaper', 'comic-panel', 'comic'].includes(i.kind)).sort((a, b) => b.createdAt - a.createdAt)
  const [view, setView] = useState(() => {
    try {
      return localStorage.getItem('storybook-view') || 'grid'
    } catch {
      return 'grid'
    }
  })
  const pickView = (v) => {
    setView(v)
    try {
      localStorage.setItem('storybook-view', v)
    } catch {
      /* only a preference */
    }
  }
  const suggested = useMemo(() => {
    const scene = messages
      .slice(-4)
      .map((m) => stripHiddenTags(messageText(m)))
      .join(' ')
    return imagePrompt(`${names.join(', ')}. Scene: ${scene}`).slice(0, 500)
  }, [names, messages])
  const [prompt, setPrompt] = useState(suggested)
  const [working, setWorking] = useState(false)
  const [doomed, setDoomed] = useState(null)
  const count = app.settings.imagesPerRequest || 1
  return (
    <div className="story" data-testid="storybook">
      {conv && app.settings.chapters !== false && <ChapterList conv={conv} />}
      <div className="story-sub-row">
        <h2 className="story-sub">Photos</h2>
        <div className="segmented small" role="tablist" aria-label="Photo layout">
          <button type="button" className={view === 'grid' ? 'on' : ''} onClick={() => pickView('grid')} data-testid="story-view-grid">
            Grid
          </button>
          <button type="button" className={view === 'journal' ? 'on' : ''} onClick={() => pickView('journal')} data-testid="story-view-journal">
            Journal
          </button>
        </div>
      </div>
      <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Scene prompt" />
      <div className="story-actions">
        <button
          className="primary"
          data-testid="snap-photo"
          disabled={working || !prompt.trim()}
          onClick={() => {
            setWorking(true)
            app.snapPhotos(id, prompt).finally(() => setWorking(false))
          }}
        >
          {working ? 'Snapping…' : `Snap Photo (${count})`}
        </button>
        <button type="button" className="text-action" onClick={() => setPrompt(suggested)}>
          Use latest scene
        </button>
      </div>
      {view === 'journal' && <Journal convId={id} />}
      {view === 'grid' && photos.length === 0 && (
        <div className="empty">
          <p>No photos yet. Snap one here, or long-press any message and choose Imagine.</p>
        </div>
      )}
      {view === 'grid' && (
        <div className="story-grid">
          {photos.map((p) => (
            <figure key={p.id}>
              <ViewableImage src={p.src} name={p.prompt.slice(0, 48) || 'story'} alt={p.prompt} />
              <figcaption>{p.demo ? 'Placeholder (no service answered)' : p.provider}</figcaption>
              <button type="button" onClick={() => setDoomed(p.id)}>
                Delete
              </button>
            </figure>
          ))}
        </div>
      )}
      <ComicShelf convId={id} />
      {doomed && (
        <Confirm
          title="Delete photo?"
          confirmLabel="Delete"
          danger
          onCancel={() => setDoomed(null)}
          onConfirm={() => {
            app.deleteImage(doomed)
            setDoomed(null)
          }}
        />
      )}
    </div>
  )
}
