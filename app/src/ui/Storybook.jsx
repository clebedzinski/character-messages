import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { ViewableImage, imagePrompt, messageText, stripHiddenTags } from '../main.js'
import { Confirm, PromptDialog } from './Floating.jsx'
import { ChapterList } from './StoryLines.jsx'
import { Journal, ComicShelf } from './ArtWindows.jsx'
import { photosIn, sortPhotos } from '../storyalbums.js'
import { storybookPhotos } from '../storybookshare.js'
import { AlbumExport } from './AlbumExport.jsx'

const readPref = (key, fallback) => {
  try {
    return localStorage.getItem(key) || fallback
  } catch {
    return fallback
  }
}
const writePref = (key, value) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* preference only */
  }
}
const clampZoom = (n) => Math.max(0.7, Math.min(1.8, Math.round(n * 20) / 20))

export function Storybook({ id, conv, names, messages }) {
  const app = useApp()
  const photos = storybookPhotos(app.images, conv ?? { id, characterIds: [] }, app.conversations)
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
  const [sort, setSort] = useState(() => readPref('storybook-sort', 'newest'))
  const [zoomGrid, setZoomGrid] = useState(() => Number(readPref('storybook-zoom-grid', '1')) || 1)
  const [zoomJournal, setZoomJournal] = useState(() => Number(readPref('storybook-zoom-journal', '1')) || 1)
  const [dragging, setDragging] = useState(null)
  const [copyMode, setCopyMode] = useState(false)
  const gesture = useRef(null)
  const storyRef = useRef(null)
  useEffect(() => {
    const el = storyRef.current
    if (!el) return
    const block = (e) => {
      const g = gesture.current
      if ((g?.armed || g?.drag) && e.cancelable) e.preventDefault()
    }
    el.addEventListener('touchmove', block, { passive: false })
    return () => el.removeEventListener('touchmove', block)
  }, [])
  const count = app.settings.imagesPerRequest || 1
  const albums = app.storyAlbums ?? []
  const shownIds = photosIn(photos.map((p) => p.id), albums, albumView)
  const shown = sortPhotos(
    shownIds.map((pid) => photos.find((p) => p.id === pid)).filter(Boolean).map((p) => ({ ...p, who: app.characters.find((c) => c.id === p.from)?.name || '' })),
    sort,
    albums,
  )
  const albumName = albumView === 'all' ? 'All photos' : albumView === 'unsorted' ? 'Unsorted' : albums.find((a) => a.id === albumView)?.name || 'Album'
  const selected = picked.length ? shown.filter((p) => picked.includes(p.id)) : shown
  const zoom = view === 'journal' ? zoomJournal : zoomGrid
  const setZoom = (next) => {
    const value = clampZoom(typeof next === 'function' ? next(zoom) : next)
    if (view === 'journal') {
      setZoomJournal(value)
      writePref('storybook-zoom-journal', String(value))
    } else {
      setZoomGrid(value)
      writePref('storybook-zoom-grid', String(value))
    }
  }
  function photoIdAt(target) {
    return target?.closest?.('[data-photo-id]')?.getAttribute('data-photo-id') || ''
  }
  function onStoryDown(e) {
    if (e.button != null && e.button !== 0) return
    const idAt = photoIdAt(e.target)
    const next = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), photo: idAt, type: e.pointerType, pointers: new Map([[e.pointerId, { x: e.clientX, y: e.clientY }]]) }
    if (idAt) {
      next.armTimer = window.setTimeout(() => {
        const cur = gesture.current
        if (!cur || cur.moved || !cur.photo) return
        cur.armed = true
      }, 160)
    }
    gesture.current = next
  }
  function onStoryMove(e) {
    const g = gesture.current
    if (!g) return
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (g.pointers.size >= 2) {
      const [a, b] = [...g.pointers.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      if (!g.pinch) g.pinch = { dist, zoom }
      else setZoom(g.pinch.zoom * (dist / g.pinch.dist))
      g.drag = false
      return
    }
    if (e.pointerId !== g.id || !g.photo || g.drag) return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (Math.hypot(dx, dy) > 12) g.moved = true
    const held = Date.now() - g.t
    const mouse = g.type === 'mouse'
    if (!mouse && held < 200) return
    if (!mouse && Math.abs(dy) > Math.abs(dx) * 1.3 && held < 320) return
    if (Math.hypot(dx, dy) < (mouse ? 8 : 16)) return
    if (!albums.length) {
      g.photo = ''
      return
    }
    g.drag = true
    g.ids = picked.includes(g.photo) && picked.length ? picked : [g.photo]
    setCopyMode(!!(e.altKey || e.ctrlKey || e.metaKey))
    setDragging(g.ids)
  }
  function onStoryUp(e) {
    const g = gesture.current
    if (g) g.pointers.delete(e.pointerId)
    const ids = g?.ids
    if (!ids?.length) {
      if (g && g.pointers.size === 0) gesture.current = null
      return
    }
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-album]')
    const albumId = hit?.getAttribute('data-album')
    const copy = copyMode || e.altKey || e.ctrlKey || e.metaKey
    if (albumId) {
      if (copy) app.copyStoryPhotos(ids, albumId)
      else app.moveStoryPhotos(ids, albumId)
      app.showToast(copy ? 'Copied into the album' : 'Moved into the album')
      setPicked([])
    }
    setDragging(null)
    gesture.current = null
  }
  return (
    <div ref={storyRef} className="story" data-testid="storybook" onPointerDownCapture={onStoryDown} onPointerMove={onStoryMove} onPointerUp={onStoryUp} onPointerCancel={() => { if (gesture.current?.drag) return; setDragging(null); gesture.current = null }}>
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
      <div className="story-tools" data-testid="story-tools">
        <label>
          Sort
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value)
              writePref('storybook-sort', e.target.value)
            }}
            data-testid="story-sort"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="character">By character</option>
            <option value="album">By album</option>
          </select>
        </label>
        <div className="zoom-ctl" data-testid="story-zoom">
          <button type="button" aria-label="Zoom out" onClick={() => setZoom((z) => z - 0.15)}>
            −
          </button>
          <input type="range" min={0.7} max={1.8} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom" />
          <button type="button" aria-label="Zoom in" onClick={() => setZoom((z) => z + 0.15)}>
            +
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
        <button
          type="button"
          className="text-action"
          data-testid="generate-another"
          onClick={() => {
            app.generateAnother(id).catch((err) => app.showToast(err instanceof Error ? err.message : String(err), 5000))
          }}
        >
          Generate another
        </button>
      </div>
      {view === 'journal' && <Journal convId={id} sort={sort} zoom={zoomJournal} />}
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
        <div className="story-grid zoomable" style={{ '--tile': `${Math.round(150 * zoomGrid)}px` }}>
          {shown.map((p) => (
            <figure key={p.id} className={picked.includes(p.id) ? 'picked' : ''} data-photo-id={p.id}>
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
      {dragging && (
        <div className="album-drop" data-testid="album-drop">
          <button type="button" className={copyMode ? '' : 'on'} onClick={() => setCopyMode(false)}>
            Move
          </button>
          <button type="button" className={copyMode ? 'on' : ''} onClick={() => setCopyMode(true)}>
            Copy
          </button>
          {albums.map((a) => (
            <button key={a.id} type="button" data-album={a.id} className="drop-chip">
              {a.name}
            </button>
          ))}
        </div>
      )}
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
