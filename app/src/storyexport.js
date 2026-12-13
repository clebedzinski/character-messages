// Storybook export: zip, PDF, HTML, CBZ, Markdown, JSON, and a contact sheet.
// Callers pass already-loaded photos: { id, prompt, caption, provider, gen, blob, src }.

import { zipSync, strToU8 } from 'fflate'
import { filenameFor } from './storyalbums.js'
import { friendlyProvenance, attemptRows } from './provenance.js'

const EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

function latin1(text) {
  return String(text ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '')
}

function stamp(photo) {
  const t = photo?.gen?.at || photo?.createdAt
  if (!t) return ''
  try {
    return new Date(t).toISOString().slice(0, 10)
  } catch {
    return ''
  }
}

export function exportBaseName(pattern, photo, index, album) {
  return filenameFor(pattern, {
    album,
    index: index + 1,
    date: stamp(photo),
    prompt: photo?.prompt || photo?.caption || 'photo',
  })
}

export function photoMeta(photo, opts, index, album) {
  const meta = {
    id: photo.id,
    file: exportBaseName(opts.filename, photo, index, album),
    prompt: opts.includePrompts === false ? undefined : photo.prompt || '',
    caption: opts.includeCaptions === false ? undefined : photo.caption || '',
    provider: photo.provider || photo.gen?.provider || '',
    createdAt: photo.createdAt || photo.gen?.at || null,
  }
  if (opts.includeProvenance !== false) {
    meta.provenance = friendlyProvenance(photo.gen || {}, photo)
    meta.attempts = attemptRows(photo.gen || {}, photo)
    meta.gen = photo.gen || null
  }
  return meta
}

export function markdownStory(photos, opts, album) {
  const title = opts.title || album || 'Storybook'
  const lines = [`# ${title}`, '']
  photos.forEach((p, i) => {
    const meta = photoMeta(p, opts, i, album)
    lines.push(`## ${i + 1}. ${meta.file}`)
    if (meta.caption) lines.push('', meta.caption)
    if (meta.prompt) lines.push('', `Prompt: ${meta.prompt}`)
    if (meta.provenance) lines.push('', meta.provenance)
    if (meta.attempts?.length) {
      lines.push('', 'Attempts:')
      for (const a of meta.attempts) lines.push(`- ${a.provider || 'service'}${a.model ? ` / ${a.model}` : ''}: ${a.status || 'ok'}${a.error ? ` (${a.error})` : ''}`)
    }
    lines.push('')
  })
  return lines.join('\n')
}

export function jsonArchive(photos, opts, album) {
  return JSON.stringify(
    {
      app: 'character-messages',
      kind: 'storybook',
      album: album || 'All photos',
      exportedAt: new Date().toISOString(),
      photos: photos.map((p, i) => photoMeta(p, opts, i, album)),
    },
    null,
    2,
  )
}

