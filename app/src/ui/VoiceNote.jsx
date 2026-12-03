// A voice note in a bubble: play/pause, a waveform you can drag along,
// playback speed, and the words underneath when you want them.
import { useEffect, useRef, useState } from 'react'
import { loadAudio, formatSeconds } from '../voicenotes.js'

let playing = null // only one voice note plays at a time

export function VoiceNote({ note, mine, transcript, voicemail, onNeed, testId = 'voice-note' }) {
  const [p, setP] = useState(0)
  const [on, setOn] = useState(false)
  const [rate, setRate] = useState(1)
  const [words, setWords] = useState(false)
  const audio = useRef(null)
  const url = useRef('')
  const wave = useRef(null)

  useEffect(() => {
    if (note?.status === 'pending') onNeed?.()
  }, [note?.status])
  useEffect(
    () => () => {
      audio.current?.pause()
      if (url.current) URL.revokeObjectURL(url.current)
      if (playing === audio.current) playing = null
    },
    [],
  )

  async function ensure() {
    if (audio.current) return audio.current
    const blob = await loadAudio(note.audioId)
    if (!blob) return null
    url.current = URL.createObjectURL(blob)
    const a = new Audio(url.current)
    a.preload = 'auto'
    a.ontimeupdate = () => setP(a.duration && Number.isFinite(a.duration) ? a.currentTime / a.duration : a.currentTime / (note.duration || 1))
    a.onended = () => {
      setOn(false)
      setP(0)
    }
    a.onpause = () => setOn(false)
    a.onplay = () => setOn(true)
    audio.current = a
    return a
  }
  async function toggle(e) {
    e.stopPropagation()
    const a = await ensure()
    if (!a) return
    if (on) return a.pause()
    if (playing && playing !== a) playing.pause()
    playing = a
    a.playbackRate = rate
    a.play().catch(() => setOn(false))
  }
  async function seekTo(clientX) {
    const r = wave.current.getBoundingClientRect()
    const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    setP(f)
    const a = await ensure()
    if (!a) return
    const len = Number.isFinite(a.duration) && a.duration ? a.duration : note.duration || 0
    a.currentTime = f * len
  }
  function cycleRate(e) {
    e.stopPropagation()
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1
    setRate(next)
    if (audio.current) audio.current.playbackRate = next
  }

  if (note?.status === 'pending')
    return (
      <div className="voice-note recording" data-testid="voice-recording">
        <span className="vn-mic">🎤</span> Recording a voice note…
      </div>
    )
  if (!note || note.status === 'failed') return null
  const peaks = note.peaks?.length ? note.peaks : Array.from({ length: 40 }, () => 0.4)
  const shown = on || p > 0 ? formatSeconds((note.duration || 0) * p) : formatSeconds(note.duration)
  return (
    <div className={`voice-note ${mine ? 'mine' : ''}`} data-testid={testId} onPointerDown={(e) => e.stopPropagation()}>
      {voicemail && <div className="vn-label">📞 Voicemail</div>}
      <div className="vn-row">
        <button type="button" className="vn-play" aria-label={on ? 'Pause' : 'Play voice message'} onClick={toggle} data-testid="vn-play">
          {on ? (
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path fill="currentColor" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
            </svg>
          )}
        </button>
        <div
          className="vn-wave"
          ref={wave}
          role="slider"
          aria-label="Position"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(p * 100)}
          tabIndex={0}
          data-testid="vn-wave"
          onPointerDown={(e) => {
            e.stopPropagation()
            e.currentTarget.setPointerCapture?.(e.pointerId)
            seekTo(e.clientX)
          }}
          onPointerMove={(e) => e.buttons && seekTo(e.clientX)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              const r = wave.current.getBoundingClientRect()
              seekTo(r.left + r.width * Math.max(0, Math.min(1, p + (e.key === 'ArrowRight' ? 0.1 : -0.1))))
            }
          }}
        >
          {peaks.map((h, i) => (
            <i key={i} className={i / peaks.length < p ? 'played' : ''} style={{ height: `${Math.round(12 + h * 88)}%` }} />
          ))}
        </div>
        <button type="button" className="vn-rate" onClick={cycleRate} aria-label="Playback speed" data-testid="vn-rate">
          {rate}×
        </button>
      </div>
      <div className="vn-foot">
        <span className="vn-time" data-testid="vn-time">
          {shown}
        </span>
        {transcript && (
          <button
            type="button"
            className="vn-words-btn"
            onClick={(e) => {
              e.stopPropagation()
              setWords(!words)
            }}
            data-testid="vn-transcript-toggle"
          >
            {words ? 'Hide text' : 'Show text'}
          </button>
        )}
      </div>
      {words && transcript && (
        <p className="vn-words" data-testid="vn-transcript">
          {transcript}
        </p>
      )}
    </div>
  )
}
