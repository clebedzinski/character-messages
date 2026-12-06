// Phone-style notifications: a system notification through the service
// worker when the app is in the background, otherwise an in-app heads-up
// banner with a message tone and a buzz.

let audio = null

// Message tones, all made on the fly so they work offline.
// Each note: [start seconds, frequency, length, wave, volume]
export const TONES = {
  classic: { label: 'Classic', notes: [[0, 1318.5, 0.22, 'sine', 0.16], [0.11, 1760, 0.24, 'sine', 0.16]] },
  chime: { label: 'Chime', notes: [[0, 1046.5, 0.5, 'triangle', 0.14], [0.09, 1318.5, 0.5, 'triangle', 0.12], [0.18, 1568, 0.7, 'triangle', 0.12]] },
  pop: { label: 'Pop', notes: [[0, 880, 0.08, 'sine', 0.22, 300]] },
  bubbles: { label: 'Bubbles', notes: [[0, 900, 0.07, 'sine', 0.14, 1500], [0.08, 1100, 0.07, 'sine', 0.14, 1700], [0.16, 1300, 0.09, 'sine', 0.14, 1900]] },
  marimba: { label: 'Marimba', notes: [[0, 784, 0.35, 'triangle', 0.2], [0.13, 1046.5, 0.45, 'triangle', 0.18]] },
  soft: { label: 'Soft', notes: [[0, 659.3, 0.45, 'sine', 0.1], [0.16, 880, 0.55, 'sine', 0.08]] },
  bell: { label: 'Bell', notes: [[0, 1568, 1.1, 'sine', 0.12], [0, 3136, 0.6, 'sine', 0.04]] },
  sparkle: { label: 'Sparkle', notes: [[0, 2093, 0.12, 'sine', 0.09], [0.06, 2637, 0.12, 'sine', 0.09], [0.12, 3136, 0.12, 'sine', 0.09], [0.18, 4186, 0.25, 'sine', 0.07]] },
  none: { label: 'Silent', notes: [] },
}

// Vibration patterns (ms on, off, on…).
export const VIBES = {
  default: { label: 'Standard', pattern: [90, 70, 90] },
  quick: { label: 'Quick tap', pattern: [40] },
  double: { label: 'Double', pattern: [60, 60, 60] },
  long: { label: 'Long', pattern: [420] },
  heartbeat: { label: 'Heartbeat', pattern: [70, 90, 150, 450, 70, 90, 150] },
  waves: { label: 'Waves', pattern: [80, 60, 160, 60, 260] },
  sos: { label: 'Morse', pattern: [50, 50, 50, 50, 50, 150, 150, 50, 150, 50, 150, 150, 50, 50, 50, 50, 50] },
  none: { label: 'None', pattern: [] },
}

export function messageTone(name = 'classic') {
  const tone = TONES[name] ?? TONES.classic
  if (!tone.notes.length) return
  try {
    audio = audio ?? new (window.AudioContext || window.webkitAudioContext)()
    audio.resume?.()
    const now = audio.currentTime
    for (const [at, f, len, wave, vol, slideTo] of tone.notes) {
      const o = audio.createOscillator()
      const g = audio.createGain()
      o.type = wave
      const t = now + at
      o.frequency.setValueAtTime(f, t)
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + len)
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(vol, t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.001, t + len)
      o.connect(g).connect(audio.destination)
      o.start(t)
      o.stop(t + len + 0.02)
    }
  } catch {
    /* sound is optional */
  }
}

// Quiet hours: "22:00" to "07:00" wraps past midnight.
export function inQuietHours(settings, now = new Date()) {
  const q = settings?.quietHours
  if (!q?.on || !q.from || !q.to) return false
  const toMin = (s) => {
    const [h, m] = String(s).split(':').map(Number)
    return (h || 0) * 60 + (m || 0)
  }
  const cur = now.getHours() * 60 + now.getMinutes()
  const a = toMin(q.from)
  const b = toMin(q.to)
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b
}

// The night, for the morning summary: quiet hours when they're on,
// otherwise 11 pm to 7 am.
export function nightWindow(settings) {
  const q = settings?.quietHours
  return q?.on && q.from && q.to ? { from: q.from, to: q.to } : { from: '23:00', to: '07:00' }
}
export function inNight(settings, now = new Date()) {
  return inQuietHours({ quietHours: { on: true, ...nightWindow(settings) } }, now)
}

// Texts held overnight for the morning summary, kept on this device.
const MORNING = 'messages-morning-v1'
export function readMorning() {
  try {
    return JSON.parse(localStorage.getItem(MORNING) || '{}')
  } catch {
    return {}
  }
}
export function writeMorning(v) {
  try {
    localStorage.setItem(MORNING, JSON.stringify(v))
  } catch {
    /* it shows as ordinary unread chats */
  }
}
export function holdForMorning(item) {
  const m = readMorning()
  writeMorning({ ...m, items: [...(m.items ?? []), item].slice(-200) })
}
// One line per chat: who, how many, and the last thing they said.
export function morningGroups(items = []) {
  const by = new Map()
  for (const it of items) {
    const g = by.get(it.convId) ?? { convId: it.convId, characterId: it.characterId, name: it.name, count: 0, text: '', at: 0 }
    g.count++
    if (it.at >= g.at) {
      g.at = it.at
      g.text = it.text
    }
    by.set(it.convId, g)
  }
  return [...by.values()].sort((a, b) => b.count - a.count || b.at - a.at)
}

export async function canNotify() {
  return typeof Notification !== 'undefined' && Notification.permission === 'granted'
}

export async function askPermission() {
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

// A system notification that looks like a real text: sender's photo, name,
// the message, and Reply / Mark as read buttons. Several texts from the same
// chat stack into one notification.
export async function systemNotification({ convId, title, body, icon, count = 1, at = Date.now(), silent = false, vibrate = [90, 70, 90], generic = false, tag, actions }) {
  if (!(await canNotify())) return false
  const options = {
    body: count > 1 && !generic ? `${body}\n(${count} new messages)` : body,
    icon: icon || './icon-192.png',
    silent,
    badge: './icon-192.png',
    tag: tag ?? (generic ? 'notes' : `conv-${convId}`),
    renotify: true,
    timestamp: at,
    vibrate: silent ? [] : vibrate,
    data: { convId },
    actions: actions ?? [
      { action: 'open', title: 'Reply' },
      { action: 'read', title: 'Mark as read' },
    ],
  }
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.()
    if (reg?.showNotification) {
      await reg.showNotification(title, options)
      return true
    }
  } catch {
    /* fall through */
  }
  try {
    const { actions, ...plain } = options
    const n = new Notification(title, plain)
    n.onclick = () => {
      window.focus()
      location.hash = convId ? `#/chat/${encodeURIComponent(convId)}` : '#/list'
      n.close()
    }
    return true
  } catch {
    return false
  }
}

export function setBadge(count) {
  try {
    if (count > 0) navigator.setAppBadge?.(count)
    else navigator.clearAppBadge?.()
  } catch {
    /* not supported */
  }
}
