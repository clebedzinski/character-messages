// Back up to Google Drive, the easy way. A small Google Apps Script that you
// paste once into script.google.com runs as you and puts your backups in a
// "Messages backups" folder in your own Drive. The app sends the backup to
// it in pieces; nothing else can read the folder through it without the
// secret key built into your copy of the script.
//
// Unlike signing in to Drive from the app, this never expires: it keeps
// backing up until you disconnect it. API keys are never sent.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createBackup } from './backup.js'

const CONFIG = 'messages-drive-backup-v1'
// Sent in pieces of 6 MB (Drive wants multiples of 256 KB), fetched in 4 MB.
const PART = 24 * 256 * 1024
const GET = 16 * 256 * 1024
export const DRIVE_EVERY = [
  [10, 'Every 10 minutes'],
  [60, 'Every hour'],
  [360, 'Every 6 hours'],
  [1440, 'Once a day'],
]
export const DRIVE_KEEP = [3, 7, 14, 30]
export const SCRIPT_START = 'https://script.new'
export const FILE_RE = /^messages-backup-\d{4}-\d{2}-\d{2}\.msgbackup$/

export class DriveBackupError extends Error {
  constructor(kind, message) {
    super(message)
    this.kind = kind
  }
}

// ---------- settings on this device ----------
// { url, key, setupKey, every, keepDays, wifiOnly, last, files, dirtyAt, error, errorAt, connectedAt }
export function driveBackupConfig() {
  try {
    const v = JSON.parse(localStorage.getItem(CONFIG) || 'null')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}
export function saveDriveBackup(patch) {
  const next = { ...driveBackupConfig(), ...patch }
  try {
    localStorage.setItem(CONFIG, JSON.stringify(next))
  } catch {
    /* full or private: it lasts until the page closes */
  }
  window.dispatchEvent(new Event('drivebackup-change'))
  return next
}
export const driveConnected = (c = driveBackupConfig()) => !!(c.url && c.key)

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
// The secret built into the script. Made once on this device and kept, so
// copying the script again gives the same one.
export function setupKey() {
  const c = driveBackupConfig()
  if (c.setupKey) return c.setupKey
  const key = b64url(crypto.getRandomValues(new Uint8Array(18)))
  saveDriveBackup({ setupKey: key })
  return key
}

// The web app link from the script's Deploy screen, or the link from
// "Copy link for another device" (the same link with #key=… on the end).
export function parseDriveLink(text) {
  const t = String(text ?? '').trim()
  const m = /^(https:\/\/script\.google\.com\/(?:a\/macros\/[^/\s]+|macros)\/s\/[\w-]+\/exec)(?:[?#]\S*)?$/.exec(t)
  if (!m) return null
  const key = /[#&?]key=([\w-]{8,})/.exec(t)?.[1] ?? null
  return { url: m[1], key }
}
export function deviceLink(c = driveBackupConfig()) {
  return driveConnected(c) ? `${c.url}#key=${c.key}` : ''
}

// ---------- the script you paste into script.google.com ----------
export function driveScript(key) {
  return `// Messages → Google Drive backup.
// 1. Paste all of this into a new project at script.google.com (replace what's there).
// 2. Deploy → New deployment → Select type: Web app.
//    Execute as: Me · Who has access: Anyone → Deploy → Authorize access.
// 3. Copy the Web app link and paste it into Messages.
// Backups go to the "Messages backups" folder in your Drive. Only someone
// with this exact script's link AND the key below can reach them.
const KEY = '${key}';
const FOLDER = 'Messages backups';
const NAME = /^messages-backup-\\d{4}-\\d{2}-\\d{2}\\.msgbackup$/;
const API = 'https://www.googleapis.com/';

function doGet() {
  return reply({ ok: true, app: 'messages-backup', v: 1 });
}

function doPost(e) {
  let q;
  try {
    q = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply({ ok: false, error: 'bad request' });
  }
  if (!q || q.key !== KEY) return reply({ ok: false, error: 'wrong key' });
  const action = ACTIONS[q.op];
  if (!action) return reply({ ok: false, error: 'unknown action' });
  try {
    return reply(Object.assign({ ok: true }, action(q)));
  } catch (err) {
    return reply({ ok: false, error: String((err && err.message) || err).slice(0, 300) });
  }
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function folder() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('folder');
  if (id) {
    try {
      const f = DriveApp.getFolderById(id);
      if (!f.isTrashed()) return f;
    } catch (err) {}
  }
  const f = DriveApp.createFolder(FOLDER);
  props.setProperty('folder', f.getId());
  return f;
}

function auth() {
  return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
}

function list() {
  const out = [];
  const it = folder().getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (NAME.test(f.getName())) out.push({ id: f.getId(), name: f.getName(), size: f.getSize(), at: f.getLastUpdated().getTime() });
  }
  return out.sort(function (a, b) { return b.at - a.at; });
}

function backup(id) {
  const f = DriveApp.getFileById(id);
  const home = folder().getId();
  const parents = f.getParents();
  while (parents.hasNext()) if (parents.next().getId() === home && NAME.test(f.getName())) return f;
  throw new Error('not a Messages backup');
}

function header(r, name) {
  const h = r.getAllHeaders();
  for (const k in h) if (k.toLowerCase() === name) return h[k];
  return '';
}

// Gone for good: a backup in the bin would still fill your Drive for 30 days.
function remove(id) {
  backup(id);
  UrlFetchApp.fetch(API + 'drive/v3/files/' + id, { method: 'delete', headers: auth(), muteHttpExceptions: true });
}

const ACTIONS = {
  hello: function () {
    return { v: 1, folder: FOLDER, files: list() };
  },
  list: function () {
    return { files: list() };
  },
  start: function (q) {
    if (!NAME.test(q.name)) throw new Error('bad file name');
    const r = UrlFetchApp.fetch(API + 'upload/drive/v3/files?uploadType=resumable', {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      payload: JSON.stringify({ name: q.name, parents: [folder().getId()], mimeType: 'application/octet-stream' }),
      headers: Object.assign(auth(), { 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(q.size) }),
      muteHttpExceptions: true,
    });
    if (r.getResponseCode() !== 200) throw new Error('Drive said ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
    return { session: header(r, 'location') };
  },
  part: function (q) {
    if (!/^https:\\/\\/www\\.googleapis\\.com\\/upload\\/drive\\/v3\\/files\\?/.test(String(q.session))) throw new Error('bad upload');
    const bytes = Utilities.base64Decode(q.data);
    const r = UrlFetchApp.fetch(q.session, {
      method: 'put',
      contentType: 'application/octet-stream',
      payload: bytes,
      headers: Object.assign(auth(), { 'Content-Range': 'bytes ' + q.start + '-' + (q.start + bytes.length - 1) + '/' + q.total }),
      muteHttpExceptions: true,
    });
    const c = r.getResponseCode();
    if (c === 308) return { done: false };
    if (c === 200 || c === 201) return { done: true, id: JSON.parse(r.getContentText()).id };
    throw new Error('Drive said ' + c + ': ' + r.getContentText().slice(0, 200));
  },
  // Keeps the newest copy of each day, for the last few days.
  tidy: function (q) {
    const keep = Math.max(1, Math.min(60, Number(q.days) || 7));
    const seen = {};
    let days = 0;
    let removed = 0;
    list().forEach(function (f) {
      if (seen[f.name] || days >= keep) {
        remove(f.id);
        removed++;
        return;
      }
      seen[f.name] = true;
      days++;
    });
    return { removed: removed, files: list() };
  },
  get: function (q) {
    const f = backup(q.id);
    const size = f.getSize();
    const start = Math.max(0, Number(q.start) || 0);
    const end = Math.min(size, start + Math.min(Number(q.len) || 4194304, 8388608)) - 1;
    const r = UrlFetchApp.fetch(API + 'drive/v3/files/' + f.getId() + '?alt=media', {
      headers: Object.assign(auth(), { Range: 'bytes=' + start + '-' + end }),
      muteHttpExceptions: true,
    });
    const c = r.getResponseCode();
    if (c !== 200 && c !== 206) throw new Error('Drive said ' + c);
    return { size: size, start: start, data: Utilities.base64Encode(r.getContent()) };
  },
};
`
}

// ---------- talking to the script ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(c, op, body = {}) {
  let r
  try {
    r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: c.key, op, ...body }), redirect: 'follow' })
  } catch {
    throw new DriveBackupError(
      'network',
      navigator.onLine === false ? "You're offline. It backs up when you're back online." : "Couldn't reach your Drive script. Check the link, and that its deployment has Who has access set to Anyone.",
    )
  }
  const text = await r.text()
  let j
  try {
    j = JSON.parse(text)
  } catch {
    if (/function not found|doPost/i.test(text)) throw new DriveBackupError('setup', "The script in that project isn't the Messages one. Paste the whole script again, then make a new deployment.")
    throw new DriveBackupError('setup', "Your Drive script didn't answer properly. Deploy it as a Web app with Who has access set to Anyone, and paste the new link.")
  }
  if (!j?.ok) {
    if (j?.error === 'wrong key')
      throw new DriveBackupError('key', 'That script was set up for a different device. Use "Copy link for another device" on the first one, or copy the script from here again and make a new deployment.')
    throw new DriveBackupError('drive', `Google Drive: ${j?.error || 'something went wrong.'}`)
  }
  return j
}

