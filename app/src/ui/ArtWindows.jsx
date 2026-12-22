// Wallpapers, comics and the Storybook photo journal.
import { useMemo, useState } from 'react'
import { sortPhotos } from '../storyalbums.js'
import { useApp } from '../store.js'
import { ViewableImage, messageText, stripHiddenTags, clip } from '../main.js'
import { Floating, Confirm, PromptDialog } from './Floating.jsx'
import { WALLPAPER_DEFAULTS } from '../art.js'
import { saveBlob } from '../backup.js'

const errText = (err) => (err instanceof Error ? err.message : String(err))
const HIDDEN_KINDS = new Set(['wallpaper', 'comic-panel'])

// ---------- wallpapers ----------
export function WallpaperLayer({ conv }) {
  const app = useApp()
  const wp = conv?.wallpaper
  const img = wp?.imageId ? app.images.find((i) => i.id === wp.imageId) : null
  if (!img?.src) return null
  const blur = wp.blur ?? WALLPAPER_DEFAULTS.blur
  return (
    <div className={`chat-wallpaper ${blur ? 'blurred' : ''}`} data-testid="chat-wallpaper" aria-hidden="true" style={{ '--wp-blur': `${blur}px`, '--wp-dim': `${wp.dim ?? WALLPAPER_DEFAULTS.dim}%` }}>
      <img src={img.src} alt="" />
    </div>
  )
}

export function WallpaperWindow({ conversation, onClose }) {
  const app = useApp()
  const conv = app.conversations.find((c) => c.id === conversation.id) ?? conversation
  const wp = conv.wallpaper ?? null
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const mine = app.images.filter((i) => i.conversationId === conv.id && i.kind === 'wallpaper' && i.src).sort((a, b) => b.createdAt - a.createdAt)
  const photos = app.images
    .filter((i) => i.conversationId === conv.id && i.src && !HIDDEN_KINDS.has(i.kind) && i.kind !== 'comic')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 12)
  async function run(label, fn) {
    setBusy(label)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy('')
    }
  }
  const tile = (img, onPick, testId) => (
    <button key={img.id} type="button" className={`wp-tile ${wp?.imageId === img.id ? 'on' : ''}`} onClick={onPick} data-testid={testId} aria-label="Use this picture">
      <img src={img.src} alt="" />
    </button>
  )
  return (
    <Floating title="Wallpaper" onClose={onClose} testId="wallpaper-window">
      <p className="float-text">Just for this chat. Pick a picture, blur a photo from the chat, or let the AI shoot a photo of where the story is right now.</p>
      <div className="wp-actions">
        <button type="button" className={`wp-tile wp-none ${!wp?.imageId ? 'on' : ''}`} onClick={() => app.setWallpaper(conv.id, null)} data-testid="wp-none">
          None
        </button>
        <label className="wp-tile wp-upload" data-testid="wp-upload-tile">
          {busy === 'upload' ? '…' : '＋ Upload'}
          <input
            type="file"
            accept="image/*"
            hidden
            disabled={!!busy}
            data-testid="wp-upload"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) run('upload', () => app.uploadWallpaper(conv.id, f))
            }}
          />
        </label>
        <button type="button" className="wp-tile wp-paint" disabled={!!busy} onClick={() => run('paint', () => app.paintWallpaper(conv.id))} data-testid="wp-paint">
          {busy === 'paint' ? 'Shooting…' : '📷 Photo of the scene'}
        </button>
      </div>
      {error && <p className="hint danger-text">{error}</p>}
      {mine.length > 0 && (
        <>
          <h3 className="wp-sub">Your wallpapers</h3>
          <div className="wp-grid">{mine.map((img) => tile(img, () => app.setWallpaper(conv.id, { imageId: img.id }), 'wp-mine'))}</div>
        </>
      )}
      {photos.length > 0 && (
        <>
          <h3 className="wp-sub">Blur a photo from this chat</h3>
          <div className="wp-grid">{photos.map((img) => tile(img, () => app.setWallpaper(conv.id, { imageId: img.id, blur: 14 }), 'wp-photo'))}</div>
        </>
      )}
      {wp?.imageId && (
        <div className="wp-sliders">
          <label className="field">
            <span>Blur</span>
            <input type="range" min={0} max={24} step={1} value={wp.blur ?? 0} onChange={(e) => app.setWallpaper(conv.id, { blur: Number(e.target.value) })} data-testid="wp-blur" />
          </label>
          <label className="field">
            <span>Fade</span>
            <input type="range" min={0} max={80} step={5} value={wp.dim ?? WALLPAPER_DEFAULTS.dim} onChange={(e) => app.setWallpaper(conv.id, { dim: Number(e.target.value) })} data-testid="wp-dim" />
          </label>
        </div>
      )}
    </Floating>
  )
}

