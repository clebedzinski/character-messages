// Google Drive sync: chats, characters, pictures and voice notes go to a
// hidden app folder in your own Google Drive, so another phone or computer
// can pick up where you left off. Only this app can see that folder; it
// can't see anything else in your Drive. API keys never go there.
//
// Merging is per record: whichever copy changed last wins, and something you
// deleted on one device is deleted on the others too.
import { useCallback, useEffect, useRef, useState } from 'react'
import { getDb } from './main.js'
import { createBackup, readBackup, unpackValue, describeCounts, restoreBackup } from './backup.js'

export const SCOPE_FILE = 'https://www.googleapis.com/auth/drive.file'
export const SCOPE_APP = 'https://www.googleapis.com/auth/drive.appdata'
const SCOPE = SCOPE_FILE
let activeScope = SCOPE_FILE
const FILE = 'messages-sync.zip'
const DRIVE = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const TOKEN_KEY = 'drive-token-v1'
const DELETED_KEY = 'sync-deleted-v1'
const SYNCED = ['characters', 'conversations', 'messages', 'images', 'avatarBlobs', 'audio', 'profilePics', 'voices', 'meta', 'collection']

export class SyncError extends Error {
  constructor(kind, message) {
    super(message)
    this.kind = kind
  }
}

// ---------- deletions travel too ----------
export function readDeleted() {
  try {
    const d = JSON.parse(localStorage.getItem(DELETED_KEY) || '{}')
    return d && typeof d === 'object' ? d : {}
  } catch {
    return {}
  }
}
function saveDeleted(d) {
  // Forget deletions after half a year, so the list stays small.
  const cutoff = Date.now() - 180 * 86400e3
  const out = {}
  for (const [store, ids] of Object.entries(d)) {
    const keep = Object.entries(ids ?? {}).filter(([, at]) => at > cutoff)
    if (keep.length) out[store] = Object.fromEntries(keep)
  }
  try {
    localStorage.setItem(DELETED_KEY, JSON.stringify(out))
  } catch {
    /* full: deletions just won't travel */
  }
}
export function noteDeleted(store, ids) {
  if (!SYNCED.includes(store)) return
  const list = [].concat(ids).filter((x) => x != null)
  if (!list.length) return
  const d = readDeleted()
  const now = Date.now()
  d[store] = { ...(d[store] ?? {}) }
  for (const id of list) d[store][id] = now
  saveDeleted(d)
}
function mergeDeleted(a = {}, b = {}) {
  const out = {}
  for (const src of [a, b])
    for (const [store, ids] of Object.entries(src ?? {})) {
      out[store] ??= {}
      for (const [id, at] of Object.entries(ids ?? {})) out[store][id] = Math.max(out[store][id] ?? 0, at)
    }
  return out
}

// When a record last changed.
export function stamp(r) {
  if (!r) return 0
  const v = r.versions?.length ? Math.max(...r.versions.map((x) => x?.createdAt ?? 0)) : 0
  return Math.max(r.syncAt ?? 0, r.updatedAt ?? 0, r.editedAt ?? 0, r.createdAt ?? 0, v)
}

// Folds a backup from another device into this one. Never deletes anything
// that changed here after it was deleted there.
export async function mergeBackup({ manifest, zip }) {
  const db = await getDb()
  const deleted = mergeDeleted(readDeleted(), manifest.deleted)
  const res = { added: 0, updated: 0, removed: 0, messages: 0 }
  for (const name of SYNCED) {
    const incoming = manifest.stores?.[name] ? unpackValue(manifest.stores[name], zip) : []
    const gone = deleted[name] ?? {}
    const tx = db.transaction(name, 'readwrite')
    for (const r of incoming) {
      if (r?.id == null) continue
      if (gone[r.id] && gone[r.id] >= stamp(r)) continue
      const mine = await tx.store.get(r.id)
      if (!mine) {
        await tx.store.put(r)
        res.added += 1
        if (name === 'messages') res.messages += 1
      } else if (stamp(r) > stamp(mine)) {
        await tx.store.put(r)
        res.updated += 1
      }
    }
    for (const [id, at] of Object.entries(gone)) {
      const mine = await tx.store.get(id)
      if (mine && at >= stamp(mine)) {
        await tx.store.delete(id)
        res.removed += 1
      }
    }
    await tx.done
  }
  saveDeleted(deleted)
  return res
}

// ---------- Google sign-in ----------
let gis = null
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  gis ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      gis = null
      reject(new SyncError('network', "Couldn't reach Google sign-in. Check the connection."))
    }
    document.head.appendChild(s)
  })
  return gis
}
function savedToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null')
    if (t?.value && t.exp > Date.now() + 60e3) return t
  } catch {
    /* ignore */
  }
  return null
}
export function driveSignedIn() {
  return !!savedToken()
}

