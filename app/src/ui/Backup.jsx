// Settings → Backup & restore, plus the gentle reminder on the conversation list.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { createBackup, saveBlob, canShareFile, shareFile, readBackup, restoreBackup, describeCounts, backupDue } from '../backup.js'
import { Floating } from './Floating.jsx'
import { canPickFolder, restoreFile } from '../autobackup.js'
import { setBackupPassword, clearBackupPassword } from '../vault.js'
import { isOwnMessage } from '../main.js'

function minsAgo(ts) {
  if (!ts) return 'not yet'
  const m = Math.round((Date.now() - ts) / 60e3)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

// Automatic backups every 10 minutes: inside the app, and to a folder on the phone.
function AutoBackupCard() {
  const app = useApp()
  const a = app.autoBackup ?? {}
  const on = app.settings.autoBackup !== false
  const [, tick] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30e3)
    return () => window.clearInterval(t)
  }, [])
  return (
    <div className="auto-backup" data-testid="auto-backup">
      <label className="toggle-row">
        <span className="toggle-copy">
          <span>Back up automatically</span>
          <small>Every 10 minutes while the app is open, when something changed, and when you leave it. If the app ever opens with your chats gone, the newest backup comes straight back.</small>
        </span>
        <input type="checkbox" className="switch" checked={on} onChange={(e) => app.updateSettings({ autoBackup: e.target.checked })} data-testid="toggle-auto-backup" />
      </label>
      <div className="auto-backup-status">
        <span data-testid="auto-backup-last">
          {a.busy ? 'Backing up…' : `Last automatic backup: ${minsAgo(a.last?.at)}`}
          {a.last?.size ? ` · ${a.last.size < 1048576 ? `${Math.max(1, Math.round(a.last.size / 1024))} KB` : `${(a.last.size / 1048576).toFixed(1)} MB`}` : ''}
        </span>
        <button type="button" className="text-action" disabled={a.busy} onClick={() => app.autoBackupNow()} data-testid="auto-backup-now">
          Back up now
        </button>
      </div>
      {canPickFolder() ? (
        <div className="auto-backup-folder">
          {a.folder ? (
            <>
              <span>
                📁 Also saved to <b data-testid="auto-backup-folder">{a.folder.name}</b> on this phone
                <small>A copy that survives clearing the browser or uninstalling the app: {`messages-autobackup.msgbackup`}, plus one per day for the last 3 days. One file each, which only Messages opens, so none of your pictures show up in the phone&apos;s gallery.</small>
              </span>
              {a.needsAccess && (
                <button type="button" className="chip" onClick={() => app.allowBackupFolder()} data-testid="auto-backup-allow">
                  Allow again
                </button>
              )}
              <button type="button" className="text-action" onClick={() => app.pickBackupFolder()}>
                Change
              </button>
              <button type="button" className="text-action dim" onClick={() => app.forgetBackupFolder()}>
                Stop
              </button>
            </>
          ) : (
            <>
              <span>
                Pick a folder on your phone (Documents works) and every backup is saved there too, outside the browser.
              </span>
              <button type="button" className="chip" onClick={() => app.pickBackupFolder()} data-testid="auto-backup-pick">
                📁 Pick a folder
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="auto-backup-folder" data-testid="phone-backup">
          <span>
            Automatic copies stay in this app and in the browser&apos;s private files. That does not need a storage permission, and it keeps going even when the phone will not grant one.
          </span>
          <button
            type="button"
            className="chip"
            data-testid="phone-backup-save"
            onClick={async () => {
              const b = await createBackup({ includeKeys: !!app.settings.backupIncludesKeys, lock: true })
              saveBlob(b.blob, b.name)
              app.showToast('Backup file saved')
            }}
          >
            Save a backup file
          </button>
          {canShareFile(new Blob(['x']), 'messages.msgbackup') && (
            <button
              type="button"
              className="chip"
              data-testid="phone-backup-share"
              onClick={async () => {
                const b = await createBackup({ includeKeys: !!app.settings.backupIncludesKeys, lock: true })
                await shareFile(b.blob, b.name)
              }}
            >
              Share backup
            </button>
          )}
        </div>
      )}
      {a.error && <p className="bad-text">{a.error}</p>}
    </div>
  )
}

// Asks for the password of a locked backup.
export function PasswordWindow({ title = 'This backup is locked', text = 'Type the password it was locked with.', error = '', busy = false, onSubmit, onClose }) {
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  return (
    <Floating
      title={title}
      onClose={onClose}
      testId="backup-password"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={!pw || busy} onClick={() => onSubmit(pw)} data-testid="backup-password-ok">
            {busy ? 'Opening…' : 'Unlock'}
          </button>
        </>
      }
    >
      <form
        className="float-text"
        onSubmit={(e) => {
          e.preventDefault()
          if (pw && !busy) onSubmit(pw)
        }}
      >
        <p>🔒 {text}</p>
        <label className="field">
          Password
          <input type={show ? 'text' : 'password'} value={pw} autoFocus autoComplete="current-password" onChange={(e) => setPw(e.target.value)} data-testid="backup-password-input" />
        </label>
        <label className="check-row">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password
        </label>
        {error && <p className="bad-text" data-testid="backup-password-error">{error}</p>}
      </form>
    </Floating>
  )
}