// ---------- comics ----------
const SIZES = [4, 6, 8, 12]
function jobLine(job) {
  if (!job) return ''
  if (job.step === 'planning') return 'Planning the panels…'
  if (job.step === 'drawing') return `Drawing panel ${Math.min(job.done + 1, job.total)} of ${job.total}…`
  return 'Lettering…'
}

export function ComicMaker({ convId, fromId, onClose }) {
  const app = useApp()
  const [size, setSize] = useState(8)
  const [error, setError] = useState('')
  const job = app.comicJobs[convId]
  const slice = app.comicSource(convId, { fromId, size })
  const quote = (m) => `“${clip(stripHiddenTags(messageText(m)).replace(/\s+/g, ' '), 60)}”`
  async function draw() {
    setError('')
    try {
      await app.makeComic(convId, { fromId, size })
      app.showToast('Your comic is in the Storybook.', 3000)
      onClose()
    } catch (err) {
      setError(errText(err))
    }
  }
  return (
    <Floating title="Make a comic" onClose={onClose} testId="comic-maker">
      <p className="float-text">Turns {fromId ? 'the messages from here on' : 'the latest messages'} into a photo comic: real-looking film stills with speech bubbles. It shows up in the Storybook.</p>
      <div className="chip-wrap">
        {SIZES.map((n) => (
          <button key={n} type="button" className={`chip ${size === n ? 'on' : ''}`} onClick={() => setSize(n)} disabled={!!job} data-testid={`comic-size-${n}`}>
            {n} messages
          </button>
        ))}
      </div>
      {slice.length > 0 && (
        <p className="hint" data-testid="comic-range">
          {slice.length === 1 ? quote(slice[0]) : `${quote(slice[0])} … ${quote(slice.at(-1))}`} ({slice.length} messages)
        </p>
      )}
      {error && <p className="hint danger-text">{error}</p>}
      <div className="float-actions">
        {job ? (
          <>
            <span className="comic-progress" data-testid="comic-progress">
              {jobLine(job)}
            </span>
            <button type="button" className="text-action" onClick={onClose}>
              Keep drawing in the background
            </button>
          </>
        ) : (
          <button type="button" className="primary" disabled={slice.length < 2} onClick={draw} data-testid="comic-draw">
            💬 Make photo comic
          </button>
        )}
      </div>
    </Floating>
  )
}

export function ComicStrip({ comic }) {
  const app = useApp()
  const [editing, setEditing] = useState(null)
  const [doomed, setDoomed] = useState(false)
  const srcOf = (id) => (id ? app.images.find((i) => i.id === id)?.src : null)
  const odd = comic.panels.length % 2 === 1
  async function save() {
    try {
      const blob = comic.blob ?? (comic.src ? await (await fetch(comic.src)).blob() : null)
      if (!blob) throw new Error('This comic has no picture yet.')
      saveBlob(blob, `${(comic.title || 'comic').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'comic'}.jpg`)
    } catch (err) {
      app.showToast(`Couldn't save: ${errText(err)}`)
    }
  }
  return (
    <article className="comic" data-testid="comic">
      <h3 className="comic-title">{comic.title}</h3>
      <div className="comic-grid">
        {comic.panels.map((p, k) => {
          const src = srcOf(p.imageId)
          return (
            <div key={k} className={`comic-panel ${odd && k === comic.panels.length - 1 ? 'wide' : ''}`} data-testid="comic-panel">
              {src ? <img src={src} alt={p.scene} /> : <div className="comic-missing">{p.scene}</div>}
              {p.line && (
                <button type="button" className={`comic-bubble ${k % 2 ? 'right' : ''}`} onClick={() => setEditing(k)} title="Change the words" data-testid="comic-bubble">
                  {p.speaker && <b>{p.speaker}</b>}
                  {p.line}
                </button>
              )}
              {p.caption && <span className="comic-caption">{p.caption}</span>}
            </div>
          )
        })}
      </div>
      <div className="comic-actions">
        <button type="button" className="text-action" onClick={save} data-testid="comic-save">
          ⬇ Save picture
        </button>
        <button type="button" className="text-action danger-text" onClick={() => setDoomed(true)} data-testid="comic-delete">
          Delete
        </button>
      </div>
      {editing != null && (
        <PromptDialog
          title="Speech bubble"
          label={comic.panels[editing].speaker || 'Words'}
          initial={comic.panels[editing].line}
          multiline
          onCancel={() => setEditing(null)}
          onSubmit={(v) => {
            const k = editing
            setEditing(null)
            app.setComicPanel(comic.id, k, { line: v.trim().slice(0, 140) })
          }}
        />
      )}
      {doomed && (
        <Confirm
          title="Delete comic?"
          confirmLabel="Delete"
          danger
          onCancel={() => setDoomed(false)}
          onConfirm={() => {
            setDoomed(false)
            app.deleteComic(comic.id)
          }}
        />
      )}
    </article>
  )
}

