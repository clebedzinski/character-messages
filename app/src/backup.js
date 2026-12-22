// Backup & restore: one .msgbackup file holding every chat, character,
// memory, photo, voice note and setting. API keys are left out unless you ask
// for them.
//
// The file is this app's own format, not a zip: pictures and voice notes sit
// inside it as raw data, so no file manager can open it and pull them out,
// and none of them ever turn up in the phone's gallery. Older .zip backups
// still restore.
import { unzipSync, deflateSync, inflateSync, strToU8, strFromU8 } from 'fflate'
import { getDb } from './main.js'
import { lockBlob, isLockedBytes, unlockBytes } from './vault.js'

const SETTINGS_KEY = 'messages-settings-v1'
export const STORES = ['characters', 'conversations', 'messages', 'images', 'meta', 'avatarBlobs', 'audio', 'profilePics', 'voices', 'collection']
const KEY_FIELDS = ['keys', 'imageKeys', 'voiceKeys']
// Settings that belong to this device only: never copied to another one.
const DEVICE_FIELDS = ['drive', 'localModel', 'localOnly']
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/aac': 'aac' }

export const BACKUP_EXT = '.msgbackup'
export const BACKUP_TYPE = 'application/octet-stream'
const MAGIC = [0x43, 0x4d, 0x42, 0x4b, 0x01, 0x0a, 0x00, 0x00] // "CMBK" v1

// One file: magic, the length of an index, the index (which part is which),
// then each part's bytes one after another. Text parts are compressed;
// pictures and sound are stored as they are (they're compressed already).
function packParts(parts) {
  const names = Object.keys(parts)
  const bodies = names.map((n) => {
    const v = parts[n]
    const bytes = Array.isArray(v) ? v[0] : v
    const z = !/^files\//.test(n)
    return { n, z, bytes: z ? deflateSync(bytes, { level: 6 }) : bytes }
  })
  let o = 0
  const index = strToU8(JSON.stringify(bodies.map((b) => ({ n: b.n, z: b.z ? 1 : 0, o: (o += b.bytes.length) - b.bytes.length, l: b.bytes.length }))))
  const out = new Uint8Array(MAGIC.length + 4 + index.length + o)
  out.set(MAGIC, 0)
  new DataView(out.buffer).setUint32(MAGIC.length, index.length, true)
  out.set(index, MAGIC.length + 4)
  let at = MAGIC.length + 4 + index.length
  for (const b of bodies) {
    out.set(b.bytes, at)
    at += b.bytes.length
  }
  return out
}
const isPacked = (bytes) => bytes.length > MAGIC.length + 4 && MAGIC.every((b, i) => bytes[i] === b)
function unpackParts(bytes) {
  const len = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(MAGIC.length, true)
  const start = MAGIC.length + 4 + len
  const index = JSON.parse(strFromU8(bytes.subarray(MAGIC.length + 4, start)))
  const out = {}
  for (const e of index) {
    const part = bytes.subarray(start + e.o, start + e.o + e.l)
    out[e.n] = e.z ? inflateSync(part) : part
  }
  return out
}

function isBlob(v) {
  return typeof Blob !== 'undefined' && v instanceof Blob
}

// Swaps every Blob inside a record for a pointer to a file in the zip.
async function packValue(value, files, counter) {
  if (isBlob(value)) {
    const name = `files/${++counter.n}.${EXT[value.type] ?? 'bin'}`
    files[name] = new Uint8Array(await value.arrayBuffer())
    return { __file: name, type: value.type }
  }
  if (Array.isArray(value)) return Promise.all(value.map((v) => packValue(v, files, counter)))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      if (k === 'src' && typeof v === 'string' && v.startsWith('blob:')) continue
      out[k] = await packValue(v, files, counter)
    }
    return out
  }
  return value
}

export function unpackValue(value, zip) {
  if (Array.isArray(value)) return value.map((v) => unpackValue(v, zip))
  if (value && typeof value === 'object') {
    if (typeof value.__file === 'string') {
      const bytes = zip[value.__file]
      return bytes ? new Blob([bytes], { type: value.type || '' }) : null
    }
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = unpackValue(v, zip)
    return out
  }
  return value
}

function stripKeys(settings) {
  const out = withoutDevice(settings)
  for (const f of KEY_FIELDS) out[f] = {}
  out.keyStatus = {}
  return out
}

function withoutDevice(settings) {
  const out = { ...settings }
  for (const f of DEVICE_FIELDS) delete out[f]
  return out
}

