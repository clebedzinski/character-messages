// One place for every buzz in the app, scaled by the Haptics setting.
let level = 'medium'
const SCALE = { off: 0, light: 0.6, medium: 1, strong: 1.7 }

export const HAPTIC_LEVELS = [
  ['off', 'Off'],
  ['light', 'Light'],
  ['medium', 'Medium'],
  ['strong', 'Strong'],
]

const PATTERNS = {
  tap: [8],
  toggle: [10],
  send: [14],
  receive: [10, 60, 14],
  swipe: [6],
  menu: [18],
  success: [10, 50, 10, 50, 22],
  error: [30, 50, 30],
}

export function setHapticsLevel(next) {
  level = SCALE[next] != null ? next : 'medium'
}

export function buzz(kind = 'tap', pattern) {
  const k = SCALE[level]
  if (!k || typeof navigator === 'undefined' || !navigator.vibrate) return
  // Browsers refuse (and log a warning) before the first tap on the page.
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
  const p = pattern ?? PATTERNS[kind] ?? PATTERNS.tap
  try {
    navigator.vibrate(p.map((ms, i) => (i % 2 ? ms : Math.max(1, Math.round(ms * k)))))
  } catch {}
}
