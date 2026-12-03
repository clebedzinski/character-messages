// Settings → Backup & restore, plus the gentle reminder on the conversation list.
import { useRef, useState } from 'react'
import { useApp } from '../store.js'
import { createBackup, saveBlob, canShareFile, shareFile, readBackup, restoreBackup, describeCounts, backupDue } from '../backup.js'
import { Floating } from './Floating.jsx'

function ago(ts) {
  if (!ts) return 'never'
  const days = Math.floor((Date.now() - ts) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  return `${days} days ago`
}

export function BackupSection() {
  const app = useApp()
  const s = app.settings
  const [busy, setBusy] = useState('')
  const [made, setMade] = useState(null)
  const [pending, setPending] = useState(null)
  const [error, setError] = useState('')
  const fileRef = useRef(null)

  async function backUp() {
    setBusy('Packing everything up…')
    setError('')
    try {
      const b = await createBackup({ includeKeys: !!s.backupIncludesKeys })
      app.updateSettings({ lastBackupAt: Date.now(), backupSnoozeUntil: 0 })
      setMade(b)
      if (!canShareFile(b.blob, b.name)) saveBlob(b.blob, b.name)
    } catch (e) {
      setError(`Backup failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  async function pick(file) {
    if (!file) return
    setError('')
    try {
      setPending({ ...(await readBackup(file)), fileName: file.name })
    } catch (e) {
      setError(e.message)
    }
  }

  async function restore(mode) {
    const p = pending
    setPending(null)
    setBusy(mode === 'replace' ? 'Restoring your backup…' : 'Adding the backup to this phone…')
    try {
      await restoreBackup(p, mode)
      window.setTimeout(() => location.reload(), 300)
    } catch (e) {
      setBusy('')
      setError(`Restore failed: ${e.message}`)
    }
  }

  return (
    <>
      <p className="hint" data-keywords="backup export save restore transfer phone">
        Everything lives only on this phone. A backup is one file with every chat, character, memory, photo and setting. Keep it in Drive or send it to your new phone.
      </p>
      <div className="backup-card" data-testid="backup-card">
        <div>
          <b>Last backup</b>
          <span data-testid="last-backup">{ago(s.lastBackupAt)}</span>
        </div>
        <button type="button" className="primary-btn" disabled={!!busy} onClick={backUp} data-testid="backup-now">
          Back up now
        </button>
      </div>
      {made && (
        <div className="backup-made" data-testid="backup-made">
          <span>
            ✅ {made.name} · {(made.blob.size / 1024 / 1024).toFixed(1)} MB
            <small>{describeCounts(made.counts)}</small>
          </span>
          <span className="backup-actions">
            {canShareFile(made.blob, made.name) && (
              <button type="button" className="chip" onClick={() => shareFile(made.blob, made.name).catch(() => {})}>
                Share / save to Drive
              </button>
            )}
            <button type="button" className="chip" onClick={() => saveBlob(made.blob, made.name)}>
              Download
            </button>
          </span>
        </div>
      )}
      <label className="toggle-row">
        <span className="toggle-copy">
          <span>Include API keys</span>
          <small>Off keeps your keys out of the file, so it is safe to store anywhere. Turn on only if the file stays private.</small>
        </span>
        <input type="checkbox" className="switch" checked={!!s.backupIncludesKeys} onChange={(e) => app.updateSettings({ backupIncludesKeys: e.target.checked })} />
      </label>
      <label className="field" data-keywords="remind nudge">
        Remind me to back up
        <select value={s.backupReminder ?? 'biweekly'} onChange={(e) => app.updateSettings({ backupReminder: e.target.value })}>
          <option value="weekly">Every week</option>
          <option value="biweekly">Every 2 weeks</option>
          <option value="monthly">Every month</option>
          <option value="off">Never</option>
        </select>
      </label>
      <button type="button" disabled={!!busy} onClick={() => fileRef.current?.click()} data-testid="restore-btn">
        Restore from a backup…
      </button>
      <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} data-testid="restore-input" />
      {busy && <p className="hint" data-testid="backup-busy">{busy}</p>}
      {error && <p className="bad-text">{error}</p>}
      {pending && (
        <Floating
          title="Restore this backup?"
          onClose={() => setPending(null)}
          testId="restore-confirm"
          footer={
            <>
              <button type="button" className="btn" onClick={() => setPending(null)}>
                Cancel
              </button>
              <button type="button" className="btn" onClick={() => restore('merge')} data-testid="restore-merge">
                Merge
              </button>
              <button type="button" className="btn danger" onClick={() => restore('replace')} data-testid="restore-replace">
                Replace
              </button>
            </>
          }
        >
          <div className="float-text">
            <p>
              <b>{pending.fileName}</b>
              <br />
              made {new Date(pending.manifest.createdAt).toLocaleString()}
            </p>
            <p>{describeCounts(pending.manifest.counts)}</p>
            <p>{pending.manifest.includesKeys ? 'Includes API keys.' : 'No API keys inside; the keys on this phone stay.'}</p>
            <p className="hint">Replace swaps everything on this phone for the backup. Merge keeps what is here and adds what is missing.</p>
          </div>
        </Floating>
      )}
    </>
  )
}

// A slim nudge at the top of the conversation list when a backup is overdue.
export function BackupReminder() {
  const app = useApp()
  const due = backupDue(app.settings)
  const hasChats = app.messages.some((m) => m.sender === 'user')
  if (!due || !hasChats) return null
  return (
    <div className="backup-nudge" data-testid="backup-nudge">
      <span>{due.never ? 'You have never backed up your chats.' : `Last backup was ${due.days} days ago.`}</span>
      <button type="button" className="text-action" onClick={() => {
          try {
            sessionStorage.setItem('settings-jump', 'set-backup')
          } catch {}
          app.go({ name: 'settings' })
        }}>
        Back up
      </button>
      <button type="button" className="text-action dim" aria-label="Remind me later" onClick={() => app.updateSettings({ backupSnoozeUntil: Date.now() + 3 * 86_400_000 })}>
        Later
      </button>
    </div>
  )
}
