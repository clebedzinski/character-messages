// What this browser can actually do for a local backup.
// Android Chrome and installed PWAs often expose showDirectoryPicker and
// still cannot use the desktop folder picker. navigator.storage.persist()
// also returns false there even while IndexedDB works. Neither of those
// may pause or block the automatic copy.

export function fileSystemAccessWorks(nav) {
  const n = nav ?? (typeof globalThis !== 'undefined' ? globalThis.navigator : undefined)
  if (!n || typeof n.showDirectoryPicker !== 'function') return false
  const ua = `${n.userAgent || ''} ${n.userAgentData?.platform || ''}`
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return false
  if (n.userAgentData?.mobile) return false
  return true
}

// persist() is a hint. A false answer must not be treated as "storage denied".
export function persistIsOptional(result) {
  return result !== true
}

const LATEST = 'messages-autobackup.msgbackup'

export async function snapshotToOpfs(blob, rootGetter) {
  const getRoot = rootGetter ?? (typeof navigator !== 'undefined' ? navigator.storage?.getDirectory?.bind(navigator.storage) : null)
  if (!getRoot || !blob) return false
  const root = await getRoot()
  const dir = await root.getDirectoryHandle('messages-backups', { create: true })
  const fh = await dir.getFileHandle(LATEST, { create: true })
  const w = await fh.createWritable()
  await w.write(blob)
  await w.close()
  const day = new Date().toISOString().slice(0, 10)
  const daily = await dir.getFileHandle(`messages-auto-${day}.msgbackup`, { create: true })
  const exists = await daily.getFile().then((f) => f.size > 0).catch(() => false)
  if (!exists) {
    const dw = await daily.createWritable()
    await dw.write(blob)
    await dw.close()
  }
  return true
}

export async function readOpfsBackup(rootGetter) {
  const getRoot = rootGetter ?? (typeof navigator !== 'undefined' ? navigator.storage?.getDirectory?.bind(navigator.storage) : null)
  if (!getRoot) return null
  try {
    const root = await getRoot()
    const dir = await root.getDirectoryHandle('messages-backups')
    const fh = await dir.getFileHandle(LATEST)
    const file = await fh.getFile()
    if (!file?.size) return null
    return { blob: file, at: file.lastModified, from: 'opfs' }
  } catch {
    return null
  }
}
