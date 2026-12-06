// Batch 10: backups locked with a password. The backup files you save, the
// copies in your backup folder and the copy in Google Drive are encrypted
// (AES-GCM, with a key made from your password by PBKDF2). The copy inside the
// app stays as it is, so the app can still bring your chats back by itself.
// The password is never stored: only the key made from it, on this device.
import { kvGet, kvSet, kvDel } from './safekv.js'

const MAGIC = [0x43, 0x4d, 0x4c, 0x4f, 0x43, 0x4b, 0x01, 0x0a] // "CMLOCK" v1 \n
const ROUNDS = 310_000
const HEAD = MAGIC.length + 16 + 12

export class LockedBackupError extends Error {
  constructor(message = 'This backup is locked with a password.', code = 'locked') {
    super(message)
    this.code = code
  }
}

export function isLockedBytes(bytes) {
  return bytes?.length > HEAD && MAGIC.every((b, i) => bytes[i] === b)
}

async function makeKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function seal(bytes, key, salt) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes))
  const out = new Uint8Array(HEAD + ct.length)
  out.set(MAGIC, 0)
  out.set(salt, MAGIC.length)
  out.set(iv, MAGIC.length + 16)
  out.set(ct, HEAD)
  return out
}

async function open(bytes, key) {
  const iv = bytes.slice(MAGIC.length + 16, HEAD)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, bytes.subarray(HEAD)))
}

const saltOf = (bytes) => bytes.slice(MAGIC.length, MAGIC.length + 16)
const sameSalt = (a, b) => a?.length === b?.length && a.every((x, i) => x === b[i])

// ---------- the password on this device ----------
// { salt, key (not extractable), at }
export async function backupLockInfo() {
  const v = await kvGet('backupLock')
  return v?.key && v?.salt ? v : null
}

export async function setBackupPassword(password) {
  if (String(password).length < 4) throw new Error('Use at least 4 characters.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await makeKey(password, salt)
  await kvSet('backupLock', { salt, key, at: Date.now() })
  return true
}

export async function clearBackupPassword() {
  await kvDel('backupLock')
}

// Locks a backup with this device's password (or leaves it as it is when
// there is none). Returns { blob, locked }.
export async function lockBlob(blob) {
  const lock = await backupLockInfo()
  if (!lock) return { blob, locked: false }
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return { blob: new Blob([await seal(bytes, lock.key, lock.salt)], { type: 'application/octet-stream' }), locked: true }
}

// Opens a locked backup. Tries this device's key first, then the password.
// adopt: after the password works, use it for this device's backups too
// ('ifNone' only when this device has no password yet, true always).
export async function unlockBytes(bytes, { password, adopt = 'ifNone' } = {}) {
  const salt = saltOf(bytes)
  const lock = await backupLockInfo()
  if (lock && sameSalt(lock.salt, salt)) {
    try {
      return await open(bytes, lock.key)
    } catch {
      /* the file was made with a different password on another device */
    }
  }
  if (password == null || password === '') throw new LockedBackupError()
  const key = await makeKey(password, salt)
  let out
  try {
    out = await open(bytes, key)
  } catch {
    throw new LockedBackupError("That password doesn't open this backup.", 'wrong-password')
  }
  if (adopt === true || (adopt === 'ifNone' && !lock)) await kvSet('backupLock', { salt, key, at: Date.now() })
  return out
}
