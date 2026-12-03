// Chat export to TXT, XML, HTML, PDF and an illustrated EPUB book (ebook.js).
import { stripHiddenTags } from './main.js'

const SENSE_LABEL = { see: 'See', smell: 'Smell', taste: 'Taste', touch: 'Touch', hear: 'Hear' }

function rows({ messages, characters, userName }) {
  return messages.map((m) => {
    const v = m.versions[m.versionIndex] ?? m.versions[0]
    const name =
      m.sender === 'user' ? userName : m.sender === 'system' ? 'System' : characters.find((c) => c.id === m.characterId)?.name ?? 'Someone'
    return {
      id: m.id,
      sender: m.sender,
      name,
      time: new Date(m.createdAt),
      text: stripHiddenTags(v?.text ?? ''),
      forward: m.forward,
      pinned: !!m.pinned,
      starred: !!m.starred,
      reaction: m.reaction ?? '',
      sensory: (m.sensory ?? []).map((n) => ({ sense: n.sense, text: n.versions ? (n.versions[n.versionIndex] ?? n.versions[0])?.text ?? '' : n.text ?? '' })),
      image: m.image,
    }
  })
}

function stamp(d) {
  return d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function safeName(title) {
  return (title || 'chat').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'chat'
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

function toText(data) {
  const lines = [data.title, `Exported ${stamp(new Date())}`, '']
  for (const r of rows(data)) {
    const marks = [r.pinned ? '[pinned]' : '', r.starred ? '[starred]' : '', r.reaction ? `[${r.reaction}]` : ''].filter(Boolean).join(' ')
    if (r.sender === 'system') {
      lines.push(`— ${r.text} —`)
      continue
    }
    lines.push(`[${stamp(r.time)}] ${r.name}:${marks ? ` ${marks}` : ''}`)
    if (r.forward) lines.push(`  ${r.forward.from} said: "${r.forward.text}"`)
    if (r.image) lines.push('  (photo)')
    if (r.text) lines.push(...r.text.split('\n').map((l) => `  ${l}`))
    for (const s of data.includeSensory ? r.sensory : []) lines.push(`  (${SENSE_LABEL[s.sense] ?? s.sense}) ${s.text}`)
    lines.push('')
  }
  return lines.join('\n')
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])

function toXml(data) {
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<conversation title="${esc(data.title)}" exported="${new Date().toISOString()}">`,
    '  <participants>',
    `    <participant id="user" name="${esc(data.userName)}" role="user"/>`,
    ...data.members.map((c) => `    <participant id="${esc(c.id)}" name="${esc(c.name)}" role="character">${esc(c.description)}</participant>`),
    '  </participants>',
    '  <messages>',
  ]
  for (const r of rows(data)) {
    const attrs = [
      `id="${esc(r.id)}"`,
      `sender="${esc(r.sender)}"`,
      `name="${esc(r.name)}"`,
      `time="${r.time.toISOString()}"`,
      r.pinned ? 'pinned="true"' : '',
      r.starred ? 'starred="true"' : '',
      r.reaction ? `reaction="${esc(r.reaction)}"` : '',
    ]
      .filter(Boolean)
      .join(' ')
    out.push(`    <message ${attrs}>`)
    if (r.forward) out.push(`      <forward from="${esc(r.forward.from)}">${esc(r.forward.text)}</forward>`)
    out.push(`      <text>${esc(r.text)}</text>`)
    for (const s of data.includeSensory ? r.sensory : []) out.push(`      <sensory sense="${esc(s.sense)}">${esc(s.text)}</sensory>`)
    out.push('    </message>')
  }
  out.push('  </messages>', '</conversation>')
  return out.join('\n')
}

function richHtml(text) {
  return esc(text)
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>')
}

function toHtml(data) {
  const body = rows(data)
    .map((r) => {
      if (r.sender === 'system') return `<div class="sys">${esc(r.text)}</div>`
      const mine = r.sender === 'user'
      const fwd = r.forward
        ? `<div class="fwd"><div class="from">${esc(r.forward.from)} said:</div><div class="box">${richHtml(r.forward.text)}</div></div>`
        : ''
      const img = r.image && r.image.startsWith('data:') ? `<img src="${r.image}" alt="">` : ''
      const sens = (data.includeSensory ? r.sensory : [])
        .map((s) => `<div class="sense"><b>${esc(SENSE_LABEL[s.sense] ?? s.sense)}</b> ${richHtml(s.text)}</div>`)
        .join('')
      const marks = `${r.pinned ? ' 📌' : ''}${r.starred ? ' ⭐' : ''}${r.reaction ? ` ${esc(r.reaction)}` : ''}`
      return `<div class="row ${mine ? 'me' : ''}"><div class="b"><div class="n">${esc(r.name)}</div>${fwd}${img}<div class="t">${richHtml(r.text)}</div><div class="m">${stamp(r.time)}${marks}</div></div>${sens}</div>`
    })
    .join('\n')
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(data.title)}</title>
<style>
body{margin:0;background:#f7f2fa;font:16px/1.4 Roboto,system-ui,sans-serif;color:#1f1f1f}
main{max-width:640px;margin:0 auto;padding:16px}
h1{font-size:20px;font-weight:500;margin:8px 0 2px}
.sub{color:#5f6368;font-size:13px;margin-bottom:16px}
.row{display:flex;flex-direction:column;align-items:flex-start;margin:6px 0}
.row.me{align-items:flex-end}
.b{max-width:80%;background:#f0f0f2;border-radius:18px 18px 18px 4px;padding:8px 12px}
.me .b{background:#d3e3fd;border-radius:18px 18px 4px 18px}
.n{font-size:12px;font-weight:500;color:#7b1fa2}
.t{white-space:normal;word-wrap:break-word}
.m{font-size:11px;color:#5f6368;margin-top:4px;text-align:right}
.sys{text-align:center;color:#5f6368;font-size:13px;margin:12px}
.fwd .from{font-size:12px;color:#5f6368}.fwd .box{border-left:3px solid #9aa0a6;background:#ffffff99;border-radius:10px;padding:6px 10px;margin:4px 0}
.sense{max-width:80%;font-size:13px;font-style:italic;color:#5f6368;margin:4px 8px}
img{max-width:220px;border-radius:12px;display:block;margin:4px 0}
</style></head><body><main><h1>${esc(data.title)}</h1><div class="sub">Exported ${esc(stamp(new Date()))}</div>
${body}
</main></body></html>`
}

function latin1(text) {
  return String(text ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '')
}

async function toPdf(data) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const margin = 40
  const maxBubble = (W - margin * 2) * 0.78
  let y = margin
  const newPage = () => {
    doc.addPage()
    y = margin
  }
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text(latin1(data.title), margin, y + 4)
  y += 22
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(95, 99, 104)
  doc.text(latin1(`Exported ${stamp(new Date())}`), margin, y)
  y += 18
  for (const r of rows(data)) {
    doc.setFontSize(11)
    if (r.sender === 'system') {
      if (y + 20 > H - margin) newPage()
      doc.setTextColor(95, 99, 104)
      doc.setFont('helvetica', 'italic')
      doc.text(latin1(r.text), W / 2, y + 10, { align: 'center', maxWidth: W - margin * 2 })
      doc.setFont('helvetica', 'normal')
      y += 22
      continue
    }
    const mine = r.sender === 'user'
    const body = latin1(`${r.forward ? `${r.forward.from} said: "${r.forward.text}"\n` : ''}${r.text || (r.image ? '(photo)' : '')}`)
    const lines = doc.splitTextToSize(body, maxBubble - 20)
    const lineH = 14
    const bubbleW = Math.min(maxBubble, Math.max(90, ...lines.map((l) => doc.getTextWidth(l) + 20)))
    let start = 0
    while (start < lines.length) {
      const room = Math.max(1, Math.floor((H - margin - y - 34) / lineH))
      if (room < 2 && start === 0) {
        newPage()
        continue
      }
      const chunk = lines.slice(start, start + room)
      const h = chunk.length * lineH + 30
      const x = mine ? W - margin - bubbleW : margin
      if (mine) doc.setFillColor(211, 227, 253)
      else doc.setFillColor(240, 240, 242)
      doc.roundedRect(x, y, bubbleW, h, 10, 10, 'F')
      doc.setFontSize(8)
      doc.setTextColor(123, 31, 162)
      doc.text(latin1(r.name), x + 10, y + 12)
      doc.setFontSize(11)
      doc.setTextColor(31, 31, 31)
      doc.text(chunk, x + 10, y + 26)
      doc.setFontSize(7)
      doc.setTextColor(95, 99, 104)
      const marks = `${r.pinned ? ' [pinned]' : ''}${r.starred ? ' [starred]' : ''}`
      doc.text(latin1(`${stamp(r.time)}${marks}`), x + bubbleW - 8, y + h - 6, { align: 'right' })
      y += h + 8
      start += chunk.length
      if (start < lines.length) newPage()
    }
    if (data.includeSensory) {
      for (const s of r.sensory) {
        doc.setFont('helvetica', 'italic')
        doc.setFontSize(9)
        doc.setTextColor(95, 99, 104)
        const sl = doc.splitTextToSize(latin1(`${SENSE_LABEL[s.sense] ?? s.sense}: ${s.text}`), maxBubble)
        for (const line of sl) {
          if (y + 12 > H - margin) newPage()
          doc.text(line, mine ? W - margin - maxBubble : margin + 6, y + 9)
          y += 12
        }
        y += 6
        doc.setFont('helvetica', 'normal')
      }
    }
  }
  return doc.output('blob')
}

export async function exportChat(format, data) {
  const name = safeName(data.title)
  if (format === 'txt') download(new Blob([toText(data)], { type: 'text/plain;charset=utf-8' }), `${name}.txt`)
  else if (format === 'xml') download(new Blob([toXml(data)], { type: 'application/xml;charset=utf-8' }), `${name}.xml`)
  else if (format === 'html') download(new Blob([toHtml(data)], { type: 'text/html;charset=utf-8' }), `${name}.html`)
  else if (format === 'pdf') download(await toPdf(data), `${name}.pdf`)
  else if (format === 'epub') {
    const { toEpub } = await import('./ebook.js')
    const book = await toEpub(data)
    download(book.blob, `${name}.epub`)
    return book
  }
}

export const _test = { toText, toXml, toHtml, latin1 }
