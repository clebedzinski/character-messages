// Export a Storybook album, a selection, or one photo in several formats.
import { useState } from 'react'
import { Floating } from './Floating.jsx'
import { exportStory } from '../storyexport.js'
import { saveBlob, canShareFile, shareFile } from '../backup.js'

const FORMATS = [
  ['zip-original', 'ZIP of the original files'],
  ['zip-png', 'ZIP of PNG files'],
  ['zip-jpeg', 'ZIP of JPEG files'],
  ['zip-webp', 'ZIP of WebP files'],
  ['pdf', 'Printable PDF album'],
  ['html', 'HTML gallery (one file)'],
  ['cbz', 'CBZ comic archive'],
  ['markdown', 'Markdown storybook'],
  ['json', 'JSON with prompts and provenance'],
  ['json-meta', 'JSON, metadata only'],
  ['collage', 'Contact sheet PNG'],
]

export function AlbumExport({ photos, album, onClose }) {
  const [format, setFormat] = useState('zip-original')
  const [quality, setQuality] = useState(0.85)
  const [captions, setCaptions] = useState(true)
  const [prompts, setPrompts] = useState(true)
  const [provenance, setProvenance] = useState(true)
  const [pattern, setPattern] = useState('{album}-{index}')
  const [columns, setColumns] = useState(3)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(share) {
    setBusy(true)
    setError('')
    try {
      const out = await exportStory(photos, {
        format,
        album,
        jpegQuality: quality,
        includeCaptions: captions,
        includePrompts: prompts,
        includeProvenance: provenance,
        filename: pattern,
        columns,
        title: album,
      })
      if (share && canShareFile(out.blob, out.name)) await shareFile(out.blob, out.name)
      else saveBlob(out.blob, out.name)
      if (!share) onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Floating
      title="Export"
      onClose={onClose}
      testId="story-export"
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={() => run(true)}>
            Share
          </button>
          <button type="button" className="btn primary" disabled={busy || !photos.length} onClick={() => run(false)} data-testid="story-export-go">
            {busy ? 'Exporting…' : `Save ${photos.length} photo${photos.length === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <p className="hint">
        {photos.length} photo{photos.length === 1 ? '' : 's'}
        {album ? ` from ${album}` : ''}.
      </p>
      <label className="field">
        Format
        <select value={format} onChange={(e) => setFormat(e.target.value)} data-testid="export-format">
          {FORMATS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {(format === 'zip-jpeg' || format === 'zip-webp') && (
        <label className="field">
          Quality {Math.round(quality * 100)}%
          <input type="range" min={0.4} max={1} step={0.05} value={quality} onChange={(e) => setQuality(Number(e.target.value))} data-testid="export-quality" />
        </label>
      )}
      {format === 'collage' && (
        <label className="field">
          Columns
          <input type="number" min={1} max={8} value={columns} onChange={(e) => setColumns(Number(e.target.value) || 3)} data-testid="export-columns" />
        </label>
      )}
      <label className="checkline">
        <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} /> Captions
      </label>
      <label className="checkline">
        <input type="checkbox" checked={prompts} onChange={(e) => setPrompts(e.target.checked)} /> Prompts
      </label>
      <label className="checkline">
        <input type="checkbox" checked={provenance} onChange={(e) => setProvenance(e.target.checked)} /> Provenance logs
      </label>
      <label className="field">
        Filename pattern
        <input value={pattern} onChange={(e) => setPattern(e.target.value)} data-testid="export-pattern" />
        <small className="hint">{'{album}'} {'{index}'} {'{date}'} {'{prompt}'}</small>
      </label>
      {error && <p className="bad-text">{error}</p>}
    </Floating>
  )
}
