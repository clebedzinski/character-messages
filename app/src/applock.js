// Batch 10: app lock. A PIN (and, where the phone has one, the fingerprint or
// face unlock) covers the app when it opens and when you come back after a
// while. Notifications can hide who wrote and what. Everything here stays on
// this device: it is never put into backups or synced.
import { useEffect, useRef, useState } from 'react'

const KEY = 'messages-applock-v1'
const ROUNDS = 150_000
export const LOCK_AFTER = [
  [0, 'As soon as you leave'],
  [60, '1 minute after you leave'],
  [300, '5 minutes after you leave'],
  [900, '15 minutes after you leave'],
  [3600, '1 hour after you leave'],
]

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export function lockConfig() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null')
    return v?.hash && v?.salt ? v : null
  } catch {
    return null
  }
}
function save(v) {
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify(v))
    else localStorage.removeItem(KEY)
  } catch {
    /* private mode: the lock lasts until the page closes */
  }
  window.dispatchEvent(new Event('applock-change'))
}
export function updateLock(patch) {
  const c = lockConfig()
  if (c) save({ ...c, ...patch })
}

async function hashPin(pin, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits'])
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, 256))
}

export const validPin = (pin) => /^\d{4,8}$/.test(String(pin))

export async function setPin(pin) {
  if (!validPin(pin)) throw new Error('Use 4 to 8 digits.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const old = lockConfig()
  save({ after: 60, hidePreviews: true, ...(old ?? {}), salt: b64(salt), hash: await hashPin(pin, salt), len: String(pin).length, fails: 0, waitUntil: 0, at: Date.now() })
}

export async function checkPin(pin) {
  const c = lockConfig()
  if (!c) return true
  return (await hashPin(pin, unb64(c.salt))) === c.hash
}

export function clearLock() {
  save(null)
}

// After 5 wrong tries: a wait that doubles each time (30 s up to 5 min).
export function noteWrongPin() {
  const c = lockConfig()
  if (!c) return 0
  const fails = (c.fails ?? 0) + 1
  const waitUntil = fails >= 5 ? Date.now() + Math.min(300, 30 * 2 ** (fails - 5)) * 1000 : 0
  save({ ...c, fails, waitUntil })
  return waitUntil
}
export function noteUnlocked() {
  const c = lockConfig()
  if (c && (c.fails || c.waitUntil)) save({ ...c, fails: 0, waitUntil: 0 })
}

// Hide the name and text in notifications.
export function hidesPreviews() {
  const c = lockConfig()
  return !!c && c.hidePreviews !== false
}

// ---------- fingerprint or face, through the phone's own screen lock ----------
export async function canUseBiometrics() {
  try {
    return !!(window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()))
  } catch {
    return false
  }
}

export async function addBiometrics() {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Messages', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Messages app lock', displayName: 'Messages app lock' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000,
      attestation: 'none',
    },
  })
  if (!cred) throw new Error('The fingerprint was not added.')
  updateLock({ bio: b64(cred.rawId) })
}
export function removeBiometrics() {
  updateLock({ bio: null })
}

export async function biometricUnlock() {
  const c = lockConfig()
  if (!c?.bio) return false
  const got = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: unb64(c.bio), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60_000,
    },
  })
  return !!got
}

// Erases this app on this device: chats, characters, settings, the copy kept
// for automatic restores and the lock. Backup files elsewhere are untouched.
export async function eraseThisDevice() {
  let names = ['messages-db', 'messages-safety-v1']
  try {
    const all = await indexedDB.databases?.()
    if (all?.length) names = [...new Set([...names, ...all.map((d) => d.name).filter(Boolean)])]
  } catch {
    /* the known names are enough */
  }
  await Promise.all(
    names.map(
      (n) =>
        new Promise((res) => {
          const r = indexedDB.deleteDatabase(n)
          r.onsuccess = r.onerror = r.onblocked = () => res()
        }),
    ),
  )
  try {
    localStorage.clear()
    sessionStorage.clear()
  } catch {
    /* ignore */
  }
}

// ---------- the hook the app uses ----------
export function useAppLock() {
  const [cfg, setCfg] = useState(lockConfig)
  const [locked, setLocked] = useState(() => !!lockConfig())
  const hiddenAt = useRef(0)
  useEffect(() => {
    const on = () => {
      const c = lockConfig()
      setCfg(c)
      if (!c) setLocked(false)
    }
    window.addEventListener('applock-change', on)
    window.addEventListener('storage', on)
    return () => {
      window.removeEventListener('applock-change', on)
      window.removeEventListener('storage', on)
    }
  }, [])
  useEffect(() => {
    const onVis = () => {
      const c = lockConfig()
      if (!c) return
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now()
        if (!c.after) setLocked(true)
      } else if (hiddenAt.current && Date.now() - hiddenAt.current >= (c.after ?? 60) * 1000) setLocked(true)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  return {
    lock: cfg,
    locked: locked && !!cfg,
    unlock: () => {
      noteUnlocked()
      setLocked(false)
    },
    lockNow: () => lockConfig() && setLocked(true),
  }
}
