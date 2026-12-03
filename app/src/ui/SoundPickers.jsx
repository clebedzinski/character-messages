// Message tone and vibration pickers, with a tap-to-hear preview.
import { TONES, VIBES, messageTone } from '../notify.js'
import { buzz } from '../haptics.js'

export function SoundPicker({ value, onChange, allowDefault, label = 'Message sound', testId }) {
  return (
    <label className="field">
      {label}
      <span className="pick-with-preview">
        <select
          value={value || ''}
          data-testid={testId}
          onChange={(e) => {
            onChange(e.target.value || undefined)
            if (e.target.value) messageTone(e.target.value)
          }}
        >
          {allowDefault && <option value="">Same as app setting</option>}
          {Object.entries(TONES).map(([id, t]) => (
            <option key={id} value={id}>
              {t.label}
            </option>
          ))}
        </select>
        <button type="button" className="chip" aria-label="Play sound" onClick={() => messageTone(value || 'classic')}>
          ▶
        </button>
      </span>
    </label>
  )
}

export function VibePicker({ value, onChange, allowDefault, label = 'Vibration', testId }) {
  const play = (id) => {
    const p = VIBES[id || 'default']?.pattern
    if (p?.length) buzz('receive', p)
  }
  return (
    <label className="field">
      {label}
      <span className="pick-with-preview">
        <select
          value={value || ''}
          data-testid={testId}
          onChange={(e) => {
            onChange(e.target.value || undefined)
            play(e.target.value)
          }}
        >
          {allowDefault && <option value="">Same as app setting</option>}
          {Object.entries(VIBES).map(([id, v]) => (
            <option key={id} value={id}>
              {v.label}
            </option>
          ))}
        </select>
        <button type="button" className="chip" aria-label="Feel vibration" onClick={() => play(value)}>
          📳
        </button>
      </span>
    </label>
  )
}
