// Batch 10: the lock screen and its settings.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../store.js'
import {
  LOCK_AFTER,
  addBiometrics,
  biometricUnlock,
  canUseBiometrics,
  checkPin,
  clearLock,
  eraseThisDevice,
  lockConfig,
  noteWrongPin,
  removeBiometrics,
  setPin,
  updateLock,
  validPin,
} from '../applock.js'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'back']

export function LockScreen({ lock, onUnlock, discreet }) {
  const [pin, setPinText] = useState('')
  const [wrong, setWrong] = useState(false)
  const [shake, setShake] = useState(false)
  const [busy, setBusy] = useState(false)
  const [wait, setWait] = useState(() => Math.max(0, (lockConfig()?.waitUntil ?? 0) - Date.now()))
  const [forgot, setForgot] = useState(false)
  const [erase, setErase] = useState('')
  const rootRef = useRef(null)
  const len = lock?.len ?? 4
  const pinRef = useRef('')
  pinRef.current = pin

  // Everything behind the lock is out of reach until it opens.
  useEffect(() => {
    const others = [...document.body.children].filter((el) => el !== rootRef.current && !el.inert)
    others.forEach((el) => (el.inert = true))
    return () => others.forEach((el) => (el.inert = false))
  }, [])
  useEffect(() => {
    if (!wait) return
    const t = window.setInterval(() => setWait(Math.max(0, (lockConfig()?.waitUntil ?? 0) - Date.now())), 500)
    return () => window.clearInterval(t)
  }, [wait > 0])

  async function tryPin(p) {
    if (busy || wait) return
    setBusy(true)
    const ok = await checkPin(p)
    setBusy(false)
    if (ok) return onUnlock()
    setWrong(true)
    setShake(true)
    setPinText('')
    const until = noteWrongPin()
    if (until) setWait(until - Date.now())
    navigator.vibrate?.(120)
    window.setTimeout(() => setShake(false), 450)
  }
  function press(k) {
    if (busy || wait) return
    if (k === 'back') return setPinText((p) => p.slice(0, -1))
    if (k === 'bio') return bio()
    setWrong(false)
    const next = (pinRef.current + k).slice(0, 8)
    setPinText(next)
    if (next.length === len) tryPin(next)
  }
  async function bio() {
    try {
      if (await biometricUnlock()) onUnlock()
    } catch {
      /* cancelled: the PIN still works */
    }
  }
  // The fingerprint prompt comes up by itself once.
  useEffect(() => {
    if (lock?.bio && document.hasFocus()) bio()
  }, [])
  useEffect(() => {
    const onKey = (e) => {
      if (forgot) return
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') press('back')
      else if (e.key === 'Enter' && pinRef.current.length >= 4) tryPin(pinRef.current)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return createPortal(
    <div className="app-lock" ref={rootRef} data-testid="app-lock" role="dialog" aria-label="Locked">
      <div className="app-lock-top">
        <img src={`${import.meta.env.BASE_URL}${discreet ? 'notes.svg' : 'favicon.svg'}`} alt="" width="64" height="64" />
        <h2>{discreet ? 'Notes' : 'Messages'} is locked</h2>
        <p className={`app-lock-msg ${wrong ? 'bad-text' : ''}`} data-testid="app-lock-msg">
          {wait ? `Too many tries. Try again in ${Math.ceil(wait / 1000)} s` : wrong ? 'Wrong PIN' : 'Enter your PIN'}
        </p>
        <div className={`pin-dots ${shake ? 'shake' : ''}`} aria-hidden="true">
          {Array.from({ length: len }, (_, i) => (
            <span key={i} className={i < pin.length ? 'on' : ''} />
          ))}
        </div>
      </div>
      {!forgot ? (
        <>
          <div className="pin-pad">
            {KEYS.map((k) =>
              k === 'bio' ? (
                lock?.bio ? (
                  <button key={k} type="button" className="pin-key small" onClick={bio} aria-label="Use fingerprint or face" data-testid="app-lock-bio">
                    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
                      <path fill="currentColor" d="M17.8 4.5c-.1 0-.2 0-.3-.1C15.6 3.4 13.9 3 12 3s-3.6.4-5.5 1.4c-.2.1-.6.1-.7-.2-.1-.3 0-.6.2-.7C8 2.5 9.9 2 12 2s3.9.5 6 1.5c.3.1.4.5.2.7-.1.2-.2.3-.4.3zM3.5 9.7c-.1 0-.2 0-.3-.1-.2-.2-.3-.5-.1-.7 1-1.4 2.2-2.5 3.7-3.2 3.1-1.6 7.1-1.6 10.3 0 1.5.7 2.7 1.8 3.7 3.2.2.2.1.6-.1.7-.2.2-.6.1-.7-.1-.9-1.3-2-2.3-3.3-2.9-2.9-1.5-6.6-1.5-9.4 0-1.4.7-2.5 1.7-3.4 3-.1.1-.2.1-.4.1zm6.3 12.1c-.1 0-.3-.1-.4-.2-.9-.9-1.3-1.4-2-2.6-.7-1.2-1-2.6-1-4.2 0-2.9 2.5-5.3 5.6-5.3s5.6 2.4 5.6 5.3c0 .3-.2.5-.5.5s-.5-.2-.5-.5c0-2.4-2.1-4.3-4.6-4.3s-4.6 1.9-4.6 4.3c0 1.4.3 2.7.9 3.7.6 1.1 1 1.5 1.8 2.3.2.2.2.5 0 .7-.1.2-.2.3-.3.3zm7.2-1.7c-1.2 0-2.2-.3-3.1-.9-1.5-1-2.4-2.7-2.4-4.5 0-.3.2-.5.5-.5s.5.2.5.5c0 1.5.8 2.9 2 3.7.7.5 1.5.7 2.5.7.2 0 .6 0 1-.1.3 0 .5.1.6.4 0 .3-.1.5-.4.6-.6.1-1.1.1-1.2.1zM15 22h-.1c-1.6-.4-2.6-1-3.7-2.1-1.4-1.4-2.2-3.3-2.2-5.3 0-1.6 1.4-3 3.1-3s3.1 1.3 3.1 3c0 1.1 1 2 2.1 2s2.1-.9 2.1-2c0-3.9-3.3-7-7.4-7-2.9 0-5.5 1.6-6.7 4.1-.4.8-.6 1.8-.6 2.9 0 .8.1 2.1.7 3.8.1.3 0 .6-.3.7-.3.1-.6 0-.7-.3-.5-1.4-.8-2.8-.8-4.2 0-1.3.2-2.4.7-3.4 1.4-2.8 4.3-4.6 7.6-4.6 4.6 0 8.4 3.6 8.4 8 0 1.6-1.4 3-3.1 3s-3.1-1.3-3.1-3c0-1.1-1-2-2.1-2s-2.1.9-2.1 2c0 1.7.7 3.3 1.9 4.6 1 1 1.9 1.5 3.3 1.9.3.1.4.4.4.6-.1.2-.3.4-.6.4z" />
                    </svg>
                  </button>
                ) : (
                  <span key={k} />
                )
              ) : (
                <button key={k} type="button" className={`pin-key ${k === 'back' ? 'small' : ''}`} onClick={() => press(k)} disabled={!!wait} aria-label={k === 'back' ? 'Delete' : k} data-testid={`pin-${k}`}>
                  {k === 'back' ? '⌫' : k}
                </button>
              ),
            )}
          </div>
          <button type="button" className="text-action dim app-lock-forgot" onClick={() => setForgot(true)} data-testid="app-lock-forgot">
            Forgot your PIN?
          </button>
        </>
      ) : (
        <div className="app-lock-forgot-box" data-testid="app-lock-erase-box">
          <p>A PIN can&apos;t be looked up or reset, so nobody else can get in with it. If you forgot it, you can erase this app on this phone and then restore one of your backups.</p>
          <p className="hint">This removes the chats, characters and settings kept on this phone, including the copy kept for automatic restores. Backup files in your folder and in Google Drive stay as they are.</p>
          <input value={erase} onChange={(e) => setErase(e.target.value)} placeholder="Type ERASE" data-testid="app-lock-erase-input" />
          <div className="row-actions">
            <button type="button" className="text-action" onClick={() => setForgot(false)}>
              Back
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={erase.trim().toUpperCase() !== 'ERASE'}
              onClick={async () => {
                await eraseThisDevice()
                location.reload()
              }}
              data-testid="app-lock-erase"
            >
              Erase this phone&apos;s copy
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  )
}

// Settings → App lock.
export function AppLockSettings({ Toggle, lock, onLockNow }) {
  const app = useApp()
  const [mode, setMode] = useState('') // '' | 'set' | 'off'
  const [pin, setPinText] = useState('')
  const [again, setAgain] = useState('')
  const [cur, setCur] = useState('')
  const [error, setError] = useState('')
  const [bioOk, setBioOk] = useState(false)
  useEffect(() => {
    canUseBiometrics().then(setBioOk)
  }, [])
  const reset = () => (setMode(''), setPinText(''), setAgain(''), setCur(''), setError(''))
  async function save() {
    if (lock && !(await checkPin(cur))) return setError("That isn't your current PIN.")
    if (!validPin(pin)) return setError('Use 4 to 8 digits.')
    if (pin !== again) return setError("The two PINs don't match.")
    await setPin(pin)
    reset()
    app.showToast(lock ? 'PIN changed' : '🔒 The app locks with your PIN from now on')
  }
  async function turnOff() {
    if (!(await checkPin(cur))) return setError("That isn't your PIN.")
    clearLock()
    reset()
    app.showToast('App lock is off')
  }
  async function toggleBio(v) {
    setError('')
    try {
      if (v) {
        await addBiometrics()
        app.showToast('Fingerprint or face unlock is on')
      } else removeBiometrics()
    } catch (e) {
      setError(e?.name === 'NotAllowedError' ? 'It was cancelled.' : `Couldn't add it: ${e?.message ?? e}`)
    }
  }
  const digits = (set) => (e) => set(e.target.value.replace(/\D/g, '').slice(0, 8))
  return (
    <div className="app-lock-settings" data-testid="app-lock-settings">
      <p className="hint" data-keywords="pin lock fingerprint face privacy password">
        {lock
          ? '🔒 The app asks for your PIN when it opens and when you come back to it.'
          : 'Ask for a PIN when the app opens and when you come back to it, so someone holding your phone can’t read your chats.'}
      </p>
      {mode ? (
        <form
          className="backup-lock-form"
          onSubmit={(e) => {
            e.preventDefault()
            mode === 'off' ? turnOff() : save()
          }}
        >
          {lock && <input type="password" inputMode="numeric" autoComplete="off" placeholder="Current PIN" value={cur} onChange={digits(setCur)} data-testid="lock-cur" />}
          {mode === 'set' && (
            <>
              <input type="password" inputMode="numeric" autoComplete="off" placeholder="New PIN (4 to 8 digits)" value={pin} onChange={digits(setPinText)} data-testid="lock-pin" />
              <input type="password" inputMode="numeric" autoComplete="off" placeholder="Type it again" value={again} onChange={digits(setAgain)} data-testid="lock-pin2" />
            </>
          )}
          {error && <p className="bad-text" data-testid="lock-error">{error}</p>}
          <div className="row-actions">
            <button type="button" className="text-action dim" onClick={reset}>
              Cancel
            </button>
            <button type="submit" className={`btn ${mode === 'off' ? 'danger' : 'primary'}`} data-testid="lock-save">
              {mode === 'off' ? 'Turn off' : lock ? 'Change PIN' : 'Lock the app'}
            </button>
          </div>
        </form>
      ) : (
        <div className="model-tools">
          <button type="button" className={lock ? '' : 'primary'} onClick={() => setMode('set')} data-testid="lock-set">
            {lock ? 'Change PIN' : 'Set a PIN'}
          </button>
          {lock && (
            <>
              <button type="button" onClick={onLockNow} data-testid="lock-now">
                Lock now
              </button>
              <button type="button" className="text-action danger-text" onClick={() => setMode('off')} data-testid="lock-off">
                Turn off
              </button>
            </>
          )}
        </div>
      )}
      {lock && (
        <>
          {bioOk && (
            <Toggle
              label="Unlock with fingerprint or face"
              hint="Uses your phone's own screen lock. The PIN always works too."
              checked={!!lock.bio}
              onChange={toggleBio}
              testId="lock-bio"
            />
          )}
          <label className="field">
            Lock again
            <select value={lock.after ?? 60} onChange={(e) => updateLock({ after: Number(e.target.value) })} data-testid="lock-after">
              {LOCK_AFTER.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <Toggle
            label="Hide message previews"
            hint="Notifications say “New message” without the name or the text."
            checked={lock.hidePreviews !== false}
            onChange={(v) => updateLock({ hidePreviews: v })}
            testId="lock-hide-previews"
          />
        </>
      )}
      {error && !mode && <p className="bad-text">{error}</p>}
    </div>
  )
}
