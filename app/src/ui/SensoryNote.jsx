// A Sensory Controls description under a message. Swipe left for the next
// (preloaded) version, right for the previous one. Long-press for Detail,
// Intensity, Copy and Imagine. Characters never see these.
import { useEffect, useRef, useState } from 'react'
import { buzz } from '../haptics.js'
import { useApp, SENSES, normalizeNote, signed } from '../store.js'
import { PointMenu } from './Floating.jsx'
import { playSoundOf, stopSound } from '../ambience.js'
import { claimPress, armReleaseGuard } from '../pressgate.js'

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

export function SensoryNote({ message, note: raw, index }) {
  const app = useApp()
  const note = normalizeNote(raw, index)
  const info = SENSES[note.sense] ?? { icon: '✨', label: note.sense }
  const version = note.versions[note.versionIndex] ?? note.versions[0]
  const [menu, setMenu] = useState(null)
  const [drag, setDrag] = useState(0)
  const [open, setOpen] = useState(null)
  const [sound, setSound] = useState(null) // 'loading' | 'playing'
  const soundRun = useRef(0)
  useEffect(() => () => soundRun.current && stopSound(), [])
  async function hear() {
    if (sound) {
      soundRun.current = 0
      stopSound()
      return setSound(null)
    }
    const run = (soundRun.current = Date.now())
    setSound('loading')
    try {
      const p = playSoundOf(version?.text ?? '', app.settings)
      window.setTimeout(() => soundRun.current === run && setSound('playing'), 300)
      await p
    } catch (e) {
      if (soundRun.current === run) app.showToast(`Couldn't make that sound: ${e.message ?? e}`)
    } finally {
      if (soundRun.current === run) {
        soundRun.current = 0
        setSound(null)
      }
    }
  }
  const g = useRef({ id: null, x: 0, y: 0, dx: 0, dy: 0, timer: 0, long: false, swiping: false, type: '' })
  useEffect(() => () => window.clearTimeout(g.current.timer), [])

  const levelsChanged = version && (version.detail !== note.detail || version.intensity !== note.intensity)

  function openMenu(x, y) {
    if (app.settings.vibrate !== false) buzz('menu')
    setOpen(null)
    setMenu({ x, y })
  }
  const close = () => setMenu(null)
  const act = (fn) => (e) => {
    e.stopPropagation()
    close()
    fn()
  }

  return (
    <div className={`sensory ${levelsChanged ? 'pending-levels' : ''}`} data-testid="sensory-note">
      <div className="sensory-head">
        <span>
          {info.icon} {info.label}
          {(note.detail !== 0 || note.intensity !== 0) && (
            <em className="levels">
              {note.detail !== 0 && ` · detail ${signed(note.detail)}`}
              {note.intensity !== 0 && ` · intensity ${signed(note.intensity)}`}
            </em>
          )}
        </span>
        <span className="sensory-tools">
          {note.sense === 'hear' && version?.text && (
            <button type="button" className={`sense-play ${sound ?? ''}`} aria-label={sound ? 'Stop sound' : 'Hear it for real'} title="Hear it for real" onClick={hear} data-testid="sense-play">
              {sound === 'loading' ? '…' : sound ? '■' : '▶'}
            </button>
          )}
          {note.versions.length > 1 && (
            <span className="sensory-count" data-testid="sensory-version">
              {note.versionIndex + 1}/{note.versions.length}
            </span>
          )}
          <button type="button" aria-label="Remove" onClick={() => app.removeSensory(message.id, note.id)}>
            ✕
          </button>
        </span>
      </div>
      <p
        className="sensory-body"
        style={{ transform: `translateX(${drag}px)`, transition: drag ? 'none' : 'transform 0.15s ease' }}
        onPointerDown={(e) => {
          if (e.button !== 0 || menu) return
          const s = g.current
          Object.assign(s, { id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, dx: 0, dy: 0, long: false, swiping: false })
          window.clearTimeout(s.timer)
          s.timer = window.setTimeout(() => {
            if (!claimPress(`sense:${note.id}`)) return
            s.long = true
            armReleaseGuard(550)
            openMenu(s.x, s.y)
          }, Math.max(150, app.settings.longPressMs ?? 450))
        }}
        onPointerMove={(e) => {
          const s = g.current
          if (s.id !== e.pointerId) return
          s.dx = e.clientX - s.x
          s.dy = e.clientY - s.y
          if (Math.hypot(s.dx, s.dy) > 10) window.clearTimeout(s.timer)
          if (s.long) return
          if (s.swiping || (Math.abs(s.dx) > 14 && Math.abs(s.dx) > Math.abs(s.dy) * 1.3)) {
            s.swiping = true
            setDrag(s.dx)
          }
        }}
        onPointerUp={(e) => {
          const s = g.current
          if (s.id !== e.pointerId) return
          window.clearTimeout(s.timer)
          s.id = null
          if (s.swiping && Math.abs(s.dx) > 64) app.swipeSense(message.id, note.id, s.dx < 0 ? 1 : -1)
          setDrag(0)
          s.swiping = false
        }}
        onPointerCancel={() => {
          window.clearTimeout(g.current.timer)
          g.current.id = null
          setDrag(0)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          if (g.current.type === 'touch' || g.current.type === 'pen') return
          if (!menu) openMenu(e.clientX, e.clientY)
        }}
      >
        {version?.text}
      </p>
      {drag < -36 && <div className="swipe-hint">{note.versionIndex < note.versions.length - 1 ? 'Newer' : note.preload ? 'Release for next' : 'Release to rewrite'}</div>}

      {menu && (
        <PointMenu x={menu.x} y={menu.y + 14} width={250} onClose={close} className="sense-menu">
          <div data-testid="sensory-menu">
            <button type="button" className={open === 'detail' ? 'open' : ''} onClick={(e) => (e.stopPropagation(), setOpen(open === 'detail' ? null : 'detail'))}>
              <span>🔎</span> Detail <b className="chev">{signed(note.detail)} {open === 'detail' ? '▾' : '▸'}</b>
            </button>
            {open === 'detail' && (
              <div className="stepper">
                <button type="button" data-testid="detail-less" onClick={() => app.adjustSense(message.id, note.id, 'detail', -1)}>
                  − Less
                </button>
                <b>{signed(note.detail)}</b>
                <button type="button" data-testid="detail-more" onClick={() => app.adjustSense(message.id, note.id, 'detail', 1)}>
                  + More
                </button>
              </div>
            )}
            <button type="button" className={open === 'intensity' ? 'open' : ''} onClick={(e) => (e.stopPropagation(), setOpen(open === 'intensity' ? null : 'intensity'))}>
              <span>🔥</span> Intensity <b className="chev">{signed(note.intensity)} {open === 'intensity' ? '▾' : '▸'}</b>
            </button>
            {open === 'intensity' && (
              <div className="stepper">
                <button type="button" data-testid="intensity-less" onClick={() => app.adjustSense(message.id, note.id, 'intensity', -1)}>
                  − Less
                </button>
                <b>{signed(note.intensity)}</b>
                <button type="button" data-testid="intensity-more" onClick={() => app.adjustSense(message.id, note.id, 'intensity', 1)}>
                  + More
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={act(async () => app.showToast((await copy(app.sensoryCopyText(message.id, note.id))) ? 'Copied' : 'Could not copy'))}
            >
              <span>📋</span> Copy
            </button>
            <button type="button" onClick={act(() => app.imagineSense(message.id, note.id))}>
              <span>🎨</span> Imagine
            </button>
            <button type="button" onClick={act(() => app.smartImagineText(version?.text || '', message.id))} data-testid="sense-smart-imagine">
              <span>✨</span> Smart Imagine
            </button>
          </div>
        </PointMenu>
      )}
    </div>
  )
}
