// Automatic backups on this phone. Every 10 minutes while the app is open
// (when something changed) and when you leave the app, everything is packed
// into a backup:
//   - one copy in the app's own storage, kept apart from the chats, and
//   - if you picked a folder (Settings → Backup), one in that folder on the
//     phone, plus one copy per day for the last 3 days.
// When the app opens and its database is brand new (wiped, or a fresh
// install), the newest copy it can reach comes straight back.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createBackup, readBackup, restoreBackup } from './backup.js'
import { getDb } from './main.js'

export const AUTO_EVERY = 10 * 60e3
const SAFE_DB = 'messages-safety-v1'
const SETTINGS_KEY = 'messages-settings-v1'
const KEY_FIELDS = ['keys', 'imageKeys', 'voiceKeys']
export const LATEST_FILE = 'messages-autobackup.zip'
const DAILY = /^messages-auto-\d{4}-\d{2}-\d{2}\.zip$/
const KEEP_DAYS = 3
const NOTE = 'auto-restored-v1'

// ---------- a tiny key-value store in its own database ----------
const done = (r) =>
  new Promise((res, rej) => {
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
let safePromise = null
function safeDb() {
  safePromise ||= new Promise((res, rej) => {
    const r = indexedDB.open(SAFE_DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => res(r.result)
    r.onerror = () => {
      safePromise = null
      rej(r.error)
    }
  })
  return safePromise
}
async function kv(mode, fn) {
  const db = await safeDb()
  const tx = db.transaction('kv', mode)
  const out = await done(fn(tx.objectStore('kv')))
  await new Promise((res, rej) => {
    tx.oncomplete = res
    tx.onerror = () => rej(tx.error)
    tx.onabort = () => rej(tx.error)
  })
  return out
}
const kvGet = (k) => kv('readonly', (s) => s.get(k)).catch(() => undefined)
const kvSet = (k, v) => kv('readwrite', (s) => s.put(v, k))
const kvDel = (k) => kv('readwrite', (s) => s.delete(k)).catch(() => {})

// ---------- a folder on the phone ----------
export const canPickFolder = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'

async function folderAccess(handle, ask = false) {
  if (!handle?.queryPermission) return 'none'
  const opts = { mode: 'readwrite' }
  let p = await handle.queryPermission(opts).catch(() => 'denied')
  if (p !== 'granted' && ask) p = await handle.requestPermission(opts).catch(() => 'denied')
  return p
}
async function writeFile(dir, name, blob) {
  const fh = await dir.getFileHandle(name, { create: true })
  const w = await fh.createWritable()
  await w.write(blob)
  await w.close()
}
const localDay = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString().slice(0, 10)
async function toFolder(dir, blob, now) {
  await writeFile(dir, LATEST_FILE, blob)
  // The first backup of each day is kept as that day's copy, so a bad
  // afternoon can't wipe out the morning.
  const today = `messages-auto-${localDay(now)}.zip`
  const days = []
  for await (const [name] of dir.entries()) if (DAILY.test(name)) days.push(name)
  if (!days.includes(today)) {
    await writeFile(dir, today, blob)
    days.push(today)
  }
  for (const old of days.sort().slice(0, -KEEP_DAYS)) await dir.removeEntry(old).catch(() => {})
}

function savedKeys() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    return Object.fromEntries(KEY_FIELDS.map((f) => [f, s[f] ?? {}]))
  } catch {
    return null
  }
}
function putKeysBack(keys) {
  if (!keys) return
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    for (const f of KEY_FIELDS) s[f] = { ...(keys[f] ?? {}), ...(s[f] ?? {}) }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
  } catch {
    /* keys can be typed in again */
  }
}

// One backup: into the app's own storage, and the folder when it can.
export async function backUpNow(settings) {
  const now = Date.now()
  // The file in the folder follows "Include API keys"; the copy inside the
  // app keeps them, since they already live in this app's storage.
  const b = await createBackup({ includeKeys: !!settings.backupIncludesKeys, extra: { auto: true } })
  await kvSet('latest', { at: now, blob: b.blob, counts: b.counts, size: b.blob.size, keys: settings.backupIncludesKeys ? null : savedKeys() })
  let folder = null
  const handle = await kvGet('folder')
  if (handle) {
    if ((await folderAccess(handle)) === 'granted') {
      await toFolder(handle, b.blob, now)
      folder = { name: handle.name, at: now }
    } else folder = { name: handle.name, blocked: true }
  }
  return { at: now, size: b.blob.size, counts: b.counts, folder }
}

