// Things that ride along in a text: a song, a place, a GIF, a sticker, a gift.
import { useEffect, useMemo, useRef, useState } from 'react'
import { findEmoji } from './EmojiPicker.jsx'
import { PackSticker } from './Studio.jsx'

const stop = (e) => e.stopPropagation()

// ---------- songs ----------
const SONG_CACHE_KEY = 'song-cache-v1'
const songMemo = new Map()
function readSongCache() {
  try {
    return JSON.parse(localStorage.getItem(SONG_CACHE_KEY) ?? '{}')
  } catch {
    return {}
  }
}
function writeSongCache(term, value) {
  try {
    const all = readSongCache()
    all[term] = value
    const keys = Object.keys(all)
    for (const k of keys.slice(0, Math.max(0, keys.length - 200))) delete all[k]
    localStorage.setItem(SONG_CACHE_KEY, JSON.stringify(all))
  } catch {
    /* cache is optional */
  }
}

// Apple's public search answers JSONP, so artwork and a 30-second preview
// work straight from the phone without a proxy.
function lookupSong(term) {
  if (songMemo.has(term)) return songMemo.get(term)
  const cached = readSongCache()[term]
  if (cached !== undefined) {
    const p = Promise.resolve(cached)
    songMemo.set(term, p)
    return p
  }
  const p = new Promise((resolve) => {
    const cb = `itunes_${Math.random().toString(36).slice(2)}`
    const script = document.createElement('script')
    let timer = 0
    const done = (value, keep = true) => {
      window.clearTimeout(timer)
      delete window[cb]
      script.remove()
      if (keep) writeSongCache(term, value)
      resolve(value)
    }
    timer = window.setTimeout(() => done(null, false), 7000)
    window[cb] = (j) => {
      const r = j?.results?.[0]
      done(
        r
          ? {
              title: r.trackName,
              artist: r.artistName,
              art: (r.artworkUrl100 ?? '').replace('100x100', '300x300'),
              preview: r.previewUrl ?? '',
              url: r.trackViewUrl ?? '',
            }
          : null,
      )
    }
    script.onerror = () => done(null, false)
    script.src = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=1&callback=${cb}`
    document.head.append(script)
  })
  songMemo.set(term, p)
  return p
}

let nowPlaying = null

export function SongCard({ song, mine }) {
  const term = `${song.artist ?? ''} ${song.title ?? ''}`.trim()
  const [info, setInfo] = useState(null)
  const [playing, setPlaying] = useState(false)
  const audio = useRef(null)
  useEffect(() => {
    let live = true
    lookupSong(term).then((v) => live && setInfo(v))
    return () => {
      live = false
      audio.current?.pause()
    }
  }, [term])
  function toggle(e) {
    e.stopPropagation()
    if (!info?.preview) return
    if (!audio.current) {
      audio.current = new Audio(info.preview)
      audio.current.onended = () => setPlaying(false)
      audio.current.onpause = () => setPlaying(false)
      audio.current.onplay = () => setPlaying(true)
    }
    if (playing) audio.current.pause()
    else {
      if (nowPlaying && nowPlaying !== audio.current) nowPlaying.pause()
      nowPlaying = audio.current
      audio.current.play().catch(() => setPlaying(false))
    }
  }
  const q = encodeURIComponent(term)
  const hue = useMemo(() => [...term].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7), [term])
  return (
    <div className="song-card" data-testid="song-card" onPointerDown={stop}>
      <div className="song-art" style={{ '--hue': hue }}>
        {info?.art ? <img src={info.art} alt="" /> : <span>🎵</span>}
        {info?.preview && (
          <button type="button" className={`song-play ${playing ? 'on' : ''}`} aria-label={playing ? 'Pause preview' : 'Play preview'} onClick={toggle}>
            {playing ? '❚❚' : '▶'}
          </button>
        )}
      </div>
      <div className="song-info">
        <small>{mine ? '🎧 Sharing a song' : '🎧 Listening to'}</small>
        <b>{info?.title ?? song.title}</b>
        <span>{info?.artist ?? song.artist}</span>
        <div className="song-links">
          <a href={`https://open.spotify.com/search/${q}`} target="_blank" rel="noreferrer">
            Spotify
          </a>
          <a href={`https://music.youtube.com/search?q=${q}`} target="_blank" rel="noreferrer">
            YouTube Music
          </a>
          {info?.url && (
            <a href={info.url} target="_blank" rel="noreferrer">
              Apple
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

// ---------- places ----------
function seeded(text) {
  let x = [...text].reduce((h, ch) => (h * 33 + ch.charCodeAt(0)) >>> 0, 5381) || 1
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0
    return x / 4294967296
  }
}

// A small made-up street map: same place, same map, every time.
function MapArt({ name }) {
  const shapes = useMemo(() => {
    const r = seeded(name.toLowerCase())
    const out = { roads: [], parks: [], water: null, blocks: [] }
    if (r() < 0.45) {
      const side = r() < 0.5
      out.water = side
        ? `M0 ${96 + r() * 20} C 70 ${80 + r() * 30}, 160 ${120 + r() * 10}, 280 ${88 + r() * 30} L280 140 L0 140 Z`
        : `M${190 + r() * 40} 0 C ${170 + r() * 30} 50, ${230 + r() * 20} 90, ${200 + r() * 40} 140 L280 140 L280 0 Z`
    }
    for (let i = 0; i < 2; i++) out.parks.push({ x: r() * 220, y: r() * 90, w: 30 + r() * 40, h: 20 + r() * 26 })
    for (let i = 0; i < 9; i++) out.blocks.push({ x: r() * 260, y: r() * 130, w: 12 + r() * 20, h: 9 + r() * 14 })
    for (let i = 0; i < 3; i++) {
      const y = 18 + i * 42 + r() * 18
      out.roads.push({ d: `M-10 ${y} L290 ${y + (r() - 0.5) * 34}`, main: i === 1 })
    }
    for (let i = 0; i < 3; i++) {
      const x = 30 + i * 90 + r() * 40
      out.roads.push({ d: `M${x} -10 L${x + (r() - 0.5) * 50} 150`, main: false })
    }
    return out
  }, [name])
  return (
    <svg className="map-art" viewBox="0 0 280 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="280" height="140" className="map-land" />
      {shapes.blocks.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx="2" className="map-block" />
      ))}
      {shapes.parks.map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx="8" className="map-park" />
      ))}
      {shapes.water && <path d={shapes.water} className="map-water" />}
      {shapes.roads.map((rd, i) => (
        <path key={i} d={rd.d} className={rd.main ? 'map-road main' : 'map-road'} />
      ))}
      <circle cx="140" cy="70" r="16" className="map-pulse" />
      <path d="M140 76 c-9 -11 -13 -17 -13 -23 a13 13 0 0 1 26 0 c0 6 -4 12 -13 23 z" className="map-pin" />
      <circle cx="140" cy="53" r="4.5" fill="#fff" />
    </svg>
  )
}

