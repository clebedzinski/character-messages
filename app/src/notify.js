// Phone-style notifications: a system notification through the service
// worker when the app is in the background, otherwise an in-app heads-up
// banner with a message tone and a buzz.

let audio = null
export function messageTone() {
  try {
    audio = audio ?? new (window.AudioContext || window.webkitAudioContext)()
    audio.resume?.()
    const now = audio.currentTime
    for (const [i, f] of [
      [0, 1318.5],
      [1, 1760],
    ]) {
      const o = audio.createOscillator()
      const g = audio.createGain()
      o.type = 'sine'
      o.frequency.value = f
      const t = now + i * 0.11
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.16, t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22)
      o.connect(g).connect(audio.destination)
      o.start(t)
      o.stop(t + 0.24)
    }
  } catch {
    /* sound is optional */
  }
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
export async function systemNotification({ convId, title, body, icon, count = 1, at = Date.now() }) {
  if (!(await canNotify())) return false
  const options = {
    body: count > 1 ? `${body}\n(${count} new messages)` : body,
    icon: icon || './icon-192.png',
    badge: './icon-192.png',
    tag: `conv-${convId}`,
    renotify: true,
    timestamp: at,
    vibrate: [90, 70, 90],
    data: { convId },
    actions: [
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
      location.hash = `#/chat/${encodeURIComponent(convId)}`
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
