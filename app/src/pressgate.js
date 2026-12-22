// One long-press at a time. The most specific target claims the press;
// everyone else stays quiet. After a menu opens, the finger coming up must
// not click the option that landed under it.

let owner = null
let swallowUntil = 0
let installed = false

export function claimPress(name) {
  if (owner && owner !== name) return false
  owner = name
  return true
}

export function pressOwner() {
  return owner
}

export function releasePress(name) {
  if (!name || owner === name) owner = null
}

export function armReleaseGuard(ms = 550) {
  swallowUntil = Math.max(swallowUntil, Date.now() + ms)
}

export function releaseGuardActive() {
  return Date.now() < swallowUntil
}

export function installPressGate(root = document) {
  if (installed) return () => {}
  installed = true
  const swallow = (e) => {
    if (!releaseGuardActive()) return
    // Let a later, deliberate tap through once the finger is fully up and
    // the short guard has passed. Until then, eat the release click.
    if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return
    e.preventDefault()
    e.stopPropagation()
  }
  const up = () => {
    if (owner) armReleaseGuard(550)
    owner = null
  }
  root.addEventListener('pointerup', up, true)
  root.addEventListener('pointercancel', up, true)
  root.addEventListener('click', swallow, true)
  return () => {
    installed = false
    root.removeEventListener('pointerup', up, true)
    root.removeEventListener('pointercancel', up, true)
    root.removeEventListener('click', swallow, true)
  }
}