// Settings → Backup: lock the files with a password.
function BackupLockCard() {
  const app = useApp()
  const locked = !!app.autoBackup?.locked
  const [editing, setEditing] = useState(false)
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    app.refreshBackupLock?.()
  }, [])
  async function save() {
    if (pw.length < 4) return setError('Use at least 4 characters.')
    if (pw !== again) return setError("The two passwords don't match.")
    setBusy(true)
    try {
      await setBackupPassword(pw)
      await app.refreshBackupLock?.()
      setEditing(false)
      setPw('')
      setAgain('')
      setError('')
      app.showToast('🔒 Backups are locked with your password from now on')
      app.autoBackupNow?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    if (!window.confirm('Stop locking backups? New backups will open without a password. Files locked before still need it.')) return
    await clearBackupPassword()
    await app.refreshBackupLock?.()
    app.showToast('Backups are no longer locked')
  }
  return (
    <div className="backup-lock" data-testid="backup-lock">
      <div className="backup-lock-row">
        <span>
          <b>{locked ? '🔒 Backups are locked with a password' : '🔓 Lock backups with a password'}</b>
          <small>
            {locked
              ? 'Backup files you save, the copies in your backup folder and the copy in Google Drive need your password to open. The copy inside the app stays open so your chats can come back by themselves.'
              : 'Backup files, the copies in your backup folder and the copy in Google Drive can only be opened with your password.'}
          </small>
        </span>
        {!editing && (
          <span className="backup-lock-actions">
            <button type="button" className="chip" onClick={() => setEditing(true)} data-testid="backup-lock-set">
              {locked ? 'Change' : 'Set a password'}
            </button>
            {locked && (
              <button type="button" className="text-action dim" onClick={remove} data-testid="backup-lock-remove">
                Remove
              </button>
            )}
          </span>
        )}
      </div>
      {editing && (
        <form
          className="backup-lock-form"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <input type="password" placeholder="New password" value={pw} autoComplete="new-password" onChange={(e) => setPw(e.target.value)} data-testid="backup-lock-pw" />
          <input type="password" placeholder="Type it again" value={again} autoComplete="new-password" onChange={(e) => setAgain(e.target.value)} data-testid="backup-lock-pw2" />
          <p className="hint">Nobody can open a locked backup without it, not even you, so keep it somewhere safe. Use the same one on each of your devices.</p>
          {error && <p className="bad-text">{error}</p>}
          <div className="row-actions">
            <button type="button" className="text-action dim" onClick={() => (setEditing(false), setError(''))}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={busy || !pw} data-testid="backup-lock-save">
              {busy ? 'Locking…' : 'Lock backups'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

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
  const [asking, setAsking] = useState(null)
  const fileRef = useRef(null)

  async function backUp() {
    setBusy('Packing everything up…')
    setError('')
    try {
      const b = await createBackup({ includeKeys: !!s.backupIncludesKeys, lock: true })
      app.updateSettings({ lastBackupAt: Date.now(), backupSnoozeUntil: 0 })
      setMade(b)
      if (!canShareFile(b.blob, b.name)) saveBlob(b.blob, b.name)
    } catch (e) {
      setError(`Backup failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  async function pick(file, password) {
    if (!file) return
    setError('')
    try {
      setPending({ ...(await readBackup(file, { password })), fileName: file.name })
      setAsking(null)
    } catch (e) {
      if (e.code) setAsking({ file, error: password ? e.message : '' })
      else {
        setAsking(null)
        setError(e.message)
      }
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
        Everything lives only on this phone. A backup is one file (.msgbackup) with every chat, character, memory, photo and setting. Only Messages can open it, so your pictures never turn up in the phone&apos;s gallery. Keep it in Drive or send it to your new phone.
      </p>
      <AutoBackupCard />
      <BackupLockCard />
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
            ✅ {made.locked ? '🔒 ' : ''}{made.name} · {(made.blob.size / 1024 / 1024).toFixed(1)} MB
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
      <input ref={fileRef} type="file" hidden onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} data-testid="restore-input" />
      {busy && <p className="hint" data-testid="backup-busy">{busy}</p>}
      {error && <p className="bad-text">{error}</p>}
      {asking && <PasswordWindow error={asking.error} onClose={() => setAsking(null)} onSubmit={(pw) => pick(asking.file, pw)} />}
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
            {pending.locked && <p>🔒 Unlocked with your password.</p>}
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
  if (app.autoBackup?.freshStart && !app.messages.some(isOwnMessage)) return <RestoreWelcome />
  if (canPickFolder() && app.autoBackup?.needsAccess && app.settings.autoBackup !== false)
    return (
      <div className="backup-nudge" data-testid="backup-folder-nudge">
        <span>Backups to your phone folder are paused until you allow it again.</span>
        <button type="button" className="text-action" onClick={() => app.allowBackupFolder()}>
          Allow
        </button>
      </div>
    )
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

// The app opened with an empty database and no backup it could reach on its
// own (the browser's data was cleared, or this is a new phone). Browsers
// only let a page read your files after a tap, so this is one tap away.
function RestoreWelcome() {
  const app = useApp()
  const fileRef = useRef(null)
  const [busy, setBusy] = useState('')
  const [asking, setAsking] = useState(null)
  async function pick(file, password) {
    if (!file) return
    setBusy('Restoring…')
    try {
      await restoreFile(file, password)
      setAsking(null)
      window.setTimeout(() => location.reload(), 300)
    } catch (e) {
      setBusy('')
      if (e.code) return setAsking({ file, error: password ? e.message : '' })
      app.showToast(e.message, 4000)
    }
  }
  async function open() {
    if (typeof window.showOpenFilePicker === 'function') {
      try {
        const [h] = await window.showOpenFilePicker({ id: 'messages-backups', startIn: 'documents', types: [{ description: 'Messages backup', accept: { 'application/octet-stream': ['.msgbackup'], 'application/zip': ['.zip'] } }] })
        return pick(await h.getFile())
      } catch (err) {
        if (err?.name === 'AbortError') return
      }
    }
    fileRef.current?.click()
  }
  return (
    <div className="restore-welcome" data-testid="restore-welcome">
      <b>Had chats here before?</b>
      <span>Pick your backup (messages-autobackup.msgbackup in the folder you chose, or any backup file, old .zip ones too) and everything comes back.</span>
      <div className="row-actions">
        <button type="button" className="text-action dim" onClick={() => app.dismissFreshStart()}>
          Start fresh
        </button>
        <button
          type="button"
          className="text-action"
          onClick={() => {
            try {
              sessionStorage.setItem('settings-jump', 'set-drive-backup')
            } catch {}
            app.go({ name: 'settings' })
          }}
        >
          Google Drive
        </button>
        <button type="button" className="btn primary" disabled={!!busy} onClick={open} data-testid="restore-welcome-pick">
          {busy || 'Restore backup'}
        </button>
      </div>
      <input ref={fileRef} type="file" hidden onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} data-testid="restore-welcome-input" />
      {asking && <PasswordWindow error={asking.error} busy={!!busy} onClose={() => setAsking(null)} onSubmit={(pw) => pick(asking.file, pw)} />}
    </div>
  )
}
