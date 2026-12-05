// The studio on screen (Batch 9): their own stickers, memes, photo dumps,
// tiny looping clips and doodles in a text, the sticker pack on a contact
// card, and the packs in the sticker sheet.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { ViewableImage, isRealPerson } from '../main.js'
import { STICKER_MOODS, packSticker } from '../studio.js'

const srcOf = (app, id) => (id ? app.images.find((i) => i.id === id)?.src : null)
const stop = (e) => e.stopPropagation()

// ---------- stickers ----------
export function PackSticker({ value }) {
  const app = useApp()
  const p = packSticker(value)
  const c = app.characters.find((x) => x.id === p?.characterId)
  const item = c?.stickers?.items?.find((x) => x.mood === p?.mood)
  const src = srcOf(app, item?.imageId)
  const mood = STICKER_MOODS.find((m) => m.id === p?.mood)
  return src ? (
    <div className="sticker pack" data-testid="pack-sticker">
      <img src={src} alt={`${p.name}: ${p.mood}`} draggable={false} />
    </div>
  ) : (
    <div className="sticker" data-testid="sticker">
      <span>{mood?.emoji ?? '🏷️'}</span>
    </div>
  )
}
export function StickerSection({ c, first }) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  if (isRealPerson(c) || app.settings.stickerPacks === false) return null
  const items = c.stickers?.items ?? []
  return (
    <section className="cc-section" data-testid="cc-stickers">
      <h2>{first}&apos;s stickers</h2>
      {items.length ? (
        <div className="pack-grid">
          {items.map((x) => (
            <img key={x.mood} src={srcOf(app, x.imageId)} alt={x.mood} title={x.mood} data-testid="cc-sticker" />
          ))}
        </div>
      ) : (
        <p className="hint">A sticker pack of {first} with six faces, made once with your image service. {first} sends them in texts, and you can send them back from the sticker sheet.</p>
      )}
      <div className="row-actions">
        <button
          type="button"
          className="text-action"
          disabled={busy}
          data-testid="cc-stickers-make"
          onClick={() => {
            setBusy(true)
            app.makeStickerPack(c.id).finally(() => setBusy(false))
          }}
        >
          {busy ? `Drawing ${first}… ${items.length}/${STICKER_MOODS.length}` : items.length ? '↻ Make them again' : '🏷️ Make their sticker pack'}
        </button>
      </div>
    </section>
  )
}
// In the sticker sheet: the packs of the people in this chat first.
export function StickerPacks({ convId, onSend }) {
  const app = useApp()
  if (app.settings.stickerPacks === false) return null
  const conv = app.conversations.find((x) => x.id === convId)
  const ids = conv?.characterIds ?? []
  const packs = app.characters.filter((c) => c.stickers?.items?.length && !isRealPerson(c)).sort((a, b) => Number(ids.includes(b.id)) - Number(ids.includes(a.id)))
  if (!packs.length) return null
  return packs.map((c) => (
    <div key={c.id} data-testid="sheet-pack">
      <h4>{c.name.split(' ')[0]}</h4>
      <div className="sticker-grid">
        {c.stickers.items.map((x) => (
          <button key={x.mood} type="button" data-testid="pack-option" onClick={() => onSend({ sticker: `pack|${c.id}|${x.mood}|${c.name.split(' ')[0]}` })}>
            <img src={srcOf(app, x.imageId)} alt={x.mood} className="pack-thumb" />
          </button>
        ))}
      </div>
    </div>
  ))
}

// ---------- memes ----------
export function MemeCard({ meme, message, vi }) {
  const app = useApp()
  const src = srcOf(app, meme.imageId)
  if (meme.status === 'failed')
    return (
      <button type="button" className="photo-dev failed" onPointerDown={stop} onClick={(e) => (stop(e), app.makeMeme(message.id, vi))} title={meme.error} data-testid="meme-failed">
        😂 Meme didn&apos;t load · tap to retry
      </button>
    )
  return (
    <div className={`meme-card ${src ? '' : 'loading'}`} data-testid="meme-card">
      {src ? <ViewableImage src={src} name="meme" alt={meme.picture} className="meme-img" /> : <div className="meme-img shimmer" />}
      {meme.top && <b className="meme-top">{meme.top}</b>}
      {meme.bottom && <b className="meme-bottom">{meme.bottom}</b>}
    </div>
  )
}

