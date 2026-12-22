// Long-press any visible text that does not already have its own menu.
// Messages and sensory notes keep theirs. Pictures keep the picture menu.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { PointMenu } from './Floating.jsx'
import { buzz } from '../haptics.js'
import { stripEmotionCues } from '../emotions.js'
import { speak } from '../voice.js'
import { claimPress, armReleaseGuard, pressOwner } from '../pressgate.js'

const SKIP = 'button, a, input, textarea, select, [role="button"], .bubble, .sensory-body, .composer, .point-menu, .image-menu, .pic-menu, .viewer, img, .float-layer, .backdrop'
const ALLOW = '.cc-desc, .narration, [data-text-menu]'

function textTarget(node) {
  const el = node?.nodeType === 1 ? node : node?.parentElement
  if (!el?.closest) return null
  if (el.closest('img, .image-menu, .pic-menu, .viewer')) return null
  const allowed = el.closest(ALLOW)
  if (!allowed && el.closest(SKIP)) return null
  const block = allowed || el.closest('p, li, figcaption, h1, h2, h3, h4, blockquote, .hint, .narration, .cc-desc, .skip-copy, .scenario-line, .twist-line, small, label')
  if (!block) return null
  const text = stripEmotionCues(block.innerText || block.textContent || '').replace(/\s+/g, ' ').trim()
  if (text.length < 2 || text.length > 4000) return null
  const mid = block.closest('[data-mid]')?.getAttribute('data-mid') || ''
  return { text: text.slice(0, 2000), mid }
}

export function TextMenuLayer() {
  const app = useApp()
  const appRef = useRef(app)
  appRef.current = app
  const [menu, setMenu] = useState(null)
  const pressMs = useRef(450)
  pressMs.current = Math.max(150, app.settings?.longPressMs ?? 450)

  useEffect(() => {
    let hold = null
    let swallowUntil = 0
    const cancel = () => {
      if (hold) window.clearTimeout(hold.timer)
      hold = null
    }
    const down = (e) => {
      cancel()
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const hit = textTarget(e.target)
      if (!hit) return
      hold = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        touch: e.pointerType !== 'mouse',
        hit,
        timer: window.setTimeout(() => {
          if (!hold) return
          if (pressOwner() || !claimPress('text')) return
          hold.fired = true
          armReleaseGuard(550)
          buzz('menu')
          setMenu({ x: hold.x, y: hold.y, ...hold.hit })
        }, pressMs.current),
      }
    }
    const move = (e) => {
      if (hold && !hold.fired && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) cancel()
    }
    const up = (e) => {
      if (!hold || e.pointerId !== hold.id) return
      if (hold.fired) swallowUntil = Date.now() + 400
      cancel()
    }
    const click = (e) => {
      if (Date.now() < swallowUntil) {
        e.preventDefault()
        e.stopPropagation()
        swallowUntil = 0
      }
    }
    const menuEv = (e) => {
      if (hold?.touch) return
      const hit = textTarget(e.target)
      if (!hit) return
      e.preventDefault()
      setMenu({ x: e.clientX, y: e.clientY, ...hit })
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointermove', move, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', cancel, true)
    document.addEventListener('click', click, true)
    document.addEventListener('contextmenu', menuEv, true)
    return () => {
      cancel()
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', cancel, true)
      document.removeEventListener('click', click, true)
      document.removeEventListener('contextmenu', menuEv, true)
    }
  }, [])

  if (!menu) return null
  const close = () => setMenu(null)
  const run = (fn) => {
    close()
    fn()
  }
  return (
    <PointMenu x={menu.x} y={menu.y + 14} width={240} onClose={close} className="text-menu">
      <div data-testid="text-menu">
        <button type="button" data-testid="text-imagine" onClick={() => run(() => app.imagineText(menu.text, menu.mid))}>
          <span>🎨</span> Imagine
        </button>
        <button type="button" data-testid="text-smart-imagine" onClick={() => run(() => app.smartImagineText(menu.text, menu.mid))}>
          <span>✨</span> Smart Imagine
        </button>
        <button
          type="button"
          data-testid="text-read"
          onClick={() =>
            run(() => {
              const msg = menu.mid ? app.messages.find((m) => m.id === menu.mid) : null
              const character = msg?.characterId ? app.characters.find((c) => c.id === msg.characterId) : null
              speak(menu.text, character, app.settings, (why) => app.showToast(why, 4000))
            })
          }
        >
          <span>🗣</span> Read aloud
        </button>
        <button
          type="button"
          data-testid="text-copy"
          onClick={() =>
            run(async () => {
              try {
                await navigator.clipboard.writeText(menu.text)
                app.showToast('Copied')
              } catch {
                app.showToast("Couldn't copy here. Select the text instead.")
              }
            })
          }
        >
          <span>📋</span> Copy
        </button>
        <button type="button" data-testid="text-quote" onClick={() => run(() => app.quoteText(menu.text))}>
          <span>💬</span> Send to chat
        </button>
      </div>
    </PointMenu>
  )
}
