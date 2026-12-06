// The audio drama and video recap windows (Batch 9). Opened from ⋮ → Export
// chat, or from a history's menu in the Histories tab.
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { chatLines, makeAudioDrama, makeVideoRecap, recapMime } from '../recap.js'
import { saveBlob, canShareFile, shareFile } from '../backup.js'

const RANGES = [
  [60, 'Last 60 messages'],
  [150, 'Last 150'],
  [300, 'Whole chat (up to 300)'],
]
const fileName = (title, ext) => `${(title || 'story').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'story'}.${ext}`

export function RecapWindow({ conversation, kind, onClose }) {
  const app = useApp()
  const audio = kind === 'audio'
  const [range, setRange] = useState(60)
  const [busy, setBusy] = useState(null)
  const [made, setMade] = useState(null)
  const [error, setError] = useState('')
  const members = useMemo(() => app.characters.filter((c) => conversation.characterIds.includes(c.id)), [app.characters, conversation.characterIds])
  const messages = useMemo(() => app.messages.filter((m) => m.conversationId === conversation.id).sort((a, b) => a.createdAt - b.createdAt), [app.messages, conversation.id])
  const userName = app.userNameFor?.(conversation.id) || app.settings.displayName || 'You'
  const lines = useMemo(() => chatLines({ messages, characters: app.characters, userName, limit: range }), [messages, app.characters, userName, range])
  const url = useMemo(() => (made ? URL.createObjectURL(made.blob) : ''), [made])
  useEffect(() => () => url && URL.revokeObjectURL(url), [url])
  const noVideo = !audio && recapMime() === null

  async function make() {
    setError('')
    setMade(null)
    setBusy({ step: 'Starting…', done: 0, total: 1 })
    try {
      if (audio) {
        const out = await makeAudioDrama({ settings: app.settings, lines, userName, characters: app.characters, userGender: app.personaFor?.(conversation.id)?.gender ?? app.settings.userGender, onProgress: setBusy })
        setMade({ ...out, name: fileName(out.title, 'wav') })
      } else {
        const ids = new Set(lines.map((l) => l.id))
        const fromChat = app.images.filter((i) => i.conversationId === conversation.id && i.src && !i.viewOnce && !['wallpaper', 'comic-panel', 'sticker'].includes(i.kind))
        const yours = messages.filter((m) => ids.has(m.id) && m.image && !m.viewOnce).map((m) => ({ id: m.id, src: m.image, createdAt: m.createdAt }))
        const images = [...fromChat, ...yours].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
        const first = lines[0]?.at
        const last = lines.at(-1)?.at
        const day = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })
        const out = await makeVideoRecap({
          settings: app.settings,
          lines,
          images,
          userName,
          names: members.map((c) => c.name),
          dateRange: first ? (day(first) === day(last) ? day(first) : `${day(first)} – ${day(last)}`) : '',
          onProgress: setBusy,
        })
        setMade({ ...out, name: fileName(out.title, out.ext) })
      }
      app.noteEvent?.(audio ? 'audio-drama' : 'video-recap')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Floating title={audio ? '🎧 Audio drama' : '🎬 Video recap'} onClose={busy ? () => {} : onClose} testId="recap-window">
      <p className="float-text">
        {audio
          ? 'The chat becomes a short radio play: a narrator sets the scenes, everyone speaks in their own voice, with quiet background sound. It uses your voice service for every line.'
          : 'A short portrait video of the chat: its photos and best lines, with a title card. Keep it or share it.'}
      </p>
      {!made && !busy && (
        <>
          <label className="field">
            How much of the chat
            <select value={range} onChange={(e) => setRange(Number(e.target.value))} data-testid="recap-range">
              {RANGES.map(([n, label]) => (
                <option key={n} value={n}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            {lines.length} {lines.length === 1 ? 'message' : 'messages'}
            {!audio && ` · ${app.images.filter((i) => i.conversationId === conversation.id && i.src && !i.viewOnce).length} photos`}
          </p>
          {noVideo && <p className="hint">This browser can&apos;t record video.</p>}
          <div className="row-actions">
            <button type="button" className="btn primary" disabled={lines.length < 3 || noVideo} onClick={make} data-testid="recap-make">
              {audio ? '🎧 Make the audio drama' : '🎬 Make the video'}
            </button>
          </div>
        </>
      )}
      {busy && (
        <div className="recap-progress" data-testid="recap-progress">
          <p>{busy.step}</p>
          <div className="bar">
            <i style={{ width: `${Math.round((busy.done / Math.max(1, busy.total)) * 100)}%` }} />
          </div>
        </div>
      )}
      {error && (
        <p className="error-text" data-testid="recap-error">
          {error}
        </p>
      )}
      {made && (
        <div className="recap-result" data-testid="recap-result">
          <b data-testid="recap-title">{made.title}</b>
          <small>
            {Math.floor(made.seconds / 60)}:{String(made.seconds % 60).padStart(2, '0')}
            {audio ? ` · ${made.lines.length} lines` : ` · ${made.slides} slides`}
            {made.failed ? ` · ${made.failed} lines couldn't be voiced` : ''}
          </small>
          {audio ? <audio src={url} controls data-testid="recap-audio" /> : <video src={url} controls playsInline loop data-testid="recap-video" />}
          {audio && (
            <details className="recap-script">
              <summary>Script</summary>
              {made.lines.map((l, i) => (
                <p key={i}>
                  <b>{l.who}</b> {l.text}
                </p>
              ))}
            </details>
          )}
          <div className="row-actions">
            <button type="button" className="text-action" onClick={() => setMade(null)}>
              ↻ Make another
            </button>
            {canShareFile(made.blob, made.name) && (
              <button type="button" className="text-action" onClick={() => shareFile(made.blob, made.name).catch(() => {})}>
                Share
              </button>
            )}
            <button type="button" className="btn primary" onClick={() => saveBlob(made.blob, made.name)} data-testid="recap-save">
              Save
            </button>
          </div>
        </div>
      )}
    </Floating>
  )
}
