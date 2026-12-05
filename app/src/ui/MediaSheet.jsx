// The smiley button in the message bar: emoji, GIFs, stickers and gifts.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { EmojiPanel } from './EmojiPicker.jsx'
import { GIFTS, STICKERS, Sticker } from './Cards.jsx'
import { DoodlePad, StickerPacks } from './Studio.jsx'
import { hasGifSearch, searchGifs } from '../gifs.js'

const TABS = [
  ['emoji', 'Emoji'],
  ['gifs', 'GIFs'],
  ['stickers', 'Stickers'],
  ['gifts', 'Gifts'],
  ['draw', 'Draw'],
]

export function MediaSheet({ onEmoji, onSend, onClose, convId }) {
  const app = useApp()
  const [tab, setTab] = useState(() => sessionStorage.getItem('media-tab') || 'emoji')
  useEffect(() => {
    try {
      sessionStorage.setItem('media-tab', tab)
    } catch {
      /* optional */
    }
  }, [tab])
  return (
    <Floating title="" onClose={onClose} testId="media-sheet" className="emoji-picker media-sheet">
      <div className="media-tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} data-testid={`media-tab-${id}`}>
            {label}
          </button>
        ))}
        <button type="button" className="float-x" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </div>
      {tab === 'emoji' && <EmojiPanel recents={app.settings.recentReactions ?? []} onPick={onEmoji} autoFocus={false} />}
      {tab === 'gifs' && <GifTab onSend={onSend} onClose={onClose} />}
      {tab === 'stickers' && (
        <div className="ep-scroll sticker-scroll">
          <StickerPacks convId={convId} onSend={onSend} />
          {Object.entries(STICKERS).map(([name, list]) => (
            <div key={name}>
              <h4>{name}</h4>
              <div className={`sticker-grid ${name === 'Words' ? 'words' : ''}`}>
                {list.map((s) => (
                  <button key={s} type="button" data-testid="sticker-option" onClick={() => onSend({ sticker: s })}>
                    <Sticker value={s} />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {tab === 'gifts' && <GiftTab onSend={onSend} />}
      {tab === 'draw' && (
        <div className="ep-scroll">
          <DoodlePad onSend={(url) => onSend({ doodleImage: url })} />
        </div>
      )}
    </Floating>
  )
}

function GifTab({ onSend, onClose }) {
  const app = useApp()
  const ready = hasGifSearch(app.settings)
  const [query, setQuery] = useState('')
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!ready) return
    let live = true
    const t = window.setTimeout(
      () => {
        searchGifs(app.settings, query, 24)
          .then((r) => live && (setList(r), setError('')))
          .catch((e) => live && setError(e.message))
      },
      query ? 350 : 0,
    )
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [query, ready])
  if (!ready)
    return (
      <div className="gif-empty">
        <p>GIF search needs a free GIPHY or Tenor key.</p>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            onClose()
            sessionStorage.setItem('settings-jump', 'set-images')
            app.go({ name: 'settings' })
          }}
        >
          Add a key in Settings
        </button>
      </div>
    )
  return (
    <>
      <input className="ep-search" type="search" placeholder="Search GIFs" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="gif-search" />
      <div className="ep-scroll">
        {error && <p className="hint">{error}</p>}
        {!list && !error && <p className="hint">Loading…</p>}
        {list && !list.length && <p className="hint">No GIFs for “{query}”.</p>}
        <div className="gif-grid">
          {(list ?? []).map((g) => (
            <button key={g.url} type="button" data-testid="gif-option" onClick={() => onSend({ gif: { url: g.url, title: g.title, w: g.w, h: g.h } })}>
              <img src={g.preview} alt={g.title} loading="lazy" />
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

function GiftTab({ onSend }) {
  const [picked, setPicked] = useState(null)
  const [note, setNote] = useState('')
  return (
    <div className="ep-scroll gift-scroll">
      <div className="gift-grid">
        {GIFTS.map((g) => (
          <button key={g.id} type="button" className={picked?.id === g.id ? 'on' : ''} onClick={() => setPicked(g)} data-testid="gift-option">
            <span>{g.emoji}</span>
            <small>{g.name}</small>
          </button>
        ))}
      </div>
      {picked && (
        <div className="gift-send">
          <input className="float-input" placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} data-testid="gift-note" />
          <button
            type="button"
            className="btn primary"
            data-testid="gift-send"
            onClick={() => onSend({ gift: { id: picked.id, emoji: picked.emoji, name: picked.name, ...(note.trim() ? { note: note.trim() } : {}) } })}
          >
            Send {picked.emoji}
          </button>
        </div>
      )}
    </div>
  )
}