// extra: more fields for the manifest (Drive sync adds the device and deletions).
// lock: encrypt it with this device's backup password, when one is set.
export async function createBackup({ includeKeys = false, extra = {}, lock = false } = {}) {
  const db = await getDb()
  const files = {}
  const counter = { n: 0 }
  const stores = {}
  for (const name of STORES) {
    let all = await db.getAll(name)
    // Voice notes and voicemails are kept; spoken-reply cache is not.
    if (name === 'audio') all = all.filter((a) => a.keep)
    stores[name] = await packValue(all, files, counter)
  }
  let settings = {}
  try {
    settings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
  } catch {}
  const local = {}
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k && k.startsWith('draft:')) local[k] = localStorage.getItem(k)
  }
  const now = Date.now()
  const manifest = {
    app: 'character-messages',
    version: 1,
    createdAt: now,
    includesKeys: !!includeKeys,
    counts: Object.fromEntries(STORES.map((s) => [s, stores[s].length])),
    settings: includeKeys ? withoutDevice(settings) : stripKeys(settings),
    local,
    stores,
    ...extra,
  }
  files['backup.json'] = strToU8(JSON.stringify(manifest))
  const bytes = packParts(files)
  const day = new Date(now).toISOString().slice(0, 10)
  const plain = new Blob([bytes], { type: BACKUP_TYPE })
  const out = lock ? await lockBlob(plain) : { blob: plain, locked: false }
  return { blob: out.blob, locked: out.locked, name: `messages-backup-${day}${BACKUP_EXT}`, counts: manifest.counts }
}

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function canShareFile(blob, name) {
  try {
    return !!navigator.canShare?.({ files: [new File([blob], name, { type: blob.type })] })
  } catch {
    return false
  }
}

export async function shareFile(blob, name) {
  await navigator.share({ files: [new File([blob], name, { type: blob.type })], title: name })
}

// Reads a backup without touching anything, so the screen can show what is inside.
// A backup locked with a password opens with this device's key, or with
// opts.password (a LockedBackupError says when one is needed).
export async function readBackup(file, opts = {}) {
  let bytes = new Uint8Array(await file.arrayBuffer())
  const locked = isLockedBytes(bytes)
  if (locked) bytes = await unlockBytes(bytes, opts)
  let zip
  try {
    zip = isPacked(bytes) ? unpackParts(bytes) : unzipSync(bytes)
  } catch {
    throw new Error('That file is not a Messages backup.')
  }
  const raw = zip['backup.json']
  if (!raw) throw new Error('That file is not a Messages backup.')
  const manifest = JSON.parse(strFromU8(raw))
  if (manifest.app !== 'character-messages') throw new Error('That file is not a Messages backup.')
  return { manifest, zip, locked }
}

// mode 'replace' wipes this device first; 'merge' keeps what is here and adds
// or updates everything from the backup.
export async function restoreBackup({ manifest, zip }, mode = 'replace') {
  const db = await getDb()
  for (const name of STORES) {
    // Backups from before voice notes leave this device's recordings alone.
    if (!manifest.stores?.[name]) continue
    const records = unpackValue(manifest.stores[name], zip)
    const tx = db.transaction(name, 'readwrite')
    if (mode === 'replace') await tx.store.clear()
    for (const r of records) if (r?.id != null) await tx.store.put(r)
    await tx.done
  }
  let current = {}
  try {
    current = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
  } catch {}
  const incoming = manifest.settings ?? {}
  const merged = { ...current, ...incoming }
  // Keys that were left out of the backup stay as they are on this device.
  for (const f of KEY_FIELDS) merged[f] = { ...(current[f] ?? {}), ...(incoming[f] ?? {}) }
  for (const f of DEVICE_FIELDS) if (f in current) merged[f] = current[f]
  else delete merged[f]
  merged.keyStatus = { ...(current.keyStatus ?? {}), ...(incoming.keyStatus ?? {}) }
  merged.lastBackupAt = Math.max(current.lastBackupAt ?? 0, incoming.lastBackupAt ?? 0, manifest.createdAt ?? 0)
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged))
  for (const [k, v] of Object.entries(manifest.local ?? {})) if (k.startsWith('draft:')) localStorage.setItem(k, v)
}

export function describeCounts(counts = {}) {
  const parts = [
    [counts.conversations, 'chat'],
    [counts.characters, 'character'],
    [counts.messages, 'message'],
    [counts.images, 'picture'],
    [counts.audio, 'voice note'],
  ]
  return parts
    .filter(([n]) => n)
    .map(([n, w]) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`)
    .join(' · ')
}

// How long since the last backup, and whether to nudge about it.
export function backupDue(settings, now = Date.now()) {
  const every = { weekly: 7, biweekly: 14, monthly: 30 }[settings.backupReminder ?? 'biweekly']
  if (!every) return null
  if ((settings.backupSnoozeUntil ?? 0) > now) return null
  const since = settings.lastBackupAt ?? settings.firstRunAt
  if (!since) return null
  const days = Math.floor((now - since) / 86_400_000)
  return days >= every ? { days, never: !settings.lastBackupAt } : null
}