const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result).slice(String(fr.result).indexOf(',') + 1))
    fr.onerror = () => reject(fr.error)
    fr.readAsDataURL(blob)
  })
const base64ToBytes = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0))

export const backupFileName = (d = new Date()) => `messages-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.msgbackup`

export async function sayHello(c) {
  return call(c, 'hello')
}
export async function listDriveCopies(c = driveBackupConfig()) {
  return (await call(c, 'list')).files ?? []
}

async function retry(fn, tries = 3) {
  for (let k = 1; ; k++) {
    try {
      return await fn()
    } catch (err) {
      if (k >= tries || err?.kind === 'key' || err?.kind === 'setup') throw err
      await sleep(1500 * k)
    }
  }
}

// Sends one backup file. onStep(percent).
export async function uploadToDrive(c, blob, name, onStep) {
  const size = blob.size
  const { session } = await retry(() => call(c, 'start', { name, size }))
  if (!session) throw new DriveBackupError('drive', "Google Drive didn't start the upload.")
  let start = 0
  let id = null
  while (start < size) {
    const piece = blob.slice(start, start + PART)
    const data = await blobToBase64(piece)
    onStep?.(Math.round((start / size) * 100))
    const res = await retry(() => call(c, 'part', { session, start, total: size, data }))
    start += piece.size
    if (res.done) id = res.id
  }
  onStep?.(100)
  return id
}

