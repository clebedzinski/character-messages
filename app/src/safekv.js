// A tiny key-value store in its own database, apart from the chats: the
// automatic backup copy, the backup folder, and the backup password's key
// live here. It is never put into backups or synced.
const SAFE_DB = 'messages-safety-v1'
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
export const kvGet = (k) => kv('readonly', (s) => s.get(k)).catch(() => undefined)
export const kvSet = (k, v) => kv('readwrite', (s) => s.put(v, k))
export const kvDel = (k) => kv('readwrite', (s) => s.delete(k)).catch(() => {})
export const SAFE_DB_NAME = SAFE_DB