// ---------- photo dumps ----------
export function DumpGrid({ dump, message, vi }) {
  const app = useApp()
  const items = dump.items ?? []
  const failed = items.some((x) => x.status === 'failed')
  return (
    <div className={`dump-grid n${Math.min(items.length, 6)}`} data-testid="photo-dump">
      {items.map((x, i) => {
        const src = srcOf(app, x.imageId)
        return src ? (
          <ViewableImage key={i} src={src} name={`dump-${i + 1}`} alt={x.brief} className="dump-shot" />
        ) : (
          <div key={i} className={`dump-shot ${x.status === 'failed' ? 'failed' : 'shimmer'}`} title={x.brief} data-testid="dump-pending">
            {x.status === 'failed' ? '📷' : ''}
          </div>
        )
      })}
      <span className="dump-count">📸 {items.length}</span>
      {failed && (
        <button type="button" className="dump-retry" onPointerDown={stop} onClick={(e) => (stop(e), app.developDump(message.id, vi))}>
          Retry
        </button>
      )}
    </div>
  )
}

// ---------- clips ----------
export function ClipView({ clip, message, vi }) {
  const app = useApp()
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const frames = (clip.frames ?? []).map((id) => srcOf(app, id)).filter(Boolean)
  const loop = frames.length > 1 ? [...frames, ...frames.slice(1, -1).reverse()] : frames
  useEffect(() => {
    if (paused || loop.length < 2 || app.settings.animations === false) return
    const t = window.setInterval(() => setI((n) => (n + 1) % loop.length), 260)
    return () => window.clearInterval(t)
  }, [paused, loop.length, app.settings.animations])
  if (clip.status === 'failed')
    return (
      <button type="button" className="photo-dev failed" onPointerDown={stop} onClick={(e) => (stop(e), app.developClip(message.id, vi))} title={clip.error} data-testid="clip-failed">
        🎞️ Clip didn&apos;t send · tap to retry
      </button>
    )
  if (!loop.length) return <div className="photo-dev" data-testid="clip-developing">🎞️ Recording a clip…</div>
  return (
    <button type="button" className="clip-view" onPointerDown={stop} onClick={(e) => (stop(e), setPaused((p) => !p))} data-testid="clip-view" aria-label={paused ? 'Play clip' : 'Pause clip'}>
      {loop.map((src, n) => (
        <img key={n} src={src} alt={n === 0 ? clip.action : ''} className={n === i % loop.length ? 'on' : ''} draggable={false} />
      ))}
      <span className="clip-badge">{paused ? '▶' : '●'} {clip.action}</span>
    </button>
  )
}

// ---------- doodles ----------
export function DoodleView({ doodle, message, vi }) {
  const app = useApp()
  if (doodle.status === 'failed')
    return (
      <button type="button" className="photo-dev failed" onPointerDown={stop} onClick={(e) => (stop(e), app.drawDoodle(message.id, vi))} title={doodle.error} data-testid="doodle-failed">
        ✏️ Doodle didn&apos;t send · tap to retry
      </button>
    )
  if (doodle.status !== 'ready' || !doodle.svg) return <div className="photo-dev" data-testid="doodle-drawing">✏️ Drawing…</div>
  // The SVG was rebuilt from a short list of plain shapes in studio.js.
  return <div className="doodle-view" data-testid="doodle-view" title={doodle.secret ? undefined : doodle.subject} dangerouslySetInnerHTML={{ __html: doodle.svg }} />
}

