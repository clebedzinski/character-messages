// Avatar fly-in: the contact photo glides from the conversation list to the
// chat header, and back again, instead of the screens just swapping.
// The screen being left calls takeOff() with its avatar; the screen that
// opens calls useLanding(), which finds the matching [data-fly] avatar.
import { useLayoutEffect } from 'react'

let flight = null // { key, rect, node, at }

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function takeOff(key, el, enabled = true) {
  flight = null
  if (!enabled || !key || !el || reducedMotion()) return
  const rect = el.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  flight = { key, rect, node: el.cloneNode(true), at: performance.now() }
}

export function land(key) {
  const f = flight
  flight = null
  if (!f || f.key !== key || performance.now() - f.at > 1500) return false
  const target = [...document.querySelectorAll('[data-fly]')].find((x) => x.dataset.fly === key)
  if (!target || typeof target.animate !== 'function') return false
  const to = target.getBoundingClientRect()
  if (!to.width || !to.height) return false
  const ghost = f.node
  ghost.removeAttribute('data-fly')
  ghost.removeAttribute('data-testid')
  ghost.classList.add('fly-ghost')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.dataset.testid = 'fly-ghost'
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${f.rect.left}px`,
    top: `${f.rect.top}px`,
    width: `${f.rect.width}px`,
    height: `${f.rect.height}px`,
    margin: '0',
    zIndex: '9999',
    pointerEvents: 'none',
    transformOrigin: '0 0',
  })
  document.body.append(ghost)
  target.style.visibility = 'hidden'
  const dx = to.left - f.rect.left
  const dy = to.top - f.rect.top
  const k = to.width / f.rect.width
  const anim = ghost.animate([{ transform: 'none' }, { transform: `translate(${dx}px, ${dy}px) scale(${k})` }], {
    duration: 340,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    fill: 'forwards',
  })
  let finished = false
  const done = () => {
    if (finished) return
    finished = true
    ghost.remove()
    target.style.visibility = ''
  }
  anim.onfinish = done
  anim.oncancel = done
  window.setTimeout(done, 700)
  return true
}

// Call in the screen that opens; lands a flight aimed at `key`.
export function useLanding(key) {
  useLayoutEffect(() => {
    if (key) land(key)
  }, [key])
}

// For the list, which has many avatars: land whichever one a flight is for.
export function useLandingAny() {
  useLayoutEffect(() => {
    if (flight) land(flight.key)
  }, [])
}
