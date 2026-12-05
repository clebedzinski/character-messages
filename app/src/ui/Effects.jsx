// The full-screen layer that plays screen effects. Anything can start one
// with playEffect(name) from effects.js.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store.js'

const COLORS = ['#f44336', '#ff9800', '#ffeb3b', '#4caf50', '#2196f3', '#9c27b0', '#e91e63', '#00bcd4']
const r = (a, b) => a + Math.random() * (b - a)
const pick = (list) => list[Math.floor(Math.random() * list.length)]

function parts(name) {
  const out = []
  if (name === 'confetti')
    for (let i = 0; i < 90; i++)
      out.push({ style: { '--x': `${r(0, 100)}vw`, '--d': `${r(0, 0.9)}s`, '--t': `${r(2.2, 3.4)}s`, '--dx': `${r(-18, 18)}vw`, '--r': `${r(-720, 720)}deg`, '--c': pick(COLORS), width: `${r(6, 10)}px`, height: `${r(10, 16)}px` } })
  if (name === 'hearts')
    for (let i = 0; i < 34; i++)
      out.push({ ch: pick(['❤️', '💕', '💖', '💗', '❤️']), style: { '--x': `${r(0, 96)}vw`, '--d': `${r(0, 1.2)}s`, '--t': `${r(2.4, 3.6)}s`, '--dx': `${r(-12, 12)}vw`, '--s': r(0.7, 1.6) } })
  if (name === 'balloons')
    for (let i = 0; i < 18; i++)
      out.push({ ch: '🎈', style: { '--x': `${r(0, 92)}vw`, '--d': `${r(0, 1.1)}s`, '--t': `${r(3, 4)}s`, '--dx': `${r(-8, 8)}vw`, '--s': r(1.2, 2.1), filter: `hue-rotate(${Math.round(r(0, 360))}deg)` } })
  if (name === 'snow')
    for (let i = 0; i < 70; i++)
      out.push({ ch: pick(['❄', '❅', '•', '•']), style: { '--x': `${r(0, 100)}vw`, '--d': `${r(0, 1.6)}s`, '--t': `${r(2.6, 4)}s`, '--dx': `${r(-8, 8)}vw`, '--r': `${r(-180, 180)}deg`, '--s': r(0.6, 1.5) } })
  if (name === 'sparkles')
    for (let i = 0; i < 42; i++)
      out.push({ ch: pick(['✨', '⭐', '✨', '💫']), style: { '--x': `${r(2, 94)}vw`, '--y': `${r(4, 90)}vh`, '--d': `${r(0, 1.6)}s`, '--t': `${r(0.9, 1.5)}s`, '--s': r(0.7, 1.5) } })
  if (name === 'fireworks')
    for (let b = 0; b < 5; b++) {
      const x = r(15, 85)
      const y = r(15, 50)
      const c = pick(COLORS)
      const at = b * 0.45 + r(0, 0.2)
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2
        const d = r(70, 130)
        out.push({ style: { '--x': `${x}vw`, '--y': `${y}vh`, '--dx': `${Math.cos(a) * d}px`, '--dy': `${Math.sin(a) * d + 40}px`, '--d': `${at}s`, '--t': `${r(1.1, 1.5)}s`, '--c': c } })
      }
    }
  return out
}

function Burst({ name }) {
  const list = useMemo(() => parts(name), [name])
  return (
    <div className={`fx fx-${name}`} data-testid="screen-effect" data-effect={name} aria-hidden="true">
      {list.map((p, i) => (
        <i key={i} style={p.style}>
          {p.ch ?? ''}
        </i>
      ))}
    </div>
  )
}

export function ScreenEffectLayer() {
  const app = useApp()
  const on = useRef(true)
  on.current = app.settings.screenEffects !== false
  const [runs, setRuns] = useState([])
  useEffect(() => {
    let n = 0
    const play = (e) => {
      if (!on.current) return
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
      const id = ++n
      setRuns((list) => [...list.slice(-1), { id, name: e.detail?.name }])
      window.setTimeout(() => setRuns((list) => list.filter((x) => x.id !== id)), 4600)
    }
    window.addEventListener('screen-effect', play)
    return () => window.removeEventListener('screen-effect', play)
  }, [])
  return runs.map((x) => <Burst key={x.id} name={x.name} />)
}