// Your own doodles: a little drawing pad (sticker sheet → Draw, and the
// Pictionary panel). Sends a PNG with a white background.
const INKS = ['#202124', '#d93025', '#1a73e8', '#188038', '#f29900', '#a142f4', '#ffffff']
const SIZES = [4, 9, 18]
export function DoodlePad({ onSend, sendLabel = 'Send doodle', prompt, busy = false }) {
  const canvas = useRef(null)
  const strokes = useRef([])
  const live = useRef(null)
  const [ink, setInk] = useState(INKS[0])
  const [size, setSize] = useState(SIZES[1])
  const [count, setCount] = useState(0)
  const W = 600
  function paint() {
    const cv = canvas.current
    if (!cv) return
    const g = cv.getContext('2d')
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, W, W)
    g.lineCap = 'round'
    g.lineJoin = 'round'
    for (const st of [...strokes.current, ...(live.current ? [live.current] : [])]) {
      g.strokeStyle = st.ink
      g.fillStyle = st.ink
      g.lineWidth = st.size
      if (st.pts.length === 1) {
        g.beginPath()
        g.arc(st.pts[0][0], st.pts[0][1], st.size / 2, 0, Math.PI * 2)
        g.fill()
        continue
      }
      g.beginPath()
      g.moveTo(st.pts[0][0], st.pts[0][1])
      for (let i = 1; i < st.pts.length - 1; i++) {
        const [x, y] = st.pts[i]
        const [nx, ny] = st.pts[i + 1]
        g.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2)
      }
      const last = st.pts.at(-1)
      g.lineTo(last[0], last[1])
      g.stroke()
    }
  }
  useEffect(paint, [])
  const at = (e) => {
    const r = canvas.current.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * W]
  }
  return (
    <div className="doodle-pad" data-testid="doodle-pad">
      {prompt && <p className="doodle-prompt">{prompt}</p>}
      <canvas
        ref={canvas}
        width={W}
        height={W}
        data-testid="doodle-canvas"
        onPointerDown={(e) => {
          e.preventDefault()
          e.currentTarget.setPointerCapture?.(e.pointerId)
          live.current = { ink, size: size * 1.6, pts: [at(e)] }
          paint()
        }}
        onPointerMove={(e) => {
          if (!live.current) return
          live.current.pts.push(at(e))
          paint()
        }}
        onPointerUp={() => {
          if (!live.current) return
          strokes.current.push(live.current)
          live.current = null
          setCount(strokes.current.length)
          paint()
        }}
        onPointerCancel={() => {
          live.current = null
          paint()
        }}
      />
      <div className="doodle-tools">
        {INKS.map((c) => (
          <button key={c} type="button" className={`ink ${ink === c ? 'on' : ''}`} style={{ '--ink': c }} aria-label={c === '#ffffff' ? 'Eraser' : `Colour ${c}`} onClick={() => setInk(c)} data-testid="doodle-ink">
            {c === '#ffffff' ? '⌫' : ''}
          </button>
        ))}
        <span className="doodle-sep" />
        {SIZES.map((n) => (
          <button key={n} type="button" className={`nib ${size === n ? 'on' : ''}`} aria-label={`Brush ${n}`} onClick={() => setSize(n)}>
            <i style={{ width: n, height: n }} />
          </button>
        ))}
      </div>
      <div className="row-actions">
        <button
          type="button"
          className="text-action"
          disabled={!count}
          onClick={() => {
            strokes.current.pop()
            setCount(strokes.current.length)
            paint()
          }}
          data-testid="doodle-undo"
        >
          ↶ Undo
        </button>
        <button
          type="button"
          className="text-action"
          disabled={!count}
          onClick={() => {
            strokes.current = []
            setCount(0)
            paint()
          }}
          data-testid="doodle-clear"
        >
          Clear
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!count || busy}
          onClick={() => {
            const url = canvas.current.toDataURL('image/png')
            strokes.current = []
            setCount(0)
            paint()
            onSend(url)
          }}
          data-testid="doodle-send"
        >
          {sendLabel}
        </button>
      </div>
    </div>
  )
}
