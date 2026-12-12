import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { ViewableImage, imagePrompt, messageText, stripHiddenTags } from '../main.js'
import { Confirm, PromptDialog } from './Floating.jsx'
import { ChapterList } from './StoryLines.jsx'
import { Journal, ComicShelf } from './ArtWindows.jsx'
import { photosIn } from '../storyalbums.js'
import { AlbumExport } from './AlbumExport.jsx'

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
  const [albumView, setAlbumView] = useState('all')
  const [picked, setPicked] = useState([])
  const [naming, setNaming] = useState(false)
  const [exporting, setExporting] = useState(false)
  const count = app.settings.imagesPerRequest || 1
  const albums = app.storyAlbums ?? []
  const shownIds = photosIn(photos.map((p) => p.id), albums, albumView)
  const shown = shownIds.map((id) => photos.find((p) => p.id === id)).filter(Boolean)
  const albumName = albumView === 'all' ? 'All photos' : albumView === 'unsorted' ? 'Unsorted' : albums.find((a) => a.id === albumView)?.name || 'Album'
  const selected = picked.length ? shown.filter((p) => picked.includes(p.id)) : shown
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
      {view === 'grid' && (
        <div className="album-row-scroll" data-testid="story-albums">
          {[
            ['all', 'All photos'],
            ['unsorted', 'Unsorted'],
          ].map(([id, label]) => (
            <button key={id} type="button" className={`chip ${albumView === id ? 'on' : ''}`} onClick={() => { setAlbumView(id); setPicked([]) }}>
              {label}
            </button>
          ))}
          {albums.map((a) => (
            <button key={a.id} type="button" className={`chip ${albumView === a.id ? 'on' : ''}`} onClick={() => { setAlbumView(a.id); setPicked([]) }} data-testid="story-album">
              {a.name}
            </button>
          ))}
          <button type="button" className="chip" onClick={() => setNaming('new')} data-testid="story-album-new">
            + Album
          </button>
        </div>
      )}
      {view === 'grid' && albumView !== 'all' && albumView !== 'unsorted' && (
        <div className="album-bar">
          <button type="button" className="link" onClick={() => setNaming(albumView)}>
            Rename
          </button>
          <button type="button" className="link danger-text" onClick={() => app.deleteStoryAlbum(albumView).then(() => setAlbumView('all'))}>
            Delete album
          </button>
        </div>
      )}
      {view === 'grid' && (
        <div className="story-actions">
          <button type="button" className="text-action" onClick={() => setPicked(picked.length === shown.length ? [] : shown.map((p) => p.id))} data-testid="story-select">
            {picked.length ? `${picked.length} selected` : 'Select'}
          </button>
          {picked.length > 0 && albums.length > 0 && (
            <label className="field inline">
              Move to
              <select
                value=""
                onChange={(e) => {
                  if (!e.target.value) return
                  app.moveStoryPhotos(picked, e.target.value)
                  setPicked([])
                }}
                data-testid="story-move"
              >
                <option value="">Choose album</option>
                {albums.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {picked.length > 0 && albums.length > 0 && (
            <label className="field inline">
              Copy to
              <select
                value=""
                onChange={(e) => {
                  if (!e.target.value) return
                  app.copyStoryPhotos(picked, e.target.value)
                  setPicked([])
                }}
                data-testid="story-copy"
              >
                <option value="">Choose album</option>
                {albums.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="text-action" disabled={!selected.length} onClick={() => setExporting(true)} data-testid="story-export-open">
            Export
          </button>
        </div>
      )}
      {view === 'grid' && shown.length === 0 && (
        <div className="empty">
          <p>{photos.length === 0 ? 'No photos yet. Snap one here, or long-press any message and choose Imagine.' : 'Nothing in this album yet.'}</p>
        </div>
      )}
      {view === 'grid' && shown.length > 0 && (
        <div className="story-grid">
          {shown.map((p) => (
            <figure key={p.id} className={picked.includes(p.id) ? 'picked' : ''}>
              {picked.length > 0 && (
                <label className="pick-box">
                  <input type="checkbox" checked={picked.includes(p.id)} onChange={() => setPicked(picked.includes(p.id) ? picked.filter((id) => id !== p.id) : [...picked, p.id])} />
                </label>
              )}
              <ViewableImage src={p.src} name={p.prompt.slice(0, 48) || 'story'} alt={p.prompt} />
              <figcaption data-text-menu>{p.demo ? 'Placeholder (no service answered)' : p.provider}</figcaption>
              <button type="button" onClick={() => setDoomed(p.id)}>
                Delete
              </button>
            </figure>
          ))}
        </div>
      )}
      <ComicShelf convId={id} />
      {exporting && <AlbumExport photos={selected} album={albumName} onClose={() => setExporting(false)} />}
      {naming && (
        <PromptDialog
          title={naming === 'new' ? 'New album' : 'Rename album'}
          label="Name"
          initial={naming === 'new' ? '' : albumName}
          confirmLabel="Save"
          onCancel={() => setNaming(false)}
          onSubmit={(name) => {
            if (naming === 'new') app.createStoryAlbum(name).then((a) => a && setAlbumView(a.id))
            else app.renameStoryAlbum(naming, name)
            setNaming(false)
          }}
        />
      )}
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