// ---------- coming back after the data vanished ----------
let freshStart = false
// Called once at start, only when the chat database was just created. If a
// backup on this phone can be reached, it is put back and the app reloads.
export async function restoreIfEmpty() {
  // Never loop: at most two restores in two minutes.
  const tries = ((await kvGet('restoreTries')) ?? []).filter((t) => Date.now() - t < 120e3)
  if (tries.length >= 2) return null
  let source = null
  const rec = await kvGet('latest')
  if (rec?.blob) source = { blob: rec.blob, at: rec.at, from: 'app', keys: rec.keys }
  if (!source) {
    const handle = await kvGet('folder')
    if (handle && (await folderAccess(handle)) === 'granted') {
      const f = await handle
        .getFileHandle(LATEST_FILE)
        .then((h) => h.getFile())
        .catch(() => null)
      if (f) source = { blob: f, at: f.lastModified, from: 'folder', folder: handle.name }
    }
  }
  if (!source) {
    freshStart = true
    return null
  }
  const parsed = await readBackup(source.blob)
  await restoreBackup(parsed, 'replace')
  putKeysBack(source.keys)
  const db = await getDb()
  if (!(await db.get('meta', 'seeded'))) await db.put('meta', { id: 'seeded', value: '1' })
  await kvSet('restoreTries', [...tries, Date.now()])
  const note = { at: source.at, from: source.from, folder: source.folder, counts: parsed.manifest.counts }
  try {
    sessionStorage.setItem(NOTE, JSON.stringify(note))
  } catch {}
  return note
}
// The note left by restoreIfEmpty before the reload, read once.
export function takeRestoreNote() {
  try {
    const raw = sessionStorage.getItem(NOTE)
    sessionStorage.removeItem(NOTE)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

// Restores a backup file you pick (the welcome card on an empty start).
export async function restoreFile(file) {
  const parsed = await readBackup(file)
  await restoreBackup(parsed, 'replace')
  const db = await getDb()
  if (!(await db.get('meta', 'seeded'))) await db.put('meta', { id: 'seeded', value: '1' })
  return parsed.manifest
}

// ---------- the hook the app uses ----------
// core: { settingsRef, updateSettings, ready, dataVersion, hasData }
export function useAutoBackup(core) {
  const { settingsRef, updateSettings, ready, hasData } = core
  const [state, setState] = useState({ busy: false, last: null, folder: null, needsAccess: false, error: '', freshStart: false })
  const changedAt = useRef(0)
  const lastData = useRef(null)
  const running = useRef(null)
  const on = () => settingsRef.current.autoBackup !== false

  useEffect(() => {
    let gone = false
    ;(async () => {
      const rec = await kvGet('latest')
      const h = await kvGet('folder')
      const access = h ? await folderAccess(h) : 'none'
      if (!gone) setState((s) => ({ ...s, last: rec ? { at: rec.at, size: rec.size, counts: rec.counts } : null, folder: h ? { name: h.name } : null, needsAccess: !!h && access !== 'granted' }))
    })()
    return () => {
      gone = true
    }
  }, [])

  // Anything saved since the last backup counts as a change.
  useEffect(() => {
    if (!ready) return
    if (lastData.current === null) {
      lastData.current = core.dataVersion
      setState((s) => ({ ...s, freshStart }))
      return
    }
    if (core.dataVersion !== lastData.current) {
      if (!changedAt.current) changedAt.current = Date.now()
      lastData.current = core.dataVersion
    }
  }, [ready, core.dataVersion])

  const run = useCallback(async ({ manual = false } = {}) => {
    if (running.current) return running.current
    // Never write over a good backup with an empty app.
    if (!hasData()) return null
    if (!manual && !on()) return null
    const job = (async () => {
      const started = Date.now()
      setState((s) => ({ ...s, busy: true, error: '' }))
      try {
        const r = await backUpNow(settingsRef.current)
        if (changedAt.current <= started) changedAt.current = 0
        updateSettings({ autoBackupAt: r.at, ...(r.folder?.at ? { lastBackupAt: r.at, backupSnoozeUntil: 0 } : {}) })
        setState((s) => ({ ...s, busy: false, last: { at: r.at, size: r.size, counts: r.counts }, folder: r.folder ? { name: r.folder.name } : s.folder, needsAccess: !!r.folder?.blocked, freshStart: false }))
        return r
      } catch (err) {
        setState((s) => ({ ...s, busy: false, error: err instanceof Error ? err.message : String(err) }))
        return null
      } finally {
        running.current = null
      }
    })()
    running.current = job
    return job
  }, [])

  // Every 10 minutes when something changed, and when you leave the app.
  useEffect(() => {
    if (!ready) return
    if (!/Firefox/.test(navigator.userAgent)) navigator.storage?.persist?.().catch(() => {})
    const tick = () => {
      const last = settingsRef.current.autoBackupAt ?? 0
      if (Date.now() - last >= AUTO_EVERY && (changedAt.current || !last)) run()
    }
    const first = window.setTimeout(tick, 15e3)
    const t = window.setInterval(tick, 60e3)
    const onHide = () => {
      if (document.visibilityState === 'hidden' && changedAt.current && Date.now() - (settingsRef.current.autoBackupAt ?? 0) > 60e3) run()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [ready])

  async function pickFolder() {
    let dir
    try {
      dir = await window.showDirectoryPicker({ id: 'messages-backups', mode: 'readwrite', startIn: 'documents' })
    } catch (err) {
      if (err?.name === 'AbortError') return null
      setState((s) => ({ ...s, error: `Couldn't use that folder: ${err?.message ?? err}` }))
      return null
    }
    await kvSet('folder', dir)
    setState((s) => ({ ...s, folder: { name: dir.name }, needsAccess: false, error: '' }))
    return run({ manual: true })
  }
  async function allowFolder() {
    const h = await kvGet('folder')
    if ((await folderAccess(h, true)) !== 'granted') return null
    setState((s) => ({ ...s, needsAccess: false }))
    return run({ manual: true })
  }
  async function forgetFolder() {
    await kvDel('folder')
    setState((s) => ({ ...s, folder: null, needsAccess: false }))
  }

  return {
    autoBackup: state,
    autoBackupNow: () => run({ manual: true }),
    pickBackupFolder: pickFolder,
    allowBackupFolder: allowFolder,
    forgetBackupFolder: forgetFolder,
    dismissFreshStart: () => setState((s) => ({ ...s, freshStart: false })),
  }
}
