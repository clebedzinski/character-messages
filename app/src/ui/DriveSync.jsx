// Settings → Backup & restore → Google Drive sync.
import { useState } from 'react'
import { useApp } from '../store.js'
import { restoreFromDrive } from '../sync.js'
import { describeCounts } from '../backup.js'
import { PasswordWindow } from './Backup.jsx'

function when(t) {
  if (!t) return 'never'
  const m = Math.round((Date.now() - t) / 60e3)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export function DriveSync({ Toggle }) {
  const app = useApp()
  const d = app.settings.drive ?? {}
  const sync = app.sync
  const [clientId, setClientId] = useState(d.clientId ?? '')
  const [restoring, setRestoring] = useState('')
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(null)
  const set = (p) => app.updateSettings({ drive: { ...(app.settings.drive ?? {}), ...p } })
  const busy = sync.busy || !!restoring

  async function restore(password) {
    if (!password && !window.confirm('Replace everything on this device with the copy in Google Drive? Chats that are only on this device will be lost.')) return
    setError('')
    try {
      if (!sync.signedIn && !(await app.syncConnect())) return
      const counts = await restoreFromDrive(setRestoring, password)
      setAsking(null)
      setRestoring(`Restored ${describeCounts(counts)}. Reloading…`)
      window.setTimeout(() => location.reload(), 400)
    } catch (err) {
      setRestoring('')
      if (err?.kind === 'locked') return setAsking({ kind: 'restore', error: password ? err.message : '' })
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  async function unlock(pw) {
    if (asking?.kind === 'restore') return restore(pw)
    const r = await app.syncUnlock(pw)
    if (r) {
      setAsking(null)
      app.refreshBackupLock?.()
    } else setAsking({ kind: 'sync', error: "That password doesn't open the copy in Google Drive." })
  }

  if (!d.enabled)
    return (
      <div className="drive-sync" data-testid="drive-sync">
        <h3>Sync between devices (Google Drive, advanced)</h3>
        <p className="hint">
          Keeps your chats, characters, pictures and voice notes in a private folder in your own Google Drive, so your other phone or computer stays up to date. Only this app can see
          that folder, and it can't see anything else in your Drive. API keys stay on each device.
        </p>
        <label className="field">
          Google client ID
          <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="….apps.googleusercontent.com" autoComplete="off" spellCheck={false} data-testid="drive-client-id" />
        </label>
        <details className="drive-help">
          <summary>How to get a client ID (free, about 5 minutes)</summary>
          <ol>
            <li>
              Open <b>console.cloud.google.com</b> and create a project (any name).
            </li>
            <li>
              APIs &amp; Services → Library → turn on <b>Google Drive API</b>.
            </li>
            <li>
              Google Auth Platform (OAuth consent screen): choose <b>External</b>, and add your own Google address as a <b>test user</b>.
            </li>
            <li>
              Clients → Create client → <b>Web application</b>. Under <i>Authorized JavaScript origins</i> add <code>{location.origin}</code>
            </li>
            <li>Copy the client ID (it ends in .apps.googleusercontent.com) and paste it above. Use the same one on every device.</li>
          </ol>
        </details>
        {(sync.error || error) && <p className="hint bad-text" data-testid="drive-error">{sync.error || error}</p>}
        <button type="button" className="primary" disabled={!clientId.trim() || busy} onClick={() => app.syncConnect(clientId)} data-testid="drive-connect">
          {sync.busy ? sync.step || 'Connecting…' : 'Connect Google Drive'}
        </button>
      </div>
    )

  const remote = d.lastSent?.counts
  return (
    <div className="drive-sync" data-testid="drive-sync">
      <h3>Sync between devices (Google Drive, advanced)</h3>
      <p className={`drive-status ${sync.error || error ? 'bad-text' : ''}`} data-testid="drive-status">
        {restoring ||
          (sync.busy
            ? sync.step
            : sync.error || error
              ? sync.error || error
              : `✓ Synced ${when(d.lastSyncAt)}${d.lastFrom ? ` · last changes from ${d.lastFrom}` : ''}`)}
      </p>
      {!sync.busy && !restoring && remote && describeCounts(remote) && <p className="hint">In Drive: {describeCounts(remote)}</p>}
      {sync.errorKind === 'locked' && !sync.busy && (
        <button type="button" className="chip" onClick={() => setAsking({ kind: 'sync', error: '' })} data-testid="drive-unlock">
          🔒 Type the backup password
        </button>
      )}
      {asking && (
        <PasswordWindow
          title="The copy in Drive is locked"
          text="It was locked with a backup password on another device. Type it once and this device uses it too."
          error={asking.error}
          busy={sync.busy || !!restoring}
          onClose={() => setAsking(null)}
          onSubmit={unlock}
        />
      )}
      {!sync.signedIn && !sync.busy && <p className="hint">Google sign-ins last an hour. Sync now signs you in again.</p>}
      <div className="model-tools">
        <button type="button" className="primary" disabled={busy} onClick={() => (sync.signedIn ? app.syncNow() : app.syncConnect())} data-testid="drive-sync-now">
          {sync.busy ? 'Syncing…' : 'Sync now'}
        </button>
        <button type="button" className="text-action" disabled={busy} onClick={restore} data-testid="drive-restore">
          Restore everything from Drive
        </button>
        <button type="button" className="text-action danger-text" disabled={busy} onClick={app.syncDisconnect} data-testid="drive-disconnect">
          Disconnect
        </button>
      </div>
      <Toggle
        label="Sync automatically"
        hint="When the app opens, every few minutes while it's open, and when you leave it. Changes made on two devices at once: the newest one wins."
        checked={d.auto !== false}
        onChange={(v) => set({ auto: v })}
        testId="toggle-drive-auto"
      />
      <label className="field">
        This device's name
        <input value={d.deviceName ?? ''} onChange={(e) => set({ deviceName: e.target.value.slice(0, 40) })} data-testid="drive-device-name" />
      </label>
    </div>
  )
}
