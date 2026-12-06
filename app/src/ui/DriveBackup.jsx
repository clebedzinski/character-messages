// Settings → Backup & restore → Back up to Google Drive (the easy way: a
// script you paste once into script.google.com, see drivebackup.js).
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { restoreFile } from '../autobackup.js'
import { describeCounts } from '../backup.js'
import { DRIVE_EVERY, DRIVE_KEEP, SCRIPT_START, deviceLink, downloadFromDrive, driveBackupConfig, driveScript, listDriveCopies, setupKey } from '../drivebackup.js'
import { Floating } from './Floating.jsx'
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
const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
const dayOf = (name) => {
  const m = /(\d{4})-(\d{2})-(\d{2})/.exec(name ?? '')
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : name
}

async function copy(app, text, done) {
  try {
    await navigator.clipboard.writeText(text)
    app.showToast(done)
    return true
  } catch {
    app.showToast("Couldn't copy here. Use See the script and select it instead.", 4000)
    return false
  }
}

export function DriveBackup({ Toggle }) {
  const app = useApp()
  const d = app.driveBackup ?? {}
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [restoring, setRestoring] = useState(false)
  const [script, setScript] = useState('')
  useEffect(() => {
    if (!d.connected) setScript(driveScript(setupKey()))
  }, [d.connected])

  async function connect() {
    setError('')
    try {
      await app.driveBackupConnect(link)
      setLink('')
      app.showToast('Connected to your Google Drive')
      app.driveBackupNow().catch((err) => setError(err.message))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  if (!d.connected)
    return (
      <div className="drive-sync drive-backup" id="set-drive-backup" data-testid="drive-backup">
        <h3>Back up to Google Drive</h3>
        <p className="hint">
          Your backups go to a <b>Messages backups</b> folder in your own Google Drive, by themselves. Set it up once (about 2 minutes, easiest on a computer) and it keeps
          going: no signing in again, ever. API keys are never sent.
        </p>
        <ol className="dbk-steps">
          <li>
            <span>
              <b>Copy the script.</b> It has a secret key made for you, so only you can reach the folder through it.
            </span>
            <span className="dbk-row">
              <button type="button" className="chip" onClick={() => copy(app, script, 'Script copied')} data-testid="dbk-copy">
                📋 Copy the script
              </button>
              {typeof navigator.share === 'function' && (
                <button type="button" className="chip" onClick={() => navigator.share({ title: 'Messages backup script', text: script }).catch(() => {})} data-testid="dbk-share">
                  📤 Send it to your computer
                </button>
              )}
            </span>
          </li>
          <li>
            <span>
              <b>Open Google Apps Script</b>, select everything in the new project and paste the script over it. Then press 💾 Save.
            </span>
            <span className="dbk-row">
              <a className="chip" href={SCRIPT_START} target="_blank" rel="noopener noreferrer" data-testid="dbk-open">
                ↗ Open script.new
              </a>
            </span>
          </li>
          <li>
            <span>
              <b>Deploy it:</b> Deploy → New deployment → ⚙️ Select type → <b>Web app</b>. Set <i>Execute as</i> to <b>Me</b> and <i>Who has access</i> to <b>Anyone</b>, then Deploy →
              Authorize access and pick your Google account. Google says it hasn't verified the app because it's your own script: tap <i>Advanced</i> → <i>Go to…</i> → <i>Allow</i>.
            </span>
          </li>
          <li>
            <span>
              <b>Paste the Web app link</b> it shows you (it ends in /exec):
            </span>
            <span className="dbk-row">
              <input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://script.google.com/macros/s/…/exec"
                autoComplete="off"
                spellCheck={false}
                data-testid="dbk-link"
              />
              <button type="button" className="primary" disabled={!link.trim() || d.busy} onClick={connect} data-testid="dbk-connect">
                {d.busy ? 'Checking…' : 'Connect'}
              </button>
            </span>
          </li>
        </ol>
        {error && (
          <p className="hint bad-text" data-testid="dbk-error">
            {error}
          </p>
        )}
        <p className="hint">Set up on another phone or computer already? Paste the link from its <i>Copy link for another device</i> instead, and skip the rest.</p>
        <details className="drive-help">
          <summary>See the script</summary>
          <pre className="dbk-script" data-testid="dbk-script">
            {script}
          </pre>
        </details>
      </div>
    )

  const files = d.files ?? []
  const status = d.busy
    ? d.step
    : d.error
      ? d.error
      : d.last
        ? `✓ Backed up ${when(d.last.at)} · ${mb(d.last.size)}${d.last.locked ? ' · 🔒 locked' : ''}`
        : d.empty
          ? 'Connected. Nothing on this device to back up yet: Restore from Drive brings your chats here.'
          : 'Connected. The first backup goes up in a moment.'
  return (
    <div className="drive-sync drive-backup" id="set-drive-backup" data-testid="drive-backup">
      <h3>Back up to Google Drive</h3>
      <p className={`drive-status ${d.error && !d.busy ? 'bad-text' : ''}`} data-testid="dbk-status">
        {status}
      </p>
      <p className="hint" data-testid="dbk-where">
        In your Drive: the <b>Messages backups</b> folder{files.length ? ` · ${files.length} ${files.length === 1 ? 'copy' : 'copies'}, one per day` : ''}. It backs up by itself
        when something changed{d.wifiOnly ? ', on Wi-Fi' : ''}.
      </p>
      <div className="model-tools">
        <button type="button" className="primary" disabled={d.busy} onClick={() => app.driveBackupNow().catch(() => {})} data-testid="dbk-now">
          {d.busy ? 'Backing up…' : 'Back up now'}
        </button>
        <button type="button" className="text-action" disabled={d.busy} onClick={() => setRestoring(true)} data-testid="dbk-restore">
          Restore from Drive
        </button>
        <button type="button" className="text-action" onClick={() => copy(app, deviceLink(driveBackupConfig()), 'Link copied. Paste it on your other device.')} data-testid="dbk-device-link">
          Copy link for another device
        </button>
        <button
          type="button"
          className="text-action danger-text"
          disabled={d.busy}
          onClick={() => window.confirm('Stop backing up to Google Drive on this device? The backups already in Drive stay there.') && app.driveBackupDisconnect()}
          data-testid="dbk-disconnect"
        >
          Disconnect
        </button>
      </div>
      <label className="field">
        How often
        <select value={d.every ?? 60} onChange={(e) => app.driveBackupSet({ every: Number(e.target.value) })} data-testid="dbk-every">
          {DRIVE_EVERY.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Keep
        <select value={d.keepDays ?? 7} onChange={(e) => app.driveBackupSet({ keepDays: Number(e.target.value) })} data-testid="dbk-keep">
          {DRIVE_KEEP.map((n) => (
            <option key={n} value={n}>
              The last {n} days
            </option>
          ))}
        </select>
      </label>
      <Toggle
        label="Only on Wi-Fi"
        hint={`Backups with pictures can be big${d.last ? ` (the last one was ${mb(d.last.size)})` : ''}. Skips mobile data, on phones that say which one they're using.`}
        checked={!!d.wifiOnly}
        onChange={(v) => app.driveBackupSet({ wifiOnly: v })}
        testId="dbk-wifi"
      />
      {restoring && <RestoreFromDrive onClose={() => setRestoring(false)} />}
    </div>
  )
}

function RestoreFromDrive({ onClose }) {
  const app = useApp()
  const [files, setFiles] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [asking, setAsking] = useState(null)
  useEffect(() => {
    listDriveCopies()
      .then(setFiles)
      .catch((err) => setError(err.message))
  }, [])
  async function restore(file, password, got) {
    if (!got && !password && !window.confirm(`Replace everything on this device with the backup from ${dayOf(file.name)}? Chats that are only on this device will be lost.`)) return
    setError('')
    let blob = got
    try {
      if (!blob) {
        setBusy('Fetching it from Drive…')
        blob = await downloadFromDrive(driveBackupConfig(), file, (pct) => setBusy(`Fetching it from Drive… ${pct}%`))
      }
      setBusy('Restoring…')
      const manifest = await restoreFile(blob, password)
      setAsking(null)
      setBusy(`Restored ${describeCounts(manifest?.counts ?? {}) || 'everything'}. Reloading…`)
      window.setTimeout(() => location.reload(), 400)
    } catch (err) {
      setBusy('')
      if (err?.code) return setAsking({ file, blob, error: password ? err.message : '' })
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  return (
    <Floating
      title="Restore from Google Drive"
      onClose={onClose}
      testId="dbk-restore-window"
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <p className="hint">Pick a day. Everything on this device is replaced with that backup.</p>
      {busy && <p data-testid="dbk-restore-busy">{busy}</p>}
      {error && (
        <p className="hint bad-text" data-testid="dbk-restore-error">
          {error}
        </p>
      )}
      {!files && !error && <p className="hint">Looking in your Drive…</p>}
      {files?.length === 0 && <p className="hint">No backups in the Messages backups folder yet.</p>}
      <div className="dbk-list" data-testid="dbk-list">
        {(files ?? []).map((f) => (
          <button key={f.id} type="button" className="dbk-copy-row" disabled={!!busy} onClick={() => restore(f)} data-testid="dbk-copy-row">
            <b>{dayOf(f.name)}</b>
            <small>
              {mb(f.size)} · saved {when(f.at)}
            </small>
          </button>
        ))}
      </div>
      {asking && (
        <PasswordWindow
          title="This backup is locked"
          text="It was locked with a backup password. Type it once and this device uses it too."
          error={asking.error}
          busy={!!busy}
          onClose={() => setAsking(null)}
          onSubmit={(pw) => restore(asking.file, pw, asking.blob)}
        />
      )}
    </Floating>
  )
}
