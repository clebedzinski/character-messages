// Settings → Storage: how much room the app takes, what takes it, a few safe
// clean-ups, and asking the browser to never clear your data on its own.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { getDb } from '../main.js'
import { Confirm } from './Floating.jsx'

const STORE_LABELS = {
  messages: ['💬', 'Messages'],
  images: ['🖼', 'Pictures'],
  avatarBlobs: ['🙂', 'Profile photos'],
  audio: ['🎤', 'Voice notes and audio'],
  characters: ['👥', 'Contacts'],
  conversations: ['🗂', 'Chats'],
  meta: ['⚙️', 'App data'],
}

export function formatBytes(n) {
  if (n == null || !Number.isFinite(n)) return '—'
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

// Rough size of a stored record: blobs by their size, text by its length.
export function sizeOf(v, depth = 0) {
  if (v == null || depth > 8) return 0
  if (typeof Blob !== 'undefined' && v instanceof Blob) return v.size
  if (v instanceof ArrayBuffer) return v.byteLength
  if (ArrayBuffer.isView(v)) return v.byteLength
  if (typeof v === 'string') return v.length
  if (typeof v === 'number') return 8
  if (typeof v === 'boolean') return 4
  if (Array.isArray(v)) return v.reduce((n, x) => n + sizeOf(x, depth + 1), 0)
  if (typeof v === 'object') return Object.entries(v).reduce((n, [k, x]) => n + k.length + sizeOf(x, depth + 1), 0)
  return 0
}

function cacheLabel(name) {
  if (/^messages-shell/.test(name)) return ['📦', 'The app itself', false]
  if (/avatar/i.test(name)) return ['🌐', 'Profile photos from the web', true]
  if (/webllm|mlc|transformers|onnx|model/i.test(name)) return ['🧠', 'On-device AI model', true]
  if (name === 'share-inbox') return ['📥', 'Things shared to the app', true]
  return ['🗃', name, true]
}

export function StorageManager() {
  const app = useApp()
  const [est, setEst] = useState(null)
  const [persisted, setPersisted] = useState(null)
  const [stores, setStores] = useState(null)
  const [cacheList, setCacheList] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(null)

  async function refreshEstimate() {
    try {
      setEst((await navigator.storage?.estimate?.()) ?? null)
    } catch {
      setEst(null)
    }
    try {
      setPersisted((await navigator.storage?.persisted?.()) ?? null)
    } catch {
      setPersisted(null)
    }
  }
  useEffect(() => {
    refreshEstimate()
  }, [])

  async function measure() {
    setBusy(true)
    try {
      const db = await getDb()
      const out = []
      for (const name of Object.keys(STORE_LABELS)) {
        if (!db.objectStoreNames.contains(name)) continue
        const all = await db.getAll(name)
        const extra = name === 'audio' ? { cached: all.filter((a) => !a.keep).length, cachedSize: all.filter((a) => !a.keep).reduce((n, a) => n + sizeOf(a), 0) } : {}
        out.push({ name, count: all.length, size: all.reduce((n, r) => n + sizeOf(r), 0), ...extra })
      }
      out.sort((a, b) => b.size - a.size)
      setStores(out)
      const list = []
      if (typeof caches !== 'undefined') {
        for (const key of await caches.keys()) {
          const cache = await caches.open(key)
          const reqs = await cache.keys()
          let size = 0
          for (const r of reqs.slice(0, 400)) {
            const res = await cache.match(r)
            size += Number(res?.headers.get('content-length') ?? 0)
          }
          list.push({ key, count: reqs.length, size })
        }
      }
      list.sort((a, b) => b.size - a.size)
      setCacheList(list.filter((c) => c.count > 0))
    } catch (err) {
      app.showToast?.(`Couldn't measure storage: ${err.message}`)
    } finally {
      setBusy(false)
      refreshEstimate()
    }
  }

  async function clearSpokenAudio() {
    const db = await getDb()
    const all = (await db.getAll('audio')).filter((a) => !a.keep)
    for (const a of all) await db.delete('audio', a.id)
    app.showToast?.(`Cleared ${all.length} saved read-alouds`)
    measure()
  }
  async function clearCache(key) {
    await caches.delete(key)
    app.showToast?.('Cleared')
    measure()
  }
  function clearSmallCaches() {
    let n = 0
    try {
      for (const k of ['weather-cache-v1', 'gif-cache', 'gif-cache-v1']) {
        if (localStorage.getItem(k) != null) n++
        localStorage.removeItem(k)
      }
    } catch {
      /* nothing to clear */
    }
    app.showToast?.(n ? 'Cleared the weather and lookup caches' : 'Nothing to clear')
  }
  async function persist() {
    try {
      const ok = await navigator.storage?.persist?.()
      setPersisted(!!ok)
      app.showToast?.(ok ? 'Your data is now kept safe' : "The browser said no. Installing the app to your home screen usually helps.")
    } catch {
      app.showToast?.("This browser can't do that")
    }
  }

  const pct = est?.quota ? Math.min(100, (est.usage / est.quota) * 100) : null
  const total = stores?.reduce((n, s) => n + s.size, 0) ?? 0
  const audio = stores?.find((s) => s.name === 'audio')
  return (
    <div className="storage" data-testid="storage-manager">
      <div className="storage-meter">
        <div className="storage-bar" aria-hidden="true">
          <i style={{ width: `${pct ?? 0}%` }} />
        </div>
        <p data-testid="storage-usage">
          {est ? (
            <>
              Using <b>{formatBytes(est.usage)}</b> of {formatBytes(est.quota)} available{pct != null && pct >= 0.1 ? ` (${pct.toFixed(pct < 10 ? 1 : 0)}%)` : ''}
            </>
          ) : (
            "This browser doesn't say how much room the app uses."
          )}
        </p>
      </div>
      <div className="toggle-row">
        <span className="toggle-copy">
          <span>Keep my data safe</span>
          <small>{persisted ? 'On: the browser won’t clear your chats to free up space.' : 'When the device runs low on space, the browser may clear site data. Ask it not to.'}</small>
        </span>
        <button type="button" className="chip" onClick={persist} disabled={!!persisted} data-testid="storage-persist">
          {persisted ? '✓ Kept safe' : 'Keep safe'}
        </button>
      </div>
      <button type="button" className="key-panel-btn" onClick={measure} disabled={busy} data-testid="storage-measure">
        {busy ? 'Measuring…' : stores ? 'Measure again' : '📏 See what takes up room'}
      </button>
      {stores && (
        <ul className="storage-list" data-testid="storage-list">
          {stores.map((s) => (
            <li key={s.name}>
              <span>{STORE_LABELS[s.name][0]}</span>
              <span className="storage-name">
                {STORE_LABELS[s.name][1]}
                <small>{s.count.toLocaleString()} saved</small>
              </span>
              <span className="storage-size">{formatBytes(s.size)}</span>
              <i className="storage-share" style={{ width: `${total ? Math.max(2, (s.size / total) * 100) : 0}%` }} aria-hidden="true" />
            </li>
          ))}
          {(cacheList ?? []).map((c) => {
            const [icon, label, clearable] = cacheLabel(c.key)
            return (
              <li key={c.key}>
                <span>{icon}</span>
                <span className="storage-name">
                  {label}
                  <small>{c.count.toLocaleString()} files</small>
                </span>
                <span className="storage-size">{c.size ? formatBytes(c.size) : '—'}</span>
                {clearable && (
                  <button type="button" className="text-action" onClick={() => setConfirm({ key: c.key, label })}>
                    Clear
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="storage-actions">
        {audio?.cached > 0 && (
          <button type="button" className="chip" onClick={clearSpokenAudio} data-testid="storage-clear-audio">
            Clear saved read-alouds ({formatBytes(audio.cachedSize)})
          </button>
        )}
        <button type="button" className="chip" onClick={clearSmallCaches} data-testid="storage-clear-small">
          Clear weather and lookup caches
        </button>
        <button type="button" className="chip" onClick={() => app.go({ name: 'gallery' })}>
          Review pictures in Photos
        </button>
      </div>
      <p className="hint">Voice notes, pictures and chats are never cleared here. Read-alouds and web profile photos come back the next time they're needed.</p>
      {confirm && (
        <Confirm
          title={`Clear ${confirm.label.toLowerCase()}?`}
          text={/AI model/.test(confirm.label) ? 'The model will download again the next time you use private mode.' : 'It comes back the next time it’s needed.'}
          confirmLabel="Clear"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const k = confirm.key
            setConfirm(null)
            clearCache(k)
          }}
        />
      )}
    </div>
  )
}
