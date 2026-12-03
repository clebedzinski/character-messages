// A profile photo that breathes and, when an eyes-closed frame has been made
// for it, blinks now and then. Used in the chat header and on video calls.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { Avatar } from '../main.js'

export function LivingPhoto({ character: c, size = 36, press, testId, level, big = false }) {
  const app = useApp()
  const on = app.settings.livingPhotos !== false && app.settings.animations !== false
  const blink = on ? app.blinkFrameOf?.(c) : null
  const [shut, setShut] = useState(false)
  const pulse = useRef(null)
  useEffect(() => {
    if (on && c && !blink) app.ensureBlink?.(c.id)
  }, [on, c?.id, c?.avatarOverride])
  useEffect(() => {
    if (!blink) return
    let t = 0
    const next = () => {
      t = window.setTimeout(
        () => {
          setShut(true)
          window.setTimeout(() => setShut(false), 130)
          // Now and then a double blink.
          if (Math.random() < 0.18)
            window.setTimeout(() => {
              setShut(true)
              window.setTimeout(() => setShut(false), 120)
            }, 300)
          next()
        },
        2200 + Math.random() * 4200,
      )
    }
    next()
    return () => window.clearTimeout(t)
  }, [blink])
  // While they talk on a video call the picture moves a little with the voice.
  useEffect(() => {
    if (!level || !big) return
    let raf = 0
    const loop = () => {
      const v = level() || 0
      if (pulse.current) pulse.current.style.setProperty('--talk', String(v))
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [level, big])
  if (!c) return null
  return (
    <span ref={pulse} className={`living ${on ? 'on' : ''} ${big ? 'big' : ''}`} style={{ width: size, height: size }} data-testid={big ? 'living-big' : 'living'}>
      <Avatar
        press={press}
        testId={testId}
        id={c.id}
        name={c.name}
        description={c.description}
        category={c.category}
        gender={c.gender}
        override={c.avatarOverride}
        size={size}
      />
      {blink && <img className={`blink-frame ${shut ? 'shut' : ''}`} src={blink} alt="" aria-hidden="true" data-testid="blink-frame" />}
    </span>
  )
}