export function LocationCard({ location }) {
  const href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.name)}`
  return (
    <a className="location-card" data-testid="location-card" href={href} target="_blank" rel="noreferrer" onPointerDown={stop} onClick={stop}>
      <MapArt name={location.name} />
      <span className="loc-copy">
        <b>📍 {location.name}</b>
        {location.detail && <small>{location.detail}</small>}
      </span>
    </a>
  )
}

// ---------- GIFs and stickers ----------
export function isEmojiSticker(s) {
  return /^\p{Extended_Pictographic}/u.test(s ?? '') && !/[a-z]/i.test(s ?? '')
}

export function Sticker({ value, caption }) {
  if (String(value ?? '').startsWith('pack|')) return <PackSticker value={value} />
  return isEmojiSticker(value) ? (
    <div className="sticker" data-testid="sticker">
      <span>{value}</span>
      {caption && <small>{caption}</small>}
    </div>
  ) : (
    <div className="sticker word" data-testid="sticker">
      <span>{value}</span>
    </div>
  )
}

export function GifView({ gif, onResolve }) {
  const asked = useRef(false)
  useEffect(() => {
    if (gif.status === 'loading' && onResolve && !asked.current) {
      asked.current = true
      onResolve()
    }
  }, [gif.status, onResolve])
  if (gif.status === 'loading')
    return (
      <div className="gif-loading" data-testid="gif-loading">
        GIF
      </div>
    )
  if (gif.url)
    return (
      <div className="gif-box" data-testid="gif">
        <img src={gif.url} alt={gif.title ?? gif.query ?? 'GIF'} style={{ aspectRatio: `${gif.w || 200} / ${gif.h || 200}` }} loading="lazy" draggable={false} />
        <span className="gif-tag">GIF</span>
      </div>
    )
  return <Sticker value={findEmoji(gif.query)} caption={gif.query} />
}

// ---------- gifts ----------
export const GIFTS = [
  { id: 'roses', emoji: '🌹', name: 'Roses' },
  { id: 'bouquet', emoji: '💐', name: 'Flowers' },
  { id: 'coffee', emoji: '☕', name: 'Coffee' },
  { id: 'chocolate', emoji: '🍫', name: 'Chocolates' },
  { id: 'cake', emoji: '🎂', name: 'Cake' },
  { id: 'pizza', emoji: '🍕', name: 'Pizza delivery' },
  { id: 'wine', emoji: '🍷', name: 'A bottle of wine' },
  { id: 'teddy', emoji: '🧸', name: 'Teddy bear' },
  { id: 'plant', emoji: '🪴', name: 'A little plant' },
  { id: 'book', emoji: '📚', name: 'A book' },
  { id: 'tickets', emoji: '🎟️', name: 'Concert tickets' },
  { id: 'game', emoji: '🎮', name: 'A video game' },
  { id: 'hoodie', emoji: '🧥', name: 'Your hoodie' },
  { id: 'candle', emoji: '🕯️', name: 'A candle' },
  { id: 'necklace', emoji: '📿', name: 'A necklace' },
  { id: 'ring', emoji: '💍', name: 'A ring' },
  { id: 'letter', emoji: '💌', name: 'A love letter' },
  { id: 'star', emoji: '⭐', name: 'A star named after them' },
]

export const STICKERS = {
  Words: ['OMG', 'LOL', 'miss you', 'love you', 'good night', 'good morning', 'on my way', 'yesss', 'ugh', 'hehe', 'no way', 'sorry', 'thank u', 'brb', 'call me?', 'wow'],
  Faces: ['🥰', '😂', '😭', '🥺', '😏', '😳', '🤯', '😴', '🤭', '🙄', '😤', '🫠', '🥹', '😈', '🤡', '💀'],
  Love: ['❤️', '💕', '💖', '💘', '💋', '🌹', '🫶', '❤️‍🔥', '💌', '💍'],
  Fun: ['🎉', '🔥', '✨', '👀', '🙌', '🤝', '👋', '☕', '🍕', '🐶', '🐱', '🦄', '🌈', '🌙', '⭐', '🏆'],
}

export function GiftCard({ gift, from }) {
  return (
    <div className="gift-card" data-testid="gift-card">
      <div className="gift-icon">{gift.emoji}</div>
      <div className="gift-copy">
        <small>{from} sent a gift</small>
        <b>{gift.name}</b>
        {gift.note && <p>“{gift.note}”</p>}
      </div>
    </div>
  )
}
