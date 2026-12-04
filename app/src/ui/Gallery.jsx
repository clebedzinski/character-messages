// Every picture characters have sent you, by person, with favourites, albums
// and a full-screen viewer you swipe through.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../store.js'
import { Avatar, IconBack } from '../main.js'
import { useBackHandler } from '../backstack.js'
import { saveBlob, canShareFile, shareFile } from '../backup.js'
import { Floating, PromptDialog, Confirm } from './Floating.jsx'
import { DifferentShot } from './MediaWindows.jsx'

const KIND_LABEL = { photo: 'Photo', story: 'Story', post: 'Post', scene: 'Scene', chapter: 'Chapter cover', comic: 'Comic', wallpaper: 'Wallpaper' }
const sentByThem = (i) => i.from && i.from !== 'user' && i.src && !i.viewOnce
const storybook = (i) => !i.from && i.src && i.kind !== 'wallpaper' && i.kind !== 'comic-panel'

function monthOf(t) {
  return new Date(t).toLocaleDateString([], { month: 'long', year: 'numeric' })
}

export function GalleryScreen({ personId }) {
  const app = useApp()
  const [view, setView] = useState(personId ? `person:${personId}` : 'all')
  const [open, setOpen] = useState(null)
  const [picking, setPicking] = useState(null) // ids picked for an album
  const [naming, setNaming] = useState(false)
  const [doomed, setDoomed] = useState(null)
  const { favs, albums } = app.gallery
  const people = useMemo(() => {
    const ids = [...new Set(app.images.filter(sentByThem).map((i) => i.from))]
    return ids.map((id) => app.characters.find((c) => c.id === id)).filter(Boolean)
  }, [app.images, app.characters])
  const list = useMemo(() => {
    const all = app.images.filter((i) => sentByThem(i) || storybook(i))
    let out
    if (view === 'all') out = all.filter(sentByThem)
    else if (view === 'favs') out = all.filter((i) => favs.includes(i.id))
    else if (view === 'storybook') out = all.filter(storybook)
    else if (view.startsWith('person:')) out = all.filter((i) => i.from === view.slice(7))
    else if (view.startsWith('album:')) {
      const a = albums.find((x) => x.id === view.slice(6))
      out = a ? all.filter((i) => a.ids.includes(i.id)) : []
    } else out = all
    return [...out].sort((a, b) => b.createdAt - a.createdAt)
  }, [app.images, view, favs, albums])
  const groups = useMemo(() => {
    const g = []
    for (const i of list) {
      const m = monthOf(i.createdAt)
      if (g.at(-1)?.month !== m) g.push({ month: m, items: [] })
      g.at(-1).items.push(i)
    }
    return g
  }, [list])
  const album = view.startsWith('album:') ? albums.find((a) => a.id === view.slice(6)) : null
  useBackHandler(!!picking, () => setPicking(null))

  return (
    <div className="screen gallery-screen" data-testid="gallery-screen">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">{picking ? `${picking.length} selected` : 'Photos'}</h1>
        {picking ? (
          <button type="button" className="text-action" disabled={!picking.length} onClick={() => setNaming(true)} data-testid="gallery-add-to">
            Add to album
          </button>
        ) : (
          list.length > 0 && (
            <button type="button" className="text-action" onClick={() => setPicking([])} data-testid="gallery-select">
              Select
            </button>
          )
        )}
      </header>
      <div className="gallery-filters">
        <div className="chip-scroll">
          {[
            ['all', 'All'],
            ['favs', '♥ Favourites'],
            ['storybook', '📖 Storybook'],
          ].map(([k, l]) => (
            <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} onClick={() => setView(k)} data-testid={`gallery-${k}`}>
              {l}
            </button>
          ))}
          {albums.map((a) => (
            <button key={a.id} type="button" className={`chip ${view === `album:${a.id}` ? 'on' : ''}`} onClick={() => setView(`album:${a.id}`)} data-testid="gallery-album">
              🗂 {a.name} · {a.ids.length}
            </button>
          ))}
        </div>
        {people.length > 0 && (
          <div className="gallery-people">
            {people.map((c) => (
              <button key={c.id} type="button" className={`gallery-person ${view === `person:${c.id}` ? 'on' : ''}`} onClick={() => setView(view === `person:${c.id}` ? 'all' : `person:${c.id}`)} data-testid="gallery-person">
                <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={44} />
                <small>{c.name.split(' ')[0]}</small>
              </button>
            ))}
          </div>
        )}
      </div>
      {album && (
        <div className="album-bar">
          <b>{album.name}</b>
          <button type="button" className="link" onClick={() => setNaming({ rename: album.id })}>
            Rename
          </button>
          <button type="button" className="link danger-text" onClick={() => setDoomed(album)}>
            Delete album
          </button>
        </div>
      )}
      <div className="gallery-body">
        {list.length === 0 && (
          <div className="empty">
            <p>{view === 'favs' ? 'Tap ♥ on a photo to keep it here.' : view.startsWith('album') ? 'This album is empty. Tap Select to add photos.' : 'No pictures yet. Photos and selfies characters send you show up here.'}</p>
          </div>
        )}
        {groups.map((g) => (
          <section key={g.month}>
            <h2 className="gallery-month">{g.month}</h2>
            <div className="gallery-grid">
              {g.items.map((i) => {
                const picked = picking?.includes(i.id)
                return (
                  <button
                    key={i.id}
                    type="button"
                    className={`gallery-cell ${picked ? 'picked' : ''}`}
                    onClick={() => (picking ? setPicking(picked ? picking.filter((x) => x !== i.id) : [...picking, i.id]) : setOpen(i.id))}
                    data-testid="gallery-cell"
                  >
                    <img src={i.src} alt="" loading="lazy" />
                    {favs.includes(i.id) && <span className="cell-fav">♥</span>}
                    {picking && <span className="cell-check">{picked ? '✓' : ''}</span>}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      {open && <GalleryViewer ids={list.map((i) => i.id)} startId={open} onClose={() => setOpen(null)} albumId={album?.id} />}
      {naming && !naming.rename && (
        <Floating title="Add to album" onClose={() => setNaming(false)} testId="album-window">
          <div className="album-pick">
            {albums.map((a) => (
              <button
                key={a.id}
                type="button"
                className="album-row"
                onClick={async () => {
                  await app.addToAlbum(a.id, picking)
                  setNaming(false)
                  setPicking(null)
                  app.showToast(`Added to ${a.name}`)
                }}
              >
                🗂 {a.name} <small>{a.ids.length}</small>
              </button>
            ))}
            <NewAlbum
              onMake={async (name) => {
                const a = await app.makeAlbum(name, picking)
                setNaming(false)
                setPicking(null)
                setView(`album:${a.id}`)
              }}
            />
          </div>
        </Floating>
      )}
      {naming?.rename && (
        <PromptDialog
          title="Rename album"
          label="Name"
          initial={album?.name ?? ''}
          onCancel={() => setNaming(false)}
          onSubmit={(n) => {
            app.renameAlbum(naming.rename, n)
            setNaming(false)
          }}
        />
      )}
      {doomed && (
        <Confirm
          title={`Delete "${doomed.name}"?`}
          text="The photos stay in your gallery."
          confirmLabel="Delete"
          danger
          onCancel={() => setDoomed(null)}
          onConfirm={() => {
            app.deleteAlbum(doomed.id)
            setDoomed(null)
            setView('all')
          }}
        />
      )}
    </div>
  )
}

function NewAlbum({ onMake }) {
  const [name, setName] = useState('')
  return (
    <form
      className="album-new"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) onMake(name)
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New album name" data-testid="album-name" />
      <button type="submit" className="btn primary" disabled={!name.trim()} data-testid="album-create">
        Create
      </button>
    </form>
  )
}

// Full screen: swipe left and right, ♥ to favourite, and more.
export function GalleryViewer({ ids, startId, onClose, albumId }) {
  const app = useApp()
  const [i, setI] = useState(Math.max(0, ids.indexOf(startId)))
  const [dx, setDx] = useState(0)
  const [chrome, setChrome] = useState(true)
  const [asking, setAsking] = useState(null)
  const drag = useRef(null)
  useBackHandler(true, onClose)
  const img = app.images.find((x) => x.id === ids[i])
  const fav = img && app.gallery.favs.includes(img.id)
  const who = img?.from ? app.characters.find((c) => c.id === img.from) : null
  const msg = img?.messageId ? app.messages.find((m) => m.id === img.messageId) : null
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1))
      if (e.key === 'ArrowRight') setI((x) => Math.min(ids.length - 1, x + 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ids.length])
  useEffect(() => {
    if (!img && ids.length) setI((x) => Math.min(x, ids.length - 1))
    if (!ids.length) onClose()
  }, [img, ids.length])
  if (!img) return null
  async function download() {
    const blob = img.blob ?? (await (await fetch(img.src)).blob())
    const name = `${(who?.name ?? 'picture').replace(/\W+/g, '-').toLowerCase()}-${img.id.slice(-6)}.${(blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`
    if (canShareFile(blob, name)) await shareFile(blob, name).catch(() => saveBlob(blob, name))
    else saveBlob(blob, name)
  }
  return createPortal(
    <div className="gallery-viewer" data-testid="gallery-viewer">
      <div
        className="gv-stage"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, moved: false }
          e.currentTarget.setPointerCapture?.(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const d = e.clientX - drag.current.x
          if (Math.abs(d) > 6) drag.current.moved = true
          setDx(d)
        }}
        onPointerUp={() => {
          const d = dx
          const moved = drag.current?.moved
          drag.current = null
          setDx(0)
          if (d < -60 && i < ids.length - 1) setI(i + 1)
          else if (d > 60 && i > 0) setI(i - 1)
          else if (!moved) setChrome((c) => !c)
        }}
        onPointerCancel={() => {
          drag.current = null
          setDx(0)
        }}
        data-testid="gv-stage"
      >
        <img src={img.src} alt={img.prompt ?? ''} draggable={false} style={{ transform: `translateX(${dx}px)`, transition: dx ? 'none' : 'transform 0.2s' }} />
      </div>
      {chrome && (
        <>
          <header className="gv-top">
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose} data-testid="gv-close">
              <IconBack />
            </button>
            <span className="gv-title">
              <b>{who?.name ?? 'Storybook'}</b>
              <small>
                {KIND_LABEL[img.kind] ?? 'Picture'} · {new Date(img.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {i + 1}/{ids.length}
              </small>
            </span>
          </header>
          <footer className="gv-bar">
            <button type="button" className={fav ? 'on' : ''} onClick={() => app.toggleFavourite(img.id)} aria-pressed={fav} data-testid="gv-fav">
              {fav ? '♥' : '♡'} <small>Favourite</small>
            </button>
            <button type="button" onClick={download} data-testid="gv-save">
              ⤓ <small>Save</small>
            </button>
            {msg && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  app.go({ name: 'chat', id: msg.conversationId, tab: 'chat' })
                  app.setFocus?.({ messageId: msg.id, at: Date.now() })
                }}
                data-testid="gv-open-chat"
              >
                💬 <small>In chat</small>
              </button>
            )}
            {msg && msg.sender === 'character' && img.kind === 'photo' && (
              <button type="button" onClick={() => setAsking(msg)} data-testid="gv-different">
                📸 <small>Different shot</small>
              </button>
            )}
            {albumId && (
              <button type="button" onClick={() => app.removeFromAlbum(albumId, [img.id])} data-testid="gv-unalbum">
                ✕ <small>From album</small>
              </button>
            )}
          </footer>
        </>
      )}
      {asking && (
        <DifferentShot
          message={asking}
          onClose={() => {
            setAsking(null)
          }}
        />
      )}
    </div>,
    document.body,
  )
}