// Opens Google's window. Has to come from a tap.
export async function signIn(clientId, scope = activeScope) {
  if (!clientId?.trim()) throw new SyncError('setup', 'Paste your Google client ID first.')
  activeScope = scope === SCOPE_APP ? SCOPE_APP : SCOPE_FILE
  await loadGis()
  return new Promise((resolve, reject) => {
    let client
    try {
      client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId.trim(),
        scope: activeScope,
        callback: (r) => {
          if (r?.error) return reject(new SyncError('signin', r.error_description || r.error))
          if (window.google.accounts.oauth2.hasGrantedAllScopes && !window.google.accounts.oauth2.hasGrantedAllScopes(r, activeScope))
            return reject(new SyncError('signin', 'Google Drive access was not allowed. Allow the permission and try again.'))
          const t = { value: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 }
          localStorage.setItem(TOKEN_KEY, JSON.stringify(t))
          resolve(t)
        },
        error_callback: (e) =>
          reject(new SyncError('signin', e?.type === 'popup_closed' ? 'The Google window was closed before you finished.' : e?.type === 'popup_failed_to_open' ? 'The browser blocked the Google window. Allow pop-ups for this site.' : e?.message || 'Google sign-in failed.')),
      })
    } catch (err) {
      return reject(new SyncError('setup', `That client ID didn't work: ${err instanceof Error ? err.message : String(err)}`))
    }
    client.requestAccessToken({ prompt: '' })
  })
}
export function signOut() {
  const t = savedToken()
  localStorage.removeItem(TOKEN_KEY)
  try {
    if (t) window.google?.accounts?.oauth2?.revoke?.(t.value, () => {})
  } catch {
    /* ignore */
  }
}