export function ComicShelf({ convId }) {
  const app = useApp()
  const [making, setMaking] = useState(false)
  const comics = app.images.filter((i) => i.conversationId === convId && i.kind === 'comic').sort((a, b) => b.createdAt - a.createdAt)
  const job = app.comicJobs[convId]
  return (
    <section className="comic-shelf" data-testid="comic-shelf">
      <div className="story-sub-row">
        <h2 className="story-sub">Comics</h2>
        <button type="button" className="text-action" onClick={() => setMaking(true)} data-testid="make-comic">
          💬 Make a comic
        </button>
      </div>
      {job && (
        <p className="comic-progress" data-testid="comic-progress">
          {jobLine(job)}
        </p>
      )}
      {!comics.length && !job && <p className="hint">Turn a stretch of the chat into a comic strip. Long-press a message and choose “Comic from here” to start from it.</p>}
      {comics.map((c) => (
        <ComicStrip key={c.id} comic={c} />
      ))}
      {making && <ComicMaker convId={convId} onClose={() => setMaking(false)} />}
    </section>
  )
}

// ---------- photo journal ----------
const cleanPrompt = (p = '') =>
  clip(
    p
      .replace(/^(an image|a photo) of\s+/i, '')
      .replace(/\s*Photorealistic: a real camera photograph[^]*$/i, '')
      .replace(/^(Photorealistic smartphone photo( of)?|Phone wallpaper(, a photorealistic photograph:|,)|Photo comic panel[^.]*\.|Comic book panel[^.]*\.|Book chapter (cover photo|illustration):)\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim(),
    160,
  )

export function journalEntries(app, convId) {
  const conv = app.conversations.find((c) => c.id === convId)
  const chapterOf = new Map((conv?.chapters ?? []).filter((ch) => ch.imageId).map((ch) => [ch.imageId, ch]))
  return app.images
    .filter((i) => {
      const conv = app.conversations.find((c) => c.id === convId)
      const members = new Set(conv?.characterIds ?? [])
      const related = app.conversations.filter((c) => (c.characterIds ?? []).some((id) => members.has(id))).map((c) => c.id)
      return i.src && !HIDDEN_KINDS.has(i.kind) && (i.conversationId === convId || related.includes(i.conversationId) || (i.from && members.has(i.from)) || (i.characterId && members.has(i.characterId)))
    })
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((i) => {
      const m = i.messageId ? app.messages.find((x) => x.id === i.messageId) : null
      return {
        id: i.id,
        src: i.src,
        kind: i.kind ?? 'story',
        createdAt: i.createdAt,
        caption: i.caption ?? '',
        prompt: cleanPrompt(i.prompt),
        line: m ? clip(stripHiddenTags(messageText(m)).replace(/\s+/g, ' ').trim(), 200) : '',
        who: i.from ? app.characters.find((c) => c.id === i.from)?.name ?? '' : '',
        chapter: chapterOf.get(i.id) ?? null,
        title: i.title ?? '',
      }
    })
}
const captionOf = (e) => e.caption || (e.kind === 'comic' ? e.title : '') || e.line || e.prompt
const dayKey = (t) => new Date(t).toDateString()

export function Journal({ convId, sort = 'newest', zoom = 1 }) {
  const app = useApp()
  const [writing, setWriting] = useState(false)
  const [editing, setEditing] = useState(null)
  const entries = useMemo(() => {
    const list = journalEntries(app, convId).map((e) => ({ ...e, who: e.who, from: e.who }))
    return sortPhotos(list, sort, app.storyAlbums)
  }, [app.images, app.messages, app.conversations, app.characters, app.storyAlbums, convId, sort])
  const days = useMemo(() => {
    const map = new Map()
    for (const e of entries) {
      const k = dayKey(e.createdAt)
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(e)
    }
    return [...map.entries()]
  }, [entries])
  // One line someone said that day, for a pull quote.
  const quoteFor = (key) => {
    const said = app.messages
      .filter((m) => m.conversationId === convId && m.sender === 'character' && dayKey(m.createdAt) === key)
      .map((m) => ({ m, t: stripHiddenTags(messageText(m)).replace(/\s+/g, ' ').trim() }))
      .filter((x) => x.t.length >= 24 && x.t.length <= 150)
    if (!said.length) return null
    const best = said.reduce((a, b) => (b.t.length > a.t.length ? b : a))
    return { text: best.t, who: app.characters.find((c) => c.id === best.m.characterId)?.name ?? '' }
  }
  const needsCaption = (e) => !e.caption && e.kind !== 'comic' && !e.chapter
  const missing = entries.filter(needsCaption).length
  async function writeCaptions() {
    setWriting(true)
    try {
      const n = await app.captionJournal(convId, entries.filter(needsCaption))
      app.showToast(n ? `Wrote ${n} caption${n === 1 ? '' : 's'}.` : 'Every picture already has a caption.')
    } catch (err) {
      app.showToast(`Couldn't write captions: ${errText(err)}`)
    } finally {
      setWriting(false)
    }
  }
  if (!entries.length)
    return (
      <div className="empty" data-testid="journal">
        <p>The journal fills up with photos characters send and Storybook pictures, with captions and dates.</p>
      </div>
    )
  const meta = (e) => (
    <small className="jr-meta">
      {new Date(e.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
      {e.who ? ` · from ${e.who.split(' ')[0]}` : e.kind === 'comic' ? ' · comic' : ''}
    </small>
  )
  const figure = (e, cls) =>
    e.chapter ? (
      <figure key={e.id} className="jr-chapter" data-testid="journal-entry" data-photo-id={e.id}>
        <ViewableImage src={e.src} name={e.chapter.title} alt={e.chapter.title} />
        <figcaption>
          <span>Chapter {e.chapter.n}</span>
          <strong>{e.chapter.title}</strong>
          {e.chapter.summary && <em>{e.chapter.summary}</em>}
        </figcaption>
      </figure>
    ) : (
      <figure key={e.id} className={cls} data-testid="journal-entry" data-photo-id={e.id}>
        <ViewableImage src={e.src} name={captionOf(e).slice(0, 48) || 'journal'} alt={captionOf(e)} />
        <figcaption>
          <button type="button" className="jr-caption" onClick={() => setEditing(e)} title="Edit caption" data-testid="journal-caption">
            {captionOf(e)}
          </button>
          {meta(e)}
        </figcaption>
      </figure>
    )
  return (
    <div className="journal" data-testid="journal" style={{ zoom }}>
      <div className="jr-tools">
        <span className="hint">
          {entries.length} picture{entries.length === 1 ? '' : 's'} · {days.length} day{days.length === 1 ? '' : 's'}
        </span>
        {missing > 0 && (
          <button type="button" className="text-action" disabled={writing} onClick={writeCaptions} data-testid="journal-write-captions">
            {writing ? 'Writing…' : `✍️ Write captions (${missing})`}
          </button>
        )}
      </div>
      {days.map(([key, list]) => {
        const d = new Date(list[0].createdAt)
        const q = quoteFor(key)
        const [lead, ...rest] = list
        return (
          <section key={key} className="jr-day" data-testid="journal-day">
            <header className="jr-date">
              <span>{d.toLocaleDateString([], { weekday: 'long' })}</span>
              <h3>{d.toLocaleDateString([], { day: 'numeric', month: 'long', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })}</h3>
            </header>
            {figure(lead, 'jr-feature')}
            {q && (
              <blockquote className="jr-quote" data-testid="journal-quote">
                “{q.text}”{q.who && <cite>{q.who}</cite>}
              </blockquote>
            )}
            {rest.length > 0 && <div className="jr-columns">{rest.map((e, i) => figure(e, i % 3 === 0 ? 'jr-tall' : 'jr-small'))}</div>}
          </section>
        )
      })}
      {editing && (
        <PromptDialog
          title="Caption"
          label="Caption"
          initial={captionOf(editing)}
          multiline
          onCancel={() => setEditing(null)}
          onSubmit={(v) => {
            const id = editing.id
            setEditing(null)
            app.setCaption(id, v)
          }}
        />
      )}
    </div>
  )
}
