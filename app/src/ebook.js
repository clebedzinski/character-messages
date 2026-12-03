// Illustrated book export: the chat as an EPUB e-book with a cover, chapter
// titles (from Story → Chapters, or one per day) and the Storybook pictures
// placed where they happened. Opens in Apple Books, Google Play Books, etc.
import { zipSync, strToU8 } from 'fflate'
import { stripHiddenTags } from './main.js'

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
const para = (t) => esc(t).replace(/\n+/g, '<br/>')
const SENSE_LABEL = { see: 'See', smell: 'Smell', taste: 'Taste', touch: 'Touch', hear: 'Hear' }
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }
const SKIP_KINDS = new Set(['wallpaper', 'comic-panel'])

function xhtml(title, body, type = 'bodymatter') {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body epub:type="${type}">
${body}
</body>
</html>`
}

async function imageBytes(img) {
  try {
    if (img.dataUrl?.startsWith('data:')) {
      const [head, b64] = img.dataUrl.split(',')
      const mime = /data:([^;,]+)/.exec(head)?.[1] ?? 'image/jpeg'
      const bin = atob(b64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
      return { bytes, mime }
    }
    const blob = img.blob instanceof Blob ? img.blob : img.src ? await (await fetch(img.src)).blob() : null
    if (!blob) return null
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type || 'image/jpeg' }
  } catch {
    return null
  }
}

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const i = new Image()
    i.crossOrigin = 'anonymous'
    i.onload = () => resolve(i)
    i.onerror = reject
    i.src = src
  })

// A 2:3 cover: the first picture on top, the title below.
async function makeCover(title, byline, picture) {
  const W = 1200
  const H = 1800
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, '#2b2140')
  g.addColorStop(1, '#120d1c')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  let img = null
  if (picture) img = await loadImage(picture).catch(() => null)
  const top = 1120
  if (img) {
    const k = Math.max(W / img.naturalWidth, top / img.naturalHeight)
    ctx.drawImage(img, (W - img.naturalWidth * k) / 2, (top - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k)
    const fade = ctx.createLinearGradient(0, top - 260, 0, top)
    fade.addColorStop(0, 'rgba(18,13,28,0)')
    fade.addColorStop(1, 'rgba(18,13,28,1)')
    ctx.fillStyle = fade
    ctx.fillRect(0, top - 260, W, 260)
  }
  ctx.fillStyle = '#f6efe2'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = 'bold 96px Georgia, "Iowan Old Style", serif'
  const words = title.split(/\s+/)
  const lines = []
  let line = ''
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (ctx.measureText(t).width > W - 160 && line) {
      lines.push(line)
      line = w
    } else line = t
  }
  if (line) lines.push(line)
  lines.slice(0, 3).forEach((l, i) => ctx.fillText(l, W / 2, (img ? top + 60 : 640) + i * 112))
  ctx.font = 'italic 44px Georgia, serif'
  ctx.fillStyle = '#cbbfe0'
  ctx.fillText(byline, W / 2, H - 150, W - 160)
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88))
  if (!blob) return null
  return new Uint8Array(await blob.arrayBuffer())
}

function dayLabel(t) {
  return new Date(t).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

// Splits the story into chapters: the chat's own chapters when it has them,
// otherwise one per day (long days in parts).
export function planChapters(messages, chapters = []) {
  const idx = new Map(messages.map((m, i) => [m.id, i]))
  const real = chapters.filter((ch) => idx.has(ch.startId)).sort((a, b) => idx.get(a.startId) - idx.get(b.startId))
  const out = []
  if (real.length) {
    const first = idx.get(real[0].startId)
    if (first > 0) out.push({ title: 'Prologue', label: '', from: 0, to: first })
    real.forEach((ch, k) => {
      const from = idx.get(ch.startId)
      const end = idx.has(ch.endId) ? idx.get(ch.endId) + 1 : k + 1 < real.length ? idx.get(real[k + 1].startId) : messages.length
      const to = k + 1 < real.length ? Math.min(end, idx.get(real[k + 1].startId)) : end
      out.push({ title: ch.title || `Chapter ${ch.n}`, label: `Chapter ${ch.n ?? k + 1}`, summary: ch.summary, imageId: ch.imageId, from, to })
    })
    const lastEnd = out.at(-1).to
    if (lastEnd < messages.length) out.push({ title: 'Still being written', label: `Chapter ${(real.at(-1).n ?? real.length) + 1}`, from: lastEnd, to: messages.length })
    return out.filter((c) => c.to > c.from)
  }
  let start = 0
  let n = 0
  for (let i = 1; i <= messages.length; i += 1) {
    const newDay = i === messages.length || new Date(messages[i].createdAt).toDateString() !== new Date(messages[start].createdAt).toDateString()
    if (newDay || i - start >= 80) {
      n += 1
      out.push({ title: dayLabel(messages[start].createdAt), label: `Chapter ${n}`, from: start, to: i })
      start = i
    }
  }
  return out
}

export async function toEpub(data) {
  const userName = data.userName || 'You'
  const msgs = data.messages
    .filter((m) => m.sender === 'user' || m.sender === 'character' || m.sender === 'system')
    .map((m) => {
      const v = m.versions?.[m.versionIndex ?? 0] ?? m.versions?.[0] ?? {}
      return { ...m, text: stripHiddenTags(v.text ?? '').trim() }
    })
    .filter((m) => m.text || m.image)
  if (!msgs.length) throw new Error('There are no messages to put in a book yet.')
  const nameOf = (m) => (m.sender === 'user' ? userName : data.characters.find((c) => c.id === m.characterId)?.name ?? 'Someone')
  const pictures = (data.images ?? []).filter((i) => i.conversationId === data.conversation?.id && !SKIP_KINDS.has(i.kind) && (i.blob || i.dataUrl || i.src)).sort((a, b) => a.createdAt - b.createdAt)

  // Pack every picture once.
  const files = {}
  const manifest = []
  const packed = new Map()
  async function pack(img) {
    if (packed.has(img.id)) return packed.get(img.id)
    const got = await imageBytes(img)
    if (!got || !EXT[got.mime]) {
      packed.set(img.id, null)
      return null
    }
    const href = `images/${img.id.replace(/[^\w-]/g, '')}.${EXT[got.mime]}`
    files[`OEBPS/${href}`] = got.bytes
    manifest.push(`<item id="i-${img.id.replace(/[^\w-]/g, '')}" href="${href}" media-type="${got.mime}"/>`)
    packed.set(img.id, href)
    return href
  }

  // Pictures go after the message they belong to, or the last one before them.
  const chapterImages = new Set((data.conversation?.chapters ?? []).map((ch) => ch.imageId).filter(Boolean))
  const after = new Map()
  for (const img of pictures) {
    if (chapterImages.has(img.id)) continue
    let at = img.messageId && msgs.some((m) => m.id === img.messageId) ? img.messageId : null
    if (!at) at = [...msgs].reverse().find((m) => m.createdAt <= img.createdAt)?.id ?? msgs[0].id
    if (!after.has(at)) after.set(at, [])
    after.get(at).push(img)
  }

  const plan = planChapters(msgs, data.conversation?.chapters ?? [])
  const chapterFiles = []
  for (let k = 0; k < plan.length; k += 1) {
    const ch = plan[k]
    const parts = [`<section epub:type="chapter" id="c${k + 1}">`, `<h1>${ch.label ? `<span class="num">${esc(ch.label)}</span>` : ''}${esc(ch.title)}</h1>`]
    if (ch.imageId) {
      const img = (data.images ?? []).find((i) => i.id === ch.imageId)
      const href = img ? await pack(img) : null
      if (href) parts.push(`<figure class="opener"><img src="${href}" alt="${esc(ch.title)}"/></figure>`)
    }
    if (ch.summary) parts.push(`<p class="summary">${para(ch.summary)}</p>`)
    let lastDay = ''
    for (const m of msgs.slice(ch.from, ch.to)) {
      const day = new Date(m.createdAt).toDateString()
      if (day !== lastDay) {
        if (lastDay || ch.label === '' || !/^\w+day,/.test(ch.title)) parts.push(`<p class="day">${esc(dayLabel(m.createdAt))}</p>`)
        lastDay = day
      }
      if (m.sender === 'system') parts.push(`<p class="scene">${para(m.text)}</p>`)
      else if (m.text) parts.push(`<p class="msg ${m.sender === 'user' ? 'me' : 'them'}"><span class="who">${esc(nameOf(m))}</span> ${para(m.text)}</p>`)
      if (data.includeSensory)
        for (const n of m.sensory ?? []) {
          const t = n.versions ? (n.versions[n.versionIndex] ?? n.versions[0])?.text : n.text
          if (t) parts.push(`<p class="sense"><span>${esc(SENSE_LABEL[n.sense] ?? n.sense)}</span> ${para(stripHiddenTags(t))}</p>`)
        }
      for (const img of after.get(m.id) ?? []) {
        const href = await pack(img)
        if (!href) continue
        const cap = img.caption || (img.kind === 'comic' ? img.title : '') || ''
        parts.push(`<figure class="${img.kind === 'comic' ? 'comic' : 'pic'}"><img src="${href}" alt="${esc(cap || 'Picture')}"/>${cap ? `<figcaption>${esc(cap)}</figcaption>` : ''}</figure>`)
      }
    }
    parts.push('</section>')
    const file = `ch${k + 1}.xhtml`
    files[`OEBPS/${file}`] = strToU8(xhtml(ch.title, parts.join('\n')))
    chapterFiles.push({ file, title: ch.label && !/^Chapter/.test(ch.title) ? `${ch.label}: ${ch.title}` : ch.title })
  }

  const title = data.title || 'Our story'
  const people = (data.members ?? []).map((c) => c.name)
  const byline = people.length ? `${userName} & ${people.join(', ')}` : userName
  const coverPic = pictures.find((i) => chapterImages.has(i.id))?.src ?? pictures.find((i) => i.kind !== 'comic')?.src ?? null
  const cover = await makeCover(title, byline, coverPic).catch(() => null)
  if (cover) {
    files['OEBPS/images/cover.jpg'] = cover
    manifest.push('<item id="cover-image" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>')
  }
  const first = new Date(msgs[0].createdAt)
  const last = new Date(msgs.at(-1).createdAt)
  files['OEBPS/cover.xhtml'] = strToU8(
    xhtml(title, cover ? `<div class="cover"><img src="images/cover.jpg" alt="${esc(title)}"/></div>` : `<div class="cover-text"><h1>${esc(title)}</h1><p>${esc(byline)}</p></div>`, 'cover'),
  )
  files['OEBPS/title.xhtml'] = strToU8(
    xhtml(
      title,
      `<section class="titlepage" epub:type="titlepage"><h1>${esc(title)}</h1><p class="by">${esc(byline)}</p><p class="dates">${esc(first.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }))}${
        first.toDateString() === last.toDateString() ? '' : ` – ${esc(last.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }))}`
      }</p><p class="note">A story told in text messages.</p></section>`,
      'frontmatter',
    ),
  )
  files['OEBPS/nav.xhtml'] = strToU8(
    xhtml('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${chapterFiles.map((c) => `<li><a href="${c.file}">${esc(c.title)}</a></li>`).join('')}</ol></nav>`, 'frontmatter'),
  )
  files['OEBPS/style.css'] = strToU8(BOOK_CSS)
  const id = `urn:uuid:${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  files['OEBPS/content.opf'] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${id}</dc:identifier>
<dc:title>${esc(title)}</dc:title>
<dc:creator>${esc(byline)}</dc:creator>
<dc:language>en</dc:language>
<meta property="dcterms:modified">${modified}</meta>
${cover ? '<meta name="cover" content="cover-image"/>' : ''}
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="style.css" media-type="text/css"/>
<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>
<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>
${chapterFiles.map((c, k) => `<item id="ch${k + 1}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('\n')}
${manifest.join('\n')}
</manifest>
<spine>
<itemref idref="cover" linear="no"/>
<itemref idref="title"/>
<itemref idref="nav"/>
${chapterFiles.map((_, k) => `<itemref idref="ch${k + 1}"/>`).join('\n')}
</spine>
</package>`)
  const zip = zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
    ...files,
  })
  return { blob: new Blob([zip], { type: 'application/epub+zip' }), chapters: chapterFiles.length, pictures: [...packed.values()].filter(Boolean).length }
}

const BOOK_CSS = `
body { font-family: Georgia, "Iowan Old Style", serif; line-height: 1.5; margin: 0 5%; }
h1 { font-weight: normal; text-align: center; margin: 2em 0 1em; font-size: 1.8em; }
h1 .num { display: block; font-size: 0.45em; letter-spacing: 0.2em; text-transform: uppercase; color: #777; margin-bottom: 0.6em; }
.summary { font-style: italic; text-align: center; color: #555; margin: 0 8% 2em; }
.day { text-align: center; font-size: 0.8em; letter-spacing: 0.12em; text-transform: uppercase; color: #888; margin: 2em 0 1em; }
.msg { margin: 0 0 0.7em; text-indent: 0; }
.msg .who { font-variant: small-caps; font-weight: bold; letter-spacing: 0.03em; }
.msg.them .who { color: #6a1b9a; }
.msg.me .who { color: #1a56c4; }
.scene { font-style: italic; text-align: center; color: #555; margin: 1.2em 6%; }
.sense { font-size: 0.9em; font-style: italic; color: #666; margin: 0 0 0.7em 1.5em; }
.sense span { font-style: normal; font-variant: small-caps; }
figure { margin: 1.4em 0; text-align: center; page-break-inside: avoid; }
figure img { max-width: 100%; max-height: 80vh; }
figure.opener img { width: 100%; }
figcaption { font-style: italic; font-size: 0.9em; color: #555; margin-top: 0.4em; }
.cover { text-align: center; margin: 0; padding: 0; }
.cover img { max-width: 100%; max-height: 100vh; }
.cover-text, .titlepage { text-align: center; margin-top: 30%; }
.titlepage h1 { font-size: 2.2em; margin: 0 0 0.6em; }
.titlepage .by { font-style: italic; font-size: 1.2em; }
.titlepage .dates, .titlepage .note { color: #777; font-size: 0.9em; }
nav ol { list-style: none; padding: 0; }
nav li { margin: 0.5em 0; }
`