// ---------- Drive ----------
async function api(url, opts = {}) {
  const t = savedToken()
  if (!t) throw new SyncError('signin', 'Connect Google Drive again (sign-ins last an hour).')
  let r
  try {
    r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${t.value}`, ...(opts.headers ?? {}) } })
  } catch {
    throw new SyncError('network', "Couldn't reach Google Drive. Check the connection.")
  }
  if (r.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    throw new SyncError('signin', 'Connect Google Drive again (sign-ins last an hour).')
  }
  if (!r.ok) {
    const body = await r.text().catch(() => '')
    if (r.status === 403 && /storageQuota|quota/i.test(body)) throw new SyncError('drive', 'Your Google Drive is full.')
    if (r.status === 403 && /accessNotConfigured|has not been used|disabled/i.test(body)) throw new SyncError('setup', 'Turn on the Google Drive API for your Google Cloud project, then try again.')
    throw new SyncError('drive', `Google Drive answered ${r.status}. ${body.replace(/\s+/g, ' ').slice(0, 160)}`)
  }
  return r
}

function driveQuery() {
  const q = encodeURIComponent(`name='${FILE}' and trashed=false`)
  return activeScope === SCOPE_APP ? `${DRIVE}/files?spaces=appDataFolder&q=${q}` : `${DRIVE}/files?q=${q}`
}
export async function remoteInfo() {
  const r = await api(`${driveQuery()}&fields=files(id,name,modifiedTime,size,appProperties)&orderBy=modifiedTime%20desc&pageSize=5`)
  const j = await r.json()
  const f = j.files?.[0]
  return f ? { id: f.id, at: Date.parse(f.modifiedTime) || 0, size: Number(f.size) || 0, deviceId: f.appProperties?.deviceId, device: f.appProperties?.device, counts: f.appProperties?.counts } : null
}

async function download(id) {
  const r = await api(`${DRIVE}/files/${id}?alt=media`)
  return r.blob()
}

async function backupFolder() {
  if (activeScope !== SCOPE_FILE) return null
  const q = encodeURIComponent("name='Messages backups' and mimeType='application/vnd.google-apps.folder' and trashed=false")
  const r = await api(`${DRIVE}/files?q=${q}&fields=files(id)&pageSize=1`)
  const found = (await r.json()).files?.[0]
  if (found) return found.id
  const made = await api(`${DRIVE}/files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Messages backups', mimeType: 'application/vnd.google-apps.folder' }),
  })
  return (await made.json()).id
}
async function upload(blob, props, id) {
  const folder = id ? null : await backupFolder()
  const meta = id ? { appProperties: props } : { name: FILE, ...(folder ? { parents: [folder] } : activeScope === SCOPE_APP ? { parents: ['appDataFolder'] } : {}), appProperties: props }
  const init = await api(`${UPLOAD}/files${id ? `/${id}` : ''}?uploadType=resumable&fields=id,modifiedTime,size`, {
    method: id ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/octet-stream' },
    body: JSON.stringify(meta),
  })
  const at = init.headers.get('Location')
  if (at) {
    let r
    try {
      r = await fetch(at, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: blob })
    } catch {
      throw new SyncError('network', 'The upload to Google Drive was cut off. It will try again.')
    }
    if (!r.ok) throw new SyncError('drive', `Google Drive answered ${r.status} to the upload.`)
    return r.json()
  }
  // The browser couldn't see where to send it: one request instead.
  const b = `cm${Math.random().toString(36).slice(2)}`
  const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: application/octet-stream\r\n\r\n`, blob, `\r\n--${b}--`])
  const r = await api(`${UPLOAD}/files${id ? `/${id}` : ''}?uploadType=multipart&fields=id,modifiedTime,size`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body })
  return r.json()
}

const short = (counts) => `${counts.conversations ?? 0}c ${counts.messages ?? 0}m ${counts.images ?? 0}i ${counts.characters ?? 0}p`
export function countsFromShort(s = '') {
  const m = Object.fromEntries([...String(s).matchAll(/(\d+)([cmip])/g)].map((x) => [x[2], Number(x[1])]))
  return { conversations: m.c, messages: m.m, images: m.i, characters: m.p }
}

// One round: bring in what changed elsewhere, then send this device's copy.
// opts: { deviceId, deviceName, lastPulled, upload: bool, onStep }
export async function syncRound(opts) {
  activeScope = opts.scope === 'appdata' ? SCOPE_APP : SCOPE_FILE
  const step = opts.onStep ?? (() => {})
  step('Checking Google Drive…')
  const remote = await remoteInfo()
  let merged = null
  let from = null
  if (remote && remote.at > (opts.lastPulled ?? 0) && remote.deviceId !== opts.deviceId) {
    step('Downloading from Google Drive…')
    const backup = await readDrive(await download(remote.id), opts.password)
    step('Merging…')
    merged = await mergeBackup(backup)
    from = backup.manifest.deviceName || remote.device || 'another device'
  }
  let sent = null
  if (opts.upload || merged || !remote) {
    step('Packing up…')
    // API keys never go to Drive; with a backup password the copy is locked.
    const { blob, counts } = await createBackup({ lock: true, extra: { deviceId: opts.deviceId, deviceName: opts.deviceName, deleted: readDeleted() } })
    step(`Uploading ${(blob.size / 1e6).toFixed(1)} MB…`)
    const up = await upload(blob, { deviceId: opts.deviceId, device: String(opts.deviceName).slice(0, 60), counts: short(counts) }, remote?.id)
    sent = { at: Date.parse(up.modifiedTime) || Date.now(), size: blob.size, counts }
  }
  return { merged, from, sent, remote, pulledAt: sent?.at ?? Math.max(remote?.at ?? 0, opts.lastPulled ?? 0) }
}

// Everything from Drive replaces this device (Settings → Restore from Drive).
export async function fetchRemoteBackup(password) {
  const remote = await remoteInfo()
  if (!remote) throw new SyncError('empty', 'There is nothing in Google Drive yet.')
  return { remote, backup: await readDrive(await download(remote.id), password) }
}

// The copy in Drive, opened. Locked with a password this device doesn't
// know yet: the sync screen asks for it once (the same password on every device).
async function readDrive(blob, password) {
  try {
    return await readBackup(blob, password ? { password, adopt: true } : {})
  } catch (err) {
    if (err?.code === 'locked') throw new SyncError('locked', 'The copy in Google Drive is locked with a backup password. Type it in to keep syncing.')
    if (err?.code === 'wrong-password') throw new SyncError('locked', "That password doesn't open the copy in Google Drive.")
    throw err
  }
}

// Replaces everything on this device with the copy in Drive. The page
// reloads afterwards, so settings are written straight to storage.
export async function restoreFromDrive(onStep = () => {}, password) {
  onStep('Downloading from Google Drive…')
  const { remote, backup } = await fetchRemoteBackup(password)
  onStep('Restoring…')
  await restoreBackup(backup, 'replace')
  saveDeleted(backup.manifest.deleted ?? {})
  try {
    const st = JSON.parse(localStorage.getItem('messages-settings-v1') || '{}')
    st.drive = { ...(st.drive ?? {}), lastPulled: remote.at, lastSyncAt: Date.now(), lastFrom: backup.manifest.deviceName || remote.device, dirtyAt: 0 }
    localStorage.setItem('messages-settings-v1', JSON.stringify(st))
  } catch {
    /* ignore */
  }
  return backup.manifest.counts ?? {}
}

export function guessDeviceName() {
  const ua = navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet'
  if (/Windows/.test(ua)) return 'Windows computer'
  if (/Macintosh/.test(ua)) return 'Mac'
  if (/CrOS/.test(ua)) return 'Chromebook'
  if (/Linux/.test(ua)) return 'Linux computer'
  return 'This device'
}

// ---------- the hook the app uses ----------
// core: { settingsRef, updateSettings, ready, reloadData, showToast, dataVersion }
export function useSync(core) {
  const { settingsRef, updateSettings, ready, reloadData, showToast } = core
  const [state, setState] = useState({ busy: false, step: '', error: '', errorKind: '' })
  const running = useRef(null)
  const lastData = useRef(0)
  // Changes that came from Drive itself don't count as news to send back.
  const quietUntil = useRef(0)
  const d = () => settingsRef.current.drive ?? {}
  const patch = (p) => updateSettings({ drive: { ...d(), ...p } })

  // Each device gets its own id the first time.
  useEffect(() => {
    if (!ready || d().deviceId) return
    patch({ deviceId: `d${Math.random().toString(36).slice(2, 10)}`, deviceName: guessDeviceName() })
  }, [ready])

  const run = useCallback(async ({ upload = true, quiet = false, password } = {}) => {
    if (running.current) return running.current
    const job = (async () => {
      setState({ busy: true, step: 'Starting…', error: '', errorKind: '' })
      try {
        const cur = d()
        const r = await syncRound({ deviceId: cur.deviceId, deviceName: cur.deviceName || guessDeviceName(), lastPulled: cur.lastPulled ?? 0, upload, password, scope: cur.scope, onStep: (step) => setState((s) => ({ ...s, step })) })
        patch({ lastSyncAt: Date.now(), lastPulled: r.pulledAt, lastSent: r.sent ? { at: r.sent.at, size: r.sent.size, counts: r.sent.counts } : d().lastSent, lastFrom: r.from ?? d().lastFrom, dirtyAt: r.sent ? 0 : d().dirtyAt })
        if (r.merged && (r.merged.added || r.merged.updated || r.merged.removed)) {
          quietUntil.current = Date.now() + 3000
          await reloadData()
          const bits = [r.merged.messages && `${r.merged.messages} new message${r.merged.messages === 1 ? '' : 's'}`, r.merged.removed && `${r.merged.removed} deletion${r.merged.removed === 1 ? '' : 's'}`].filter(Boolean)
          showToast(`Synced with ${r.from}${bits.length ? `: ${bits.join(', ')}` : ''}`)
        } else if (!quiet) showToast('Synced with Google Drive')
        setState({ busy: false, step: '', error: '', errorKind: '' })
        return r
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setState({ busy: false, step: '', error: msg, errorKind: err?.kind ?? 'other' })
        if (!quiet) showToast(msg)
        return null
      } finally {
        running.current = null
      }
    })()
    running.current = job
    return job
  }, [])

  // Anything saved since the last upload marks this device as having news.
  useEffect(() => {
    if (!ready) return
    if (!lastData.current) {
      lastData.current = core.dataVersion
      return
    }
    if (core.dataVersion !== lastData.current && d().enabled && !d().dirtyAt && Date.now() > quietUntil.current) patch({ dirtyAt: Date.now() })
    lastData.current = core.dataVersion
  }, [ready, core.dataVersion])

  // Automatic: on start, every few minutes while open (when something
  // changed), and when the app goes to the background.
  useEffect(() => {
    if (!ready) return
    const auto = () => d().enabled && d().auto !== false && driveSignedIn() && navigator.onLine !== false
    if (auto()) run({ upload: !!d().dirtyAt, quiet: true })
    const t = window.setInterval(() => {
      if (auto() && document.visibilityState === 'visible') run({ upload: !!d().dirtyAt, quiet: true })
    }, 5 * 60e3)
    const onHide = () => {
      if (document.visibilityState === 'hidden' && auto() && d().dirtyAt) run({ upload: true, quiet: true })
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [ready])

  async function connect(clientId) {
    setState({ busy: true, step: 'Waiting for Google…', error: '', errorKind: '' })
    try {
      await signIn(clientId ?? d().clientId, d().scope === 'appdata' ? SCOPE_APP : SCOPE_FILE)
      patch({ enabled: true, clientId: (clientId ?? d().clientId ?? '').trim(), connectedAt: d().connectedAt ?? Date.now() })
      setState({ busy: false, step: '', error: '', errorKind: '' })
      return run({ upload: true })
    } catch (err) {
      setState({ busy: false, step: '', error: err instanceof Error ? err.message : String(err), errorKind: err?.kind ?? 'other' })
      return null
    }
  }
  function disconnect() {
    signOut()
    patch({ enabled: false })
    setState({ busy: false, step: '', error: '', errorKind: '' })
  }

  return {
    sync: { ...state, signedIn: driveSignedIn(), describe: describeCounts },
    syncNow: () => run({ upload: true }),
    // The backup password for a locked copy in Drive.
    syncUnlock: (password) => run({ upload: true, password }),
    syncConnect: connect,
    syncDisconnect: disconnect,
  }
}