export async function downloadFromDrive(c, file, onStep) {
  const parts = []
  let start = 0
  let size = file.size ?? Infinity
  while (start < size) {
    const r = await retry(() => call(c, 'get', { id: file.id, start, len: GET }))
    const bytes = base64ToBytes(r.data)
    size = r.size
    if (!bytes.length) break
    parts.push(bytes)
    start += bytes.length
    onStep?.(Math.round((start / size) * 100))
  }
  return new File(parts, file.name, { type: 'application/octet-stream' })
}

// ---------- the hook the app uses ----------
// core: { ready, dataVersion, hasData }
export function useDriveBackup({ ready, dataVersion, hasData }) {
  const [cfg, setCfg] = useState(driveBackupConfig)
  const [state, setState] = useState({ busy: false, step: '' })
  const running = useRef(null)
  const lastData = useRef(null)

  useEffect(() => {
    const on = () => setCfg(driveBackupConfig())
    window.addEventListener('drivebackup-change', on)
    window.addEventListener('storage', on)
    return () => {
      window.removeEventListener('drivebackup-change', on)
      window.removeEventListener('storage', on)
    }
  }, [])

  // Anything saved since the last copy went up means another is due.
  useEffect(() => {
    if (!ready) return
    if (lastData.current === null) {
      lastData.current = dataVersion
      return
    }
    if (dataVersion !== lastData.current) {
      lastData.current = dataVersion
      const c = driveBackupConfig()
      if (driveConnected(c) && !c.dirtyAt) saveDriveBackup({ dirtyAt: Date.now() })
    }
  }, [ready, dataVersion])

  const run = useCallback(async ({ quiet = false } = {}) => {
    if (running.current) return running.current
    const job = (async () => {
      const c = driveBackupConfig()
      if (!driveConnected(c)) return null
      // An empty app (a new phone) never writes over the backups in Drive.
      if (!hasData()) {
        setState({ busy: false, step: '', empty: true })
        return null
      }
      const started = Date.now()
      setState({ busy: true, step: 'Packing your backup…' })
      try {
        // Never with API keys; locked when you set a backup password.
        const b = await createBackup({ includeKeys: false, extra: { auto: true, drive: true }, lock: true })
        const name = backupFileName()
        setState({ busy: true, step: 'Sending to Google Drive…' })
        await uploadToDrive(c, b.blob, name, (pct) => setState({ busy: true, step: `Sending to Google Drive… ${pct}%` }))
        const t = await retry(() => call(c, 'tidy', { days: c.keepDays ?? 7 }))
        const now = driveBackupConfig()
        saveDriveBackup({
          last: { at: Date.now(), size: b.blob.size, name, locked: !!b.locked, counts: b.counts },
          files: (t.files ?? []).slice(0, 60),
          dirtyAt: (now.dirtyAt ?? 0) > started ? now.dirtyAt : 0,
          error: '',
          errorKind: '',
          errorAt: 0,
        })
        return true
      } catch (err) {
        saveDriveBackup({ error: err instanceof Error ? err.message : String(err), errorKind: err?.kind ?? 'other', errorAt: Date.now() })
        if (!quiet) throw err
        return null
      } finally {
        setState({ busy: false, step: '' })
        running.current = null
      }
    })()
    running.current = job
    return job
  }, [])

  // When it's due: something changed, and the last copy is older than you chose.
  useEffect(() => {
    if (!ready) return
    const due = () => {
      const c = driveBackupConfig()
      if (!driveConnected(c) || !c.dirtyAt) return false
      if (navigator.onLine === false) return false
      if (c.wifiOnly && navigator.connection?.type === 'cellular') return false
      // After a failure, wait a little before trying again.
      if (c.errorAt && Date.now() - c.errorAt < (c.errorKind === 'key' || c.errorKind === 'setup' ? 6 * 3600e3 : 10 * 60e3)) return false
      return Date.now() - (c.last?.at ?? 0) >= (c.every ?? 60) * 60e3
    }
    const tick = () => {
      if (document.visibilityState === 'visible' && due()) run({ quiet: true })
    }
    const first = window.setTimeout(tick, 20e3)
    const t = window.setInterval(tick, 60e3)
    const onHide = () => {
      if (document.visibilityState === 'hidden' && due()) run({ quiet: true })
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [ready])

  async function connect(text) {
    const link = parseDriveLink(text)
    if (!link) throw new DriveBackupError('setup', 'Paste the Web app link. It starts with https://script.google.com/ and ends in /exec.')
    const c = { url: link.url, key: link.key ?? setupKey() }
    setState({ busy: true, step: 'Checking the link…' })
    let hello
    try {
      hello = await call(c, 'hello')
    } finally {
      setState({ busy: false, step: '' })
    }
    saveDriveBackup({ ...c, connectedAt: Date.now(), files: hello.files ?? [], error: '', errorKind: '', errorAt: 0, dirtyAt: Date.now() })
    return hello
  }
  function disconnect() {
    saveDriveBackup({ url: '', key: '', files: [], last: null, dirtyAt: 0, error: '', errorKind: '', errorAt: 0 })
  }

  return {
    driveBackup: { ...cfg, connected: driveConnected(cfg), ...state },
    driveBackupNow: () => run(),
    driveBackupConnect: connect,
    driveBackupDisconnect: disconnect,
    driveBackupSet: (patch) => saveDriveBackup(patch),
  }
}
