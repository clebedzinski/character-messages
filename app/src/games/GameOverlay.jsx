import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Avatar } from '../main.js'
import { GAMES, gameConfig, createGame, Beat } from './engine.js'
import { useBackHandler } from '../backstack.js'

function Dots({ n, color }) {
  return (
    <span className="g-dots">
      {Array.from({ length: 10 }, (_, i) => (
        <i key={i} style={{ background: i < n ? color : 'rgba(255,255,255,0.15)' }} />
      ))}
    </span>
  )
}

// Full-screen game: intro → countdown → play → result.
export function GameOverlay({ game, character, settings, onFinish, onSkip }) {
  const cfg = gameConfig({ ...game, scale: settings.gameDifficulty ?? 0 })
  const info = GAMES[cfg.type]
  const [phase, setPhase] = useState('intro')
  const [count, setCount] = useState(3)
  const [hud, setHud] = useState({ acc: 0, combo: 0, progress: 0 })
  const [result, setResult] = useState(null)
  const canvasRef = useRef(null)
  const run = useRef(null)
  useBackHandler(true, () => {
    run.current?.stop()
    onSkip()
  })

  useEffect(() => {
    if (phase !== 'count') return
    if (count <= 0) {
      setPhase('play')
      return
    }
    const t = window.setTimeout(() => setCount((c) => c - 1), 650)
    return () => window.clearTimeout(t)
  }, [phase, count])

  useEffect(() => {
    if (phase !== 'play') return
    const canvas = canvasRef.current
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    canvas.width = w * dpr
    canvas.height = h * dpr
    const ctx = canvas.getContext('2d')
    ctx.scale(dpr, dpr)
    const engine = createGame(cfg, w, h)
    const beat = new Beat(settings.gameSound !== false)
    beat.start()
    const vibrate = settings.gameVibrate !== false && navigator.vibrate
    engine.onJudge = (kind) => {
      beat.blip(kind !== 'miss')
      if (vibrate) navigator.vibrate(kind === 'miss' ? [0] : kind === 'perfect' ? 22 : 12)
    }
    const start = performance.now()
    let raf = 0
    let nextBeat = 0
    let beatN = 0
    let lastHud = 0
    const frame = () => {
      const now = performance.now() - start
      if (now >= nextBeat) {
        beat.kick(beatN % 4 === 0)
        beatN += 1
        nextBeat += 60000 / cfg.bpm
      }
      engine.update(now)
      ctx.clearRect(0, 0, w, h)
      engine.draw(ctx, now)
      if (now - lastHud > 90) {
        lastHud = now
        setHud({ acc: engine.accuracy(), combo: engine.stats.combo, progress: Math.min(1, now / cfg.duration) })
      }
      if (now >= cfg.duration) {
        beat.stop()
        const r = engine.result()
        setResult(r)
        setPhase('done')
        if (vibrate) navigator.vibrate([30, 40, 60])
        return
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    const at = (e) => {
      const r = canvas.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top, performance.now() - start]
    }
    const down = (e) => {
      e.preventDefault()
      canvas.setPointerCapture?.(e.pointerId)
      engine.onDown(...at(e))
    }
    const move = (e) => engine.onMove(...at(e))
    const up = (e) => engine.onUp(...at(e))
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    run.current = { stop: () => (cancelAnimationFrame(raf), beat.stop()) }
    return () => {
      cancelAnimationFrame(raf)
      beat.stop()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
    }
  }, [phase])

  return createPortal(
    <div className={`game-layer g-${cfg.type}`} data-testid="game">
      {phase === 'intro' && (
        <div className="g-card">
          {character && (
            <Avatar id={character.id} name={character.name} description={character.description} category={character.category} gender={character.gender} override={character.avatarOverride} size={64} />
          )}
          <p className="g-goal">
            <b>{character?.name ?? 'They'}:</b> “{game.goal || 'Show me what you can do.'}”
          </p>
          <h2>
            {info.icon} {info.name}
          </h2>
          <p className="g-how">{info.how}</p>
          <div className="g-meta">
            <span>
              Difficulty <Dots n={cfg.difficulty} color="#ff3d9a" />
            </span>
            <span>
              Speed <Dots n={cfg.speed} color="#7ff6ff" />
            </span>
            <small>
              {cfg.bpm} BPM · {Math.round(cfg.duration / 1000)} s
            </small>
          </div>
          <div className="g-actions">
            <button type="button" className="g-skip" onClick={onSkip} data-testid="game-skip">
              Not now
            </button>
            <button type="button" className="g-go" onClick={() => setPhase('count')} data-testid="game-start">
              Start
            </button>
          </div>
        </div>
      )}
      {phase === 'count' && <div className="g-count">{count || 'Go!'}</div>}
      {phase === 'play' && (
        <>
          <div className="g-hud">
            <span>{hud.acc}%</span>
            <span className="g-combo">{hud.combo > 1 ? `${hud.combo}× combo` : ''}</span>
            <button
              type="button"
              className="g-quit"
              onClick={() => {
                run.current?.stop()
                onSkip()
              }}
            >
              ✕
            </button>
          </div>
          <div className="g-progress">
            <i style={{ width: `${hud.progress * 100}%` }} />
          </div>
          <p className="g-hint">{info.how}</p>
          <canvas ref={canvasRef} className="g-canvas" data-testid="game-canvas" />
        </>
      )}
      {phase === 'done' && result && (
        <div className="g-card" data-testid="game-result">
          <h2 className="g-rating">{result.rating}</h2>
          <p className="g-big">{result.accuracy}%</p>
          <p className="g-how">
            Best combo {result.combo} · {result.perfect} perfect · {result.good} good · {result.miss} missed
          </p>
          <div className="g-actions">
            <button type="button" className="g-go" onClick={() => onFinish(result)} data-testid="game-send">
              Show {character?.name?.split(' ')[0] ?? 'them'}
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  )
}