function htmlEscape(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function htmlGallery(photos, dataUrls, opts, album) {
  const title = htmlEscape(opts.title || album || 'Storybook')
  const cards = photos
    .map((p, i) => {
      const meta = photoMeta(p, opts, i, album)
      const src = dataUrls[i] || ''
      return `<figure><img src="${src}" alt=""><figcaption><b>${htmlEscape(meta.file)}</b>${meta.caption ? `<p>${htmlEscape(meta.caption)}</p>` : ''}${meta.prompt ? `<p class="prompt">${htmlEscape(meta.prompt)}</p>` : ''}${meta.provenance ? `<p class="prov">${htmlEscape(meta.provenance)}</p>` : ''}</figcaption></figure>`
    })
    .join('\n')
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
body{font-family:Roboto,system-ui,sans-serif;margin:0;background:#f3f6fb;color:#1f1f1f}
h1{padding:20px 16px 0;font-size:22px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;padding:16px}
figure{margin:0;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.08)}
img{width:100%;aspect-ratio:1;object-fit:cover;display:block;background:#e8eaed}
figcaption{padding:10px 12px 14px;font-size:13px;line-height:1.4}
.prompt,.prov{color:#5f6368;font-size:12px}
</style></head><body><h1>${title}</h1><div class="grid">${cards}</div></body></html>`
}

async function blobOf(photo) {
  if (photo.blob instanceof Blob) return photo.blob
  if (photo.src) {
    const res = await fetch(photo.src)
    return res.blob()
  }
  return null
}

async function dataUrlOf(blob) {
  const buf = await blob.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let bin = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step))
  const type = blob.type || 'image/jpeg'
  return `data:${type};base64,${btoa(bin)}`
}

async function recode(blob, mime, quality) {
  if (typeof document === 'undefined') return blob
  if (mime === 'original' || !mime) return blob
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = reject
      i.src = url
    })
    const c = document.createElement('canvas')
    c.width = img.naturalWidth || img.width
    c.height = img.naturalHeight || img.height
    c.getContext('2d').drawImage(img, 0, 0)
    const out = await new Promise((resolve) => c.toBlob(resolve, mime, quality))
    return out || blob
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function collageBlob(blobs, columns) {
  if (typeof document === 'undefined') throw new Error('A contact sheet needs a browser.')
  const cols = Math.max(1, Math.min(8, Number(columns) || 3))
  const images = []
  for (const blob of blobs) {
    const url = URL.createObjectURL(blob)
    const img = await new Promise((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = reject
      i.src = url
    })
    images.push({ img, url })
  }
  const cell = 360
  const rows = Math.ceil(images.length / cols) || 1
  const c = document.createElement('canvas')
  c.width = cols * cell
  c.height = rows * cell
  const g = c.getContext('2d')
  g.fillStyle = '#111'
  g.fillRect(0, 0, c.width, c.height)
  images.forEach(({ img }, i) => {
    const x = (i % cols) * cell
    const y = Math.floor(i / cols) * cell
    const k = Math.max(cell / img.width, cell / img.height)
    const w = img.width * k
    const h = img.height * k
    g.drawImage(img, x + (cell - w) / 2, y + (cell - h) / 2, w, h)
  })
  for (const { url } of images) URL.revokeObjectURL(url)
  const out = await new Promise((resolve) => c.toBlob(resolve, 'image/png'))
  if (!out) throw new Error('Could not draw the contact sheet.')
  return out
}

async function pdfBlob(photos, blobs, opts, album) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const title = latin1(opts.title || album || 'Storybook')
  for (let i = 0; i < photos.length; i += 1) {
    if (i) doc.addPage()
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(16)
    doc.text(title, 36, 40)
    const meta = photoMeta(photos[i], opts, i, album)
    const url = await dataUrlOf(blobs[i])
    const format = /png/i.test(blobs[i].type) ? 'PNG' : 'JPEG'
    try {
      doc.addImage(url, format, 36, 56, W - 72, 360)
    } catch {
      /* a format jsPDF cannot embed still keeps the caption page */
    }
    let y = 432
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    const write = (text) => {
      const lines = doc.splitTextToSize(latin1(text), W - 72)
      for (const line of lines) {
        if (y > H - 36) {
          doc.addPage()
          y = 40
        }
        doc.text(line, 36, y)
        y += 14
      }
    }
    if (meta.caption) write(meta.caption)
    if (meta.prompt) write(`Prompt: ${meta.prompt}`)
    if (meta.provenance) write(meta.provenance)
    if (meta.attempts?.length) {
      write('Attempts:')
      for (const a of meta.attempts) write(`- ${a.provider || 'service'}${a.model ? ` / ${a.model}` : ''}: ${a.status || 'ok'}${a.error ? ` (${a.error})` : ''}`)
    }
  }
  return doc.output('blob')
}

const ZIP_MIME = {
  'zip-original': null,
  'zip-png': 'image/png',
  'zip-jpeg': 'image/jpeg',
  'zip-webp': 'image/webp',
  cbz: null,
}

export async function exportStory(photos, opts = {}) {
  const format = opts.format || 'zip-original'
  const album = opts.album || 'storybook'
  const list = photos ?? []
  if (!list.length) throw new Error('Pick at least one photo.')
  const quality = Math.max(0.4, Math.min(1, Number(opts.jpegQuality ?? 0.85)))
  if (format === 'markdown') {
    const text = markdownStory(list, opts, album)
    return { blob: new Blob([text], { type: 'text/markdown' }), name: `${filenameFor('{album}', { album })}.md` }
  }
  if (format === 'json' || format === 'json-meta') {
    const text = jsonArchive(list, opts, album)
    return { blob: new Blob([text], { type: 'application/json' }), name: `${filenameFor('{album}', { album })}.json` }
  }
  const blobs = []
  for (const p of list) {
    const b = await blobOf(p)
    if (!b) throw new Error('One of those photos could not be read.')
    blobs.push(b)
  }
  if (format === 'html') {
    const urls = []
    for (const b of blobs) urls.push(await dataUrlOf(b))
    const html = htmlGallery(list, urls, opts, album)
    return { blob: new Blob([html], { type: 'text/html' }), name: `${filenameFor('{album}', { album })}.html` }
  }
  if (format === 'pdf') {
    const blob = await pdfBlob(list, blobs, opts, album)
    return { blob, name: `${filenameFor('{album}', { album })}.pdf` }
  }
  if (format === 'collage') {
    const blob = await collageBlob(blobs, opts.columns)
    return { blob, name: `${filenameFor('{album}', { album })}-contact-sheet.png` }
  }
  const mime = ZIP_MIME[format]
  const files = {}
  for (let i = 0; i < list.length; i += 1) {
    const encoded = mime ? await recode(blobs[i], mime, quality) : blobs[i]
    const type = encoded.type || blobs[i].type || 'image/jpeg'
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/jpeg' ? 'jpg' : EXT[type] || 'jpg'
    const base = exportBaseName(opts.filename, list[i], i, album)
    files[`${String(i + 1).padStart(3, '0')}-${base}.${ext}`] = new Uint8Array(await encoded.arrayBuffer())
  }
  if (opts.includePrompts !== false || opts.includeCaptions !== false || opts.includeProvenance !== false) {
    files['storybook.md'] = strToU8(markdownStory(list, opts, album))
  }
  const zipped = zipSync(files, { level: 0 })
  const ext = format === 'cbz' ? 'cbz' : 'zip'
  return { blob: new Blob([zipped], { type: format === 'cbz' ? 'application/vnd.comicbook+zip' : 'application/zip' }), name: `${filenameFor('{album}', { album })}.${ext}` }
}
