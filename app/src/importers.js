// Reads whatever the user hands the Import screen and turns it into material
// for the AI: conversations (each message tagged with who sent it and whether
// it was the user's own), loose text, photos and character cards.
//
// readSources(file) returns a list, because one data download (a ZIP from
// Facebook, Instagram, TikTok, X, Telegram, Snapchat, Google...) can hold
// hundreds of conversations; each becomes its own pickable source.
import { Unzip, UnzipInflate } from 'fflate'
import { fileToDataUrl, completeOnce } from './main.js'

const MAX_TEXT = 400000
const dec = new TextDecoder()

// ---------- small helpers ----------
// Facebook and Instagram exports store UTF-8 bytes as Latin-1 escapes.
export function fixMojibake(s) {
  if (typeof s !== 'string' || !/[Â-ô][\u0080-¿]/.test(s)) return s
  try {
    return decodeURIComponent(escape(s))
  } catch {
    return s
  }
}
function stripHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script,style,noscript').forEach((n) => n.remove())
  return (doc.body?.innerText || doc.body?.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
}
function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell || row.length) rows.push([...row, cell])
  const [head = [], ...body] = rows.filter((r) => r.some((c) => c.trim()))
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])))
}
const time = (v) => {
  const n = typeof v === 'number' ? v : Date.parse(v)
  return Number.isFinite(n) ? n : 0
}
let uid = 0
function chat({ name, label, messages, title, platform, owner, group }) {
  const msgs = messages.filter((m) => m.text && String(m.text).trim()).map((m) => ({ ...m, text: String(m.text) }))
  const people = [...new Set(msgs.map((m) => m.sender))]
  return {
    id: `src-${(uid += 1)}-${Date.now()}`,
    name,
    kind: 'chat',
    platform,
    group,
    title: title || people.filter((p) => p !== owner).join(', ') || name,
    label: label ?? `${msgs.length} messages · ${people.join(', ')}`,
    messages: msgs,
    people,
    owner,
    selected: true,
  }
}

// ---------- conversation formats ----------
function smsBackup(xml, name) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const byContact = new Map()
  const push = (contact, msg) => {
    if (!byContact.has(contact)) byContact.set(contact, [])
    byContact.get(contact).push(msg)
  }
  for (const n of doc.querySelectorAll('sms')) {
    const body = n.getAttribute('body')
    if (!body) continue
    const contact = n.getAttribute('contact_name') || n.getAttribute('address') || 'Them'
    const mine = n.getAttribute('type') === '2'
    push(contact, { sender: mine ? 'Me' : contact, text: body, time: Number(n.getAttribute('date')) || 0, mine })
  }
  for (const n of doc.querySelectorAll('mms')) {
    const text = [...n.querySelectorAll('part')]
      .filter((p) => (p.getAttribute('ct') ?? '').startsWith('text/plain'))
      .map((p) => p.getAttribute('text'))
      .filter(Boolean)
      .join(' ')
    if (!text) continue
    const contact = n.getAttribute('contact_name') || n.getAttribute('address') || 'Them'
    const mine = n.getAttribute('msg_box') === '2'
    push(contact, { sender: mine ? 'Me' : contact, text, time: Number(n.getAttribute('date')) || 0, mine })
  }
  return [...byContact.entries()].map(([contact, msgs]) =>
    chat({ name, title: contact, platform: 'sms', owner: 'Me', group: byContact.size > 1 ? name : undefined, messages: msgs.sort((a, b) => a.time - b.time) }),
  )
}

function metaThread(json) {
  if (!Array.isArray(json?.messages) || !json.messages.some((m) => 'sender_name' in m)) return null
  return {
    title: fixMojibake(json.title ?? ''),
    participants: (json.participants ?? []).map((p) => fixMojibake(p.name)),
    messages: json.messages
      .filter((m) => m.content || m.share?.share_text)
      .map((m) => ({ sender: fixMojibake(m.sender_name), text: fixMojibake(m.content ?? m.share?.share_text ?? ''), time: m.timestamp_ms ?? 0 })),
  }
}

function telegram(json, name) {
  const flat = (t) => (Array.isArray(t) ? t.map((p) => (typeof p === 'string' ? p : p.text ?? '')).join('') : String(t ?? ''))
  const owner = json.personal_information ? [json.personal_information.first_name, json.personal_information.last_name].filter(Boolean).join(' ') : undefined
  const chats = json.chats?.list ?? (json.messages ? [json] : [])
  return chats
    .filter((c) => c.messages?.length)
    .map((c) =>
      chat({
        name,
        platform: 'telegram',
        owner,
        group: chats.length > 1 ? name : undefined,
        title: c.name || 'Telegram chat',
        messages: c.messages.filter((m) => m.type === 'message').map((m) => ({ sender: m.from ?? 'Unknown', text: flat(m.text), time: time(m.date), mine: owner ? m.from === owner : undefined })),
      }),
    )
}

function discordExporter(json, name) {
  if (!Array.isArray(json?.messages) || !json.messages[0]?.author) return null
  return [
    chat({
      name,
      platform: 'discord',
      title: json.channel?.name ?? 'Discord chat',
      messages: json.messages.map((m) => ({ sender: m.author.nickname || m.author.name, text: m.content, time: time(m.timestamp) })),
    }),
  ]
}

function tiktok(json, name) {
  const dm = json?.['Direct Message']?.['Direct Messages']?.ChatHistory ?? json?.['Direct Messages']?.ChatHistory
  if (!dm || typeof dm !== 'object') return null
  const owner = json?.Profile?.['Profile Info']?.ProfileMap?.userName
  const keys = Object.keys(dm)
  return keys
    .map((k) =>
      chat({
        name,
        platform: 'tiktok',
        owner,
        group: keys.length > 1 ? name : undefined,
        title: k.replace(/^Chat History with\s*/i, '').replace(/:$/, ''),
        messages: (dm[k] ?? []).map((m) => ({ sender: m.From ?? 'Unknown', text: m.Content ?? '', time: time(m.Date), mine: owner ? m.From === owner : undefined })),
      }),
    )
    .filter((c) => c.messages.length)
}

function snapchat(json, name) {
  if (json?.['Received Saved Chat History'] || json?.['Sent Saved Chat History']) {
    const msgs = [
      ...(json['Received Saved Chat History'] ?? []).map((m) => ({ sender: m.From, text: m.Text ?? m.Content, time: time(m.Created) })),
      ...(json['Sent Saved Chat History'] ?? []).map((m) => ({ sender: 'Me', text: m.Text ?? m.Content, time: time(m.Created), mine: true })),
    ].sort((a, b) => a.time - b.time)
    const byFriend = new Map()
    for (const m of msgs) {
      const k = m.mine ? null : m.sender
      if (k && !byFriend.has(k)) byFriend.set(k, [])
    }
    return [chat({ name, platform: 'snapchat', owner: 'Me', messages: msgs })]
  }
  const keys = Object.keys(json ?? {}).filter((k) => Array.isArray(json[k]) && json[k][0] && ('IsSender' in json[k][0] || 'From' in json[k][0]))
  if (!keys.length) return null
  return keys
    .map((k) =>
      chat({
        name,
        platform: 'snapchat',
        owner: 'Me',
        group: keys.length > 1 ? name : undefined,
        title: k,
        messages: json[k]
          .filter((m) => (m['Media Type'] ?? 'TEXT') === 'TEXT')
          .map((m) => ({ sender: m.IsSender ? 'Me' : m.From ?? k, text: m.Content ?? m.Text ?? '', time: time(m.Created), mine: !!m.IsSender })),
      }),
    )
    .filter((c) => c.messages.length)
}

function googleChat(json, name, title) {
  if (!Array.isArray(json?.messages) || !json.messages[0]?.creator) return null
  return [
    chat({
      name,
      platform: 'googlechat',
      title,
      messages: json.messages.map((m) => ({ sender: m.creator?.name ?? m.creator?.email ?? 'Unknown', text: m.text ?? '', time: time(m.created_date) })),
    }),
  ]
}

function xArchive(js, accountJs, name) {
  const parse = (s) => JSON.parse(s.slice(s.indexOf('[')))
  let me = null
  try {
    me = parse(accountJs ?? '[]')[0]?.account
  } catch {
    /* account file missing */
  }
  const convs = parse(js)
  return convs
    .map((c) => {
      const list = c.dmConversation?.messages ?? []
      return chat({
        name,
        platform: 'x',
        owner: me ? `@${me.username}` : undefined,
        group: convs.length > 1 ? name : undefined,
        title: `Conversation ${c.dmConversation?.conversationId ?? ''}`,
        messages: list
          .map((m) => m.messageCreate)
          .filter(Boolean)
          .reverse()
          .map((m) => {
            const mine = me && m.senderId === me.accountId
            return { sender: mine ? `@${me.username}` : `User ${m.senderId}`, text: m.text, time: time(m.createdAt), mine: !!mine }
          }),
      })
    })
    .filter((c) => c.messages.length)
}

function reddit(rows, name) {
  if (rows[0] && 'username' in rows[0] && 'message' in rows[0]) {
    const byChannel = new Map()
    for (const r of rows) {
      const k = r.channel_name || r.channel_url || 'Reddit chat'
      if (!byChannel.has(k)) byChannel.set(k, [])
      byChannel.get(k).push({ sender: r.username, text: r.message, time: time(r.created_at) })
    }
    return [...byChannel.entries()].map(([k, msgs]) => chat({ name, platform: 'reddit', title: k, group: byChannel.size > 1 ? name : undefined, messages: msgs }))
  }
  if (rows[0] && 'from' in rows[0] && 'body' in rows[0]) {
    return [chat({ name, platform: 'reddit', title: 'Reddit messages', messages: rows.map((r) => ({ sender: r.from, text: r.body, time: time(r.date) })) })]
  }
  return null
}

function discordPackage(files, name) {
  let index = {}
  try {
    index = JSON.parse(dec.decode(files.get([...files.keys()].find((k) => /messages\/index\.json$/i.test(k)))))
  } catch {
    /* no index */
  }
  const out = []
  for (const [path, bytes] of files) {
    const m = /messages\/c?(\d+)\/messages\.(json|csv)$/i.exec(path)
    if (!m) continue
    const text = dec.decode(bytes)
    const rows = m[2] === 'json' ? JSON.parse(text) : parseCsv(text)
    out.push(
      chat({
        name,
        platform: 'discord',
        owner: 'Me',
        group: name,
        title: `${index[m[1]] ?? `Channel ${m[1]}`} (your messages only)`,
        messages: rows.map((r) => ({ sender: 'Me', text: r.Contents ?? r.contents ?? '', time: time(r.Timestamp ?? r.timestamp), mine: true })),
      }),
    )
  }
  return out
}

function whatsapp(text, name) {
  const re = /^‎?\[?(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AaPp]\.?\s?[Mm]\.?)?)\]?\s*(?:-|–)?\s*([^:]{1,60}):\s([\s\S]*)$/
  const out = []
  for (const line of text.split(/\r?\n/)) {
    const m = re.exec(line)
    if (m) out.push({ sender: m[3].replace(/^‎/, '').trim(), text: m[4].replace(/^‎/, ''), time: Date.parse(`${m[1]} ${m[2]}`) || 0 })
    else if (out.length && line.trim()) out[out.length - 1].text += `\n${line}`
  }
  const clean = out.filter((m) => !/^<(Media omitted|attached:)|image omitted|sticker omitted/i.test(m.text))
  return clean.length >= 3 ? [chat({ name, platform: 'whatsapp', title: name.replace(/^WhatsApp Chat (with|-)\s*/i, '').replace(/\.(txt|zip)$/i, ''), messages: clean })] : null
}

function line(text, name) {
  if (!/^\[LINE\]|^Chat history with/m.test(text.slice(0, 400))) return null
  const out = []
  for (const l of text.split(/\r?\n/)) {
    const m = /^(\d{1,2}:\d{2})\s*(?:\t|\s{2,})([^\t]+)\t(.+)$/.exec(l)
    if (m) out.push({ sender: m[2].trim(), text: m[3] })
  }
  return out.length ? [chat({ name, platform: 'line', messages: out })] : null
}

function imessageExport(text, name) {
  const blocks = text.split(/\r?\n\s*\r?\n/)
  const out = []
  for (const b of blocks) {
    const lines = b.split(/\r?\n/).filter((l) => l.trim())
    if (lines.length < 3 || !/\d{4}\s+\d{1,2}:\d{2}/.test(lines[0])) continue
    const sender = lines[1].trim()
    out.push({ sender, text: lines.slice(2).join('\n'), time: time(lines[0].replace(/\s*\(.*$/, '')), mine: sender === 'Me' })
  }
  return out.length >= 3 ? [chat({ name, platform: 'imessage', owner: 'Me', messages: out })] : null
}

// "Name: message" logs, Twitch/Kick chat logs "[12:00] name: msg", Discord copies.
function genericChat(text, name) {
  const re = /^(?:\[[^\]]{1,30}\]\s*)?([A-Za-z0-9_.@' -]{1,40}):\s+(.+)$/
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const out = []
  for (const l of lines) {
    const m = re.exec(l)
    if (m) out.push({ sender: m[1].trim(), text: m[2] })
  }
  return out.length >= 4 && out.length >= lines.length * 0.5 ? [chat({ name, platform: 'log', messages: out })] : null
}

function email(raw) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/)
  const header = (n) => new RegExp(`^${n}:\\s*(.+)$`, 'im').exec(head)?.[1]?.trim() ?? ''
  let body = rest.join('\n\n')
  const plain = /Content-Type:\s*text\/plain[\s\S]*?\r?\n\r?\n([\s\S]*?)(?:\r?\n--|$)/i.exec(body)
  if (plain) body = plain[1]
  else if (/<html|<div|<p/i.test(body)) body = stripHtml(body)
  body = body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
  return { from: header('From'), to: header('To'), subject: header('Subject'), date: header('Date'), body: body.trim() }
}

// ---------- character cards ----------
function cardFrom(json) {
  const d = json?.spec?.startsWith?.('chara_card') ? json.data : json
  if (!d || typeof d !== 'object') return null
  const nm = d.name ?? d.char_name ?? d.title
  if (!nm || !(d.first_mes || d.greeting || d.definition || d.personality || d.description || d.char_persona)) return null
  return {
    name: String(nm),
    description: String(d.description ?? d.title ?? d.char_persona ?? ''),
    personality: String(d.personality ?? d.char_persona ?? ''),
    scenario: String(d.scenario ?? d.world_scenario ?? ''),
    greeting: String(d.first_mes ?? d.greeting ?? d.char_greeting ?? ''),
    examples: String(d.mes_example ?? d.example_dialogue ?? d.definition ?? ''),
    // The card's lorebook, for the world book.
    book: d.character_book && typeof d.character_book === 'object' ? d.character_book : null,
    // Everything this app knows, when the card was made here.
    extra: d.extensions?.messages_app && typeof d.extensions.messages_app === 'object' ? d.extensions.messages_app : null,
  }
}
async function pngCard(file) {
  const buf = new Uint8Array(await file.arrayBuffer())
  let i = 8
  while (i + 8 < buf.length) {
    const len = (buf[i] << 24) | (buf[i + 1] << 16) | (buf[i + 2] << 8) | buf[i + 3]
    const type = String.fromCharCode(...buf.slice(i + 4, i + 8))
    if (type === 'tEXt' || type === 'iTXt') {
      const data = buf.slice(i + 8, i + 8 + len)
      const zero = data.indexOf(0)
      const key = dec.decode(data.slice(0, zero))
      if (key === 'chara' || key === 'ccv3') {
        let raw = dec.decode(data.slice(zero + 1)).replace(/^[\0]+/, '')
        if (type === 'iTXt') raw = raw.replace(/^[\0\w-]*\0[\0\w-]*\0/, '')
        try {
          return cardFrom(JSON.parse(dec.decode(Uint8Array.from(atob(raw.trim()), (c) => c.charCodeAt(0)))))
        } catch {
          return null
        }
      }
    }
    if (type === 'IEND') break
    i += 12 + len
  }
  return null
}

function jsonStrings(json, limit = 4000) {
  const out = []
  const walk = (v, key = '') => {
    if (out.length >= limit) return
    if (typeof v === 'string') {
      const s = fixMojibake(v).trim()
      if (s.length > 2 && !/^(https?:|data:|\d+$)/.test(s) && !/^(uri|href|url|id|media_id|thumbnail)$/i.test(key)) out.push(s)
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k)
  }
  walk(json)
  return [...new Set(out)].join('\n')
}

// ---------- ZIP data downloads ----------
const ZIP_TEXT = /\.(json|js|txt|csv|xml|html?|eml|mbox)$/i
const ZIP_SKIP = /(^|\/)(photos|videos|gifs|audio|files|stickers_used|media)\//i

async function unzipText(file, onProgress) {
  const files = new Map()
  const uz = new Unzip()
  uz.register(UnzipInflate)
  let total = 0
  uz.onfile = (f) => {
    if (!ZIP_TEXT.test(f.name) || (ZIP_SKIP.test(f.name) && !/\.json$/i.test(f.name))) return
    if ((f.originalSize ?? 0) > 80e6 || total > 400e6 || files.size > 6000) return
    const chunks = []
    f.ondata = (err, data, final) => {
      if (err) return
      chunks.push(data)
      total += data.length
      if (final) {
        const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
        let at = 0
        for (const c of chunks) {
          all.set(c, at)
          at += c.length
        }
        files.set(f.name, all)
      }
    }
    f.start()
  }
  const reader = file.stream().getReader()
  let read = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      uz.push(new Uint8Array(0), true)
      break
    }
    read += value.length
    uz.push(value)
    onProgress?.(read / file.size)
  }
  return files
}

async function readZip(file, onProgress) {
  const files = await unzipText(file, onProgress)
  const name = file.name
  const text = (k) => dec.decode(files.get(k))
  const keys = [...files.keys()]
  const out = []

  // Facebook / Messenger / Instagram: one folder per conversation.
  const metaThreads = new Map()
  for (const k of keys) {
    const m = /(?:^|\/)messages\/([^/]+)\/([^/]+)\/message_\d+\.json$/i.exec(k)
    if (!m) continue
    try {
      const t = metaThread(JSON.parse(text(k)))
      if (!t) continue
      const id = `${m[1]}/${m[2]}`
      const cur = metaThreads.get(id) ?? { ...t, messages: [] }
      cur.messages.push(...t.messages)
      metaThreads.set(id, cur)
    } catch {
      /* skip broken file */
    }
  }
  if (metaThreads.size) {
    const platform = keys.some((k) => /instagram/i.test(k)) ? 'instagram' : 'facebook'
    for (const t of metaThreads.values())
      out.push(chat({ name, platform, group: name, title: t.title || t.participants.join(', '), messages: t.messages.sort((a, b) => a.time - b.time) }))
  }
  // X / Twitter archive.
  const xDm = keys.filter((k) => /direct-messages(-group)?\.js$/i.test(k))
  for (const k of xDm) {
    try {
      out.push(...xArchive(text(k), keys.find((x) => /data\/account\.js$/i.test(x)) ? text(keys.find((x) => /data\/account\.js$/i.test(x))) : null, name))
    } catch {
      /* skip */
    }
  }
  // Everything else, file by file.
  if (keys.some((k) => /messages\/c?\d+\/messages\.(json|csv)$/i.test(k))) out.push(...discordPackage(files, name))
  for (const k of keys) {
    if (/messages\/[^/]+\/[^/]+\/message_\d+\.json$/i.test(k) || /direct-messages/i.test(k) || /messages\/c?\d+\/messages\./i.test(k)) continue
    const base = k.split('/').pop()
    try {
      if (/^result\.json$/i.test(base)) out.push(...telegram(JSON.parse(text(k)), name))
      else if (/^user_data(_tiktok)?\.json$/i.test(base)) out.push(...(tiktok(JSON.parse(text(k)), name) ?? []))
      else if (/^chat_history\.json$/i.test(base)) out.push(...(snapchat(JSON.parse(text(k)), name) ?? []))
      else if (/Google Chat\/.+\/messages\.json$/i.test(k)) out.push(...(googleChat(JSON.parse(text(k)), name, k.split('/').at(-2)) ?? []))
      else if (/^(chat_history|messages)\.csv$/i.test(base)) out.push(...(reddit(parseCsv(text(k)), name) ?? []))
      else if (/^_chat\.txt$|whatsapp.*\.txt$/i.test(base)) out.push(...(whatsapp(text(k), name) ?? []))
      else if (/\.xml$/i.test(base) && /<smses|<sms /.test(text(k).slice(0, 2000))) out.push(...smsBackup(text(k), name))
    } catch {
      /* skip */
    }
  }
  // A small zip of loose files: read each one like a normal upload.
  if (!out.length && keys.length <= 40) {
    for (const k of keys) out.push(...(await readSources(new File([files.get(k)], k.split('/').pop()))))
  }
  if (!out.length) return [{ id: `src-${(uid += 1)}`, name, kind: 'error', label: 'No conversations found in this ZIP. Is it the right download (JSON format)?' }]
  markOwner(out)
  for (const s of out) s.group = s.group ?? (out.length > 1 ? name : undefined)
  // Big downloads: let the user pick conversations instead of using all.
  if (out.length > 3) for (const s of out) s.selected = false
  return out
}

// The account owner shows up in nearly every conversation of a download.
function markOwner(sources) {
  const chats = sources.filter((s) => s.kind === 'chat')
  if (chats.length < 2 || chats.some((s) => s.owner)) return
  const counts = new Map()
  for (const s of chats) for (const p of s.people) counts.set(p, (counts.get(p) ?? 0) + 1)
  const [top, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? []
  if (top && n >= Math.max(2, chats.length * 0.6)) for (const s of chats) s.owner = top
}

// ---------- entry point ----------
export async function readSources(file, onProgress) {
  const name = file.name
  const lower = name.toLowerCase()
  const base = { id: `src-${(uid += 1)}-${file.size}`, name, size: file.size }
  try {
    if (lower.endsWith('.zip') || file.type === 'application/zip') return await readZip(file, onProgress)
    if (file.type.startsWith('video/') || file.type.startsWith('audio/') || /\.(mp4|mov|webm|mkv|m4a|mp3|wav|ogg|aac|flac)$/.test(lower))
      return [{ ...base, kind: 'media', label: `${file.type.startsWith('audio/') ? 'Audio' : 'Video'} · ready to transcribe`, file }]
    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic)$/.test(lower)) {
      if (lower.endsWith('.png')) {
        const card = await pngCard(file)
        if (card) return [{ ...base, kind: 'card', label: `Character card: ${card.name}`, card, photo: await fileToDataUrl(file) }]
      }
      return [{ ...base, kind: 'photo', label: 'Photo', photo: await fileToDataUrl(file) }]
    }
    const text = (await file.text()).slice(0, MAX_TEXT)
    if (lower.endsWith('.js') && /direct-messages/i.test(lower)) return xArchive(text, null, name)
    if (lower.endsWith('.json') || /^\s*[[{]/.test(text)) {
      try {
        const json = JSON.parse(text)
        const card = cardFrom(json)
        if (card) return [{ ...base, kind: 'card', label: `Character card: ${card.name}`, card }]
        const meta = metaThread(json)
        if (meta) return [chat({ name, platform: 'facebook', title: meta.title, messages: meta.messages.sort((a, b) => a.time - b.time) })]
        const found =
          (json.chats || (json.messages && json.messages[0]?.from_id) ? telegram(json, name) : null) ??
          discordExporter(json, name) ??
          tiktok(json, name) ??
          snapchat(json, name) ??
          googleChat(json, name, 'Google Chat')
        if (found?.length) {
          markOwner(found)
          return found
        }
        return [{ ...base, kind: 'text', label: 'Data export', text: jsonStrings(json) }]
      } catch {
        /* not JSON after all */
      }
    }
    if (lower.endsWith('.xml') && /<smses|<sms /.test(text)) return smsBackup(text, name)
    if (lower.endsWith('.csv')) {
      const r = reddit(parseCsv(text), name)
      if (r) return r
      return [{ ...base, kind: 'text', label: 'Spreadsheet', text: text.replace(/,/g, ' , ') }]
    }
    if (lower.endsWith('.eml') || /^(From|Received|Return-Path|Delivered-To):/m.test(text.slice(0, 2000))) {
      const e = email(text)
      return [{ ...base, kind: 'email', label: `Email: ${e.subject || '(no subject)'}`, text: `From: ${e.from}\nTo: ${e.to}\nDate: ${e.date}\nSubject: ${e.subject}\n\n${e.body}` }]
    }
    if (lower.endsWith('.mbox')) {
      const mails = text.split(/\r?\nFrom .+\r?\n/).slice(0, 300).map(email)
      return [{ ...base, kind: 'email', label: `Mailbox · ${mails.length} emails`, text: mails.map((e) => `From: ${e.from}\nSubject: ${e.subject}\n${e.body.slice(0, 3000)}`).join('\n\n---\n\n') }]
    }
    if (/\.(html?|xhtml)$/.test(lower) || /<html|<body|<div/i.test(text.slice(0, 500))) return [{ ...base, kind: 'text', label: 'Web page / HTML export', text: stripHtml(text) }]
    const parsed = whatsapp(text, name) ?? line(text, name) ?? imessageExport(text, name) ?? genericChat(text, name)
    if (parsed) return parsed
    return [{ ...base, kind: 'text', label: 'Text', text }]
  } catch (err) {
    return [{ ...base, kind: 'error', label: `Could not read: ${err instanceof Error ? err.message : err}` }]
  }
}
export async function readSource(file) {
  return (await readSources(file))[0]
}

// ---------- screenshots ----------
// A vision model reads chat screenshots from any app. Bubbles on the right
// (or in the sender colour) are the phone owner's own messages.
export async function readScreenshots(settings, photos, themName, onStatus) {
  const messages = []
  for (let i = 0; i < photos.length; i += 1) {
    onStatus?.(`Reading screenshot ${i + 1} of ${photos.length}…`)
    const out = await completeOnce(
      settings,
      'You read screenshots of chat conversations from any messaging app and transcribe them exactly. Return only JSON.',
      'Transcribe every message bubble in this screenshot from top to bottom as a JSON array: [{"side":"left" or "right","sender":"name shown above the bubble, or empty","text":"exact text with emoji"}]. Bubbles on the right, or in the app\'s "sent" colour, are the phone owner\'s own messages. Skip timestamps, reactions and system notices.',
      1800,
      { image: photos[i], validate: (v) => v.includes('['), maxAttempts: 4 },
    )
    try {
      const list = JSON.parse(out.slice(out.indexOf('['), out.lastIndexOf(']') + 1))
      for (const m of list) {
        if (!m?.text) continue
        const mine = m.side === 'right'
        messages.push({ sender: mine ? 'Me' : m.sender?.trim() || themName || 'Them', text: m.text, mine })
      }
    } catch {
      /* unreadable screenshot */
    }
  }
  return chat({ name: `${photos.length} screenshot${photos.length > 1 ? 's' : ''}`, platform: 'screenshots', owner: 'Me', messages })
}

// ---------- who's who ----------
// Works out roles: 'me' for the user, 'them' for the person being imported,
// 'other' for everyone else.
export function autoRoles(sources, { aliases = [], target = '' }) {
  const mine = new Set(['me', 'you', ...aliases.map((a) => a.trim().toLowerCase()).filter(Boolean)])
  const counts = new Map()
  const owners = new Set()
  for (const s of sources)
    if (s.kind === 'chat' && s.selected) {
      if (s.owner) owners.add(s.owner)
      for (const m of s.messages) {
        if (m.mine) owners.add(m.sender)
        counts.set(m.sender, (counts.get(m.sender) ?? 0) + 1)
      }
    }
  const roles = {}
  const t = target.trim().toLowerCase()
  for (const p of counts.keys()) roles[p] = owners.has(p) || mine.has(p.toLowerCase()) ? 'me' : 'other'
  const named = t && [...counts.keys()].find((p) => roles[p] !== 'me' && (p.toLowerCase() === t || p.toLowerCase().includes(t) || t.includes(p.toLowerCase())))
  const top = named || [...counts.entries()].filter(([p]) => roles[p] !== 'me').sort((a, b) => b[1] - a[1])[0]?.[0]
  if (top) roles[top] = 'them'
  return roles
}

// Picks the conversations in a big download that involve the person.
export function threadsWith(sources, name) {
  const n = name.trim().toLowerCase()
  if (!n) return sources
  const first = n.split(/\s+/)[0]
  return sources.map((s) =>
    s.kind === 'chat' && s.group ? { ...s, selected: s.selected || [s.title, ...s.people].some((p) => String(p).toLowerCase().includes(first)) } : s,
  )
}

// ---------- links ----------
export const PLATFORMS = [
  { id: 'facebook', label: 'Facebook', icon: '📘', placeholder: 'facebook.com/their.name' },
  { id: 'messenger', label: 'Messenger', icon: '💬', placeholder: 'm.me/their.name' },
  { id: 'instagram', label: 'Instagram', icon: '📸', placeholder: '@handle or link' },
  { id: 'tiktok', label: 'TikTok', icon: '🎵', placeholder: '@handle or video link' },
  { id: 'youtube', label: 'YouTube', icon: '▶️', placeholder: 'channel or video link' },
  { id: 'twitch', label: 'Twitch', icon: '🟣', placeholder: 'twitch.tv/name' },
  { id: 'kick', label: 'Kick', icon: '🟢', placeholder: 'kick.com/name' },
  { id: 'x', label: 'X / Twitter', icon: '✖️', placeholder: '@handle' },
  { id: 'clapper', label: 'Clapper', icon: '👏', placeholder: '@handle' },
  { id: 'characterai', label: 'Character.AI', icon: '🤖', placeholder: 'character link or creator' },
  { id: 'other', label: 'Other', icon: '🔗', placeholder: 'any other link' },
]

export function handleFrom(value) {
  const v = value.trim()
  if (!v) return ''
  const at = /@([\w.]{2,40})/.exec(v)?.[1]
  if (at) return at
  try {
    const u = new URL(v.startsWith('http') ? v : `https://${v}`)
    const seg = u.pathname.split('/').filter(Boolean)
    return (seg[0] === 'c' || seg[0] === 'user' || seg[0] === 'channel' ? seg[1] : seg[0]) ?? v
  } catch {
    return v
  }
}

export async function linkDetails(platform, value) {
  const v = value.trim()
  if (!/^https?:\/\//.test(v)) return ''
  const endpoints = {
    youtube: `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(v)}`,
    tiktok: `https://www.tiktok.com/oembed?url=${encodeURIComponent(v)}`,
  }
  const url = endpoints[platform]
  if (!url) return ''
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return ''
    const j = await res.json()
    return [j.author_name && `Author: ${j.author_name}`, j.title && `Title: ${j.title}`].filter(Boolean).join(' · ')
  } catch {
    return ''
  }
}

// ---------- corpus for the AI ----------
// Their own words first (that is where their voice lives), then back-and-forth
// for context, spoken transcripts, then everything else.
export function buildCorpus({ sources, roles, themName, pasted, links, research, budget = 70000 }) {
  const parts = []
  if (research) parts.push(`RESEARCH FROM THE WEB:\n${research}`)
  const chats = sources.filter((s) => s.kind === 'chat' && s.selected !== false)
  const theirs = []
  const mine = []
  const spoken = []
  const dialogue = []
  for (const s of chats)
    for (const m of s.messages) {
      const role = m.mine ? 'me' : roles[m.sender] ?? 'other'
      const who = role === 'them' ? themName : role === 'me' ? 'Me' : m.sender
      if (role === 'them') (s.platform === 'transcript' ? spoken : theirs).push(m.text)
      if (role === 'me') mine.push(m.text)
      dialogue.push(`${who}: ${m.text}`)
    }
  if (theirs.length) {
    const step = Math.max(1, Math.floor(theirs.length / 450))
    parts.push(`MESSAGES WRITTEN BY ${themName} (verbatim, oldest to newest):\n${theirs.filter((_, i) => i % step === 0).slice(0, 450).map((t) => `- ${t.replace(/\n/g, ' ')}`).join('\n')}`)
  }
  // The user's own side, spread over the whole history: what they told them.
  if (mine.length) {
    const step = Math.max(1, Math.floor(mine.length / 220))
    parts.push(`MESSAGES WRITTEN BY Me, THE USER (sampled, oldest to newest):\n${mine.filter((_, i) => i % step === 0).slice(0, 220).map((t) => `- ${t.replace(/\n/g, ' ').slice(0, 300)}`).join('\n')}`)
  }
  if (spoken.length) parts.push(`WORDS SPOKEN BY ${themName} IN VIDEOS (verbatim transcript lines):\n${spoken.slice(0, 400).map((t) => `- ${t}`).join('\n')}`)
  for (const s of sources.filter((x) => x.platform === 'transcript' && x.selected !== false && x.notes)) parts.push(`DELIVERY NOTES FOR "${s.title}":\n${s.notes}`)
  if (dialogue.length) parts.push(`CONVERSATION EXCERPTS (shows how they banter with others):\n${dialogue.slice(-220).join('\n')}`)
  if (pasted.trim()) parts.push(`PASTED MATERIAL:\n${pasted.trim()}`)
  for (const s of sources) if ((s.kind === 'text' || s.kind === 'email') && s.selected !== false) parts.push(`FILE "${s.name}" (${s.label}):\n${(s.text ?? '').slice(0, 15000)}`)
  for (const s of sources)
    if (s.kind === 'card') {
      const c = s.card
      parts.push(`CHARACTER CARD "${c.name}":\nDescription: ${c.description}\nPersonality: ${c.personality}\nScenario: ${c.scenario}\nGreeting: ${c.greeting}\nExample dialogue: ${c.examples}`)
    }
  const linkLines = (links ?? []).filter((l) => l.value.trim()).map((l) => `${l.label}: ${l.value.trim()} (handle: ${handleFrom(l.value)})${l.details ? ` · ${l.details}` : ''}`)
  if (linkLines.length) parts.push(`PROFILES AND LINKS:\n${linkLines.join('\n')}`)
  let text = parts.join('\n\n====\n\n')
  if (text.length > budget) text = `${text.slice(0, budget)}\n[...trimmed]`
  return { text, theirCount: theirs.length + spoken.length, mineCount: mine.length, examples: pickExamples([...theirs, ...spoken]) }
}

function pickExamples(list) {
  const clean = list.map((t) => t.trim()).filter((t) => t.length > 3 && t.length < 280 && !/^https?:/.test(t))
  if (clean.length <= 16) return clean
  const step = clean.length / 16
  return Array.from({ length: 16 }, (_, i) => clean[Math.floor(i * step)])
}

// Was this material about a real person? Chats, emails, transcripts and
// screenshots come from real life; character cards do not.
export function looksReal(sources) {
  return sources.some((s) => s.selected !== false && (s.kind === 'chat' || s.kind === 'email' || s.kind === 'media'))
}

// ---------- step-by-step guides for getting chats out of each app ----------
export const CHAT_GUIDES = [
  {
    id: 'messenger',
    icon: '💬',
    label: 'Messenger / Facebook',
    accept: '.zip,.json',
    steps: [
      'Facebook app → Menu → Settings & privacy → Settings → Accounts Center.',
      'Your information and permissions → Download your information → Download or transfer information.',
      'Pick your profile → Specific types of information → Messages.',
      'Download to device. Format: JSON. Media quality: Low (smaller file). Create files.',
      'When it is ready (minutes to a few hours), download the ZIP and upload it here. Pick their conversation from the list.',
      'End-to-end encrypted chats: Messenger → Settings → Privacy & safety → End-to-end encrypted chats → Message storage → Download secure storage data.',
    ],
  },
  {
    id: 'instagram',
    icon: '📸',
    label: 'Instagram',
    accept: '.zip,.json',
    steps: [
      'Profile → ☰ → Accounts Center → Your information and permissions → Download your information.',
      'Download or transfer information → your account → Specific types of information → Messages.',
      'Download to device, Format: JSON → Create files.',
      'Download the ZIP when ready and upload it here.',
    ],
  },
  {
    id: 'whatsapp',
    icon: '🟩',
    label: 'WhatsApp',
    accept: '.txt,.zip',
    steps: [
      'Open the chat with them.',
      'Android: ⋮ → More → Export chat. iPhone: tap their name → Export chat.',
      'Choose Without media.',
      'Save the file (or share it straight to this app on Android once it is installed), then upload the .txt or .zip here.',
    ],
  },
  {
    id: 'sms',
    icon: '📱',
    label: 'Android texts',
    accept: '.xml,.zip',
    steps: ['Install "SMS Backup & Restore" from the Play Store.', 'Back up → Messages → back up locally.', 'Upload the .xml file here. Every contact becomes its own conversation.'],
  },
  {
    id: 'imessage',
    icon: '💙',
    label: 'iMessage',
    accept: '.txt,.csv',
    steps: [
      'iPhones cannot export texts directly. Easiest: take screenshots and use Read screenshots below.',
      'With a Mac: the free "imessage-exporter" tool, format txt. With Mac or Windows: iMazing → Messages → Export as text.',
      'Upload the exported .txt file here.',
    ],
  },
  {
    id: 'snapchat',
    icon: '👻',
    label: 'Snapchat',
    accept: '.zip,.json',
    steps: ['Settings → My Data.', 'Tick Chat History and "Export JSON files" → Next → pick dates → Submit.', 'Open the link Snapchat emails you, download the ZIP and upload it here.'],
  },
  {
    id: 'tiktok',
    icon: '🎵',
    label: 'TikTok',
    accept: '.zip,.json',
    steps: ['Profile → ☰ → Settings and privacy → Account → Download your data.', 'File format: JSON. Choose All data (or Direct messages) → Request data.', 'When ready, go to the Download data tab, download it and upload the file here.'],
  },
  {
    id: 'discord',
    icon: '🎮',
    label: 'Discord',
    accept: '.json,.txt,.csv,.zip',
    steps: [
      'For both sides of a DM, use the free DiscordChatExporter app on a computer: export the DM as JSON or TXT and upload it.',
      'Discord\'s own data request (User Settings → Data & Privacy → Request data) only contains your own messages.',
    ],
  },
  {
    id: 'telegram',
    icon: '✈️',
    label: 'Telegram',
    accept: '.json,.zip',
    steps: [
      'One chat: Telegram Desktop → open the chat → ⋮ → Export chat history → Format: JSON.',
      'Everything: Settings → Advanced → Export Telegram data → Personal chats, Machine-readable JSON.',
      'Upload result.json (or the export folder zipped).',
    ],
  },
  {
    id: 'x',
    icon: '✖️',
    label: 'X / Twitter',
    accept: '.zip,.js',
    steps: ['Settings → Your account → Download an archive of your data.', 'When it is ready, download the ZIP and upload it here (direct messages are inside).'],
  },
  {
    id: 'reddit',
    icon: '🤖',
    label: 'Reddit',
    accept: '.zip,.csv',
    steps: ['Go to reddit.com/settings/data-request and request your data.', 'Download the ZIP from the email and upload it (chat_history.csv and messages.csv are used).'],
  },
  {
    id: 'googlechat',
    icon: '🟢',
    label: 'Google Chat',
    accept: '.zip,.json',
    steps: ['Go to takeout.google.com → Deselect all → tick Google Chat → Next → Create export.', 'Download the ZIP and upload it here.'],
  },
  {
    id: 'line',
    icon: '🟩',
    label: 'LINE',
    accept: '.txt',
    steps: ['Open the chat → ≡ → Settings → Export chat history.', 'Upload the .txt file here.'],
  },
  {
    id: 'email',
    icon: '✉️',
    label: 'Email',
    accept: '.eml,.mbox,.zip',
    steps: ['One email: open it → ⋮ → Download message (.eml).', 'A whole mailbox: takeout.google.com → Mail → export (.mbox).', 'Upload the files here.'],
  },
  {
    id: 'streams',
    icon: '🟣',
    label: 'Twitch / Kick / YouTube live chat',
    accept: '.txt,.csv,.json',
    steps: ['Copy their chat lines from a chat log viewer or the VOD chat replay.', 'Paste them in Paste anything, one "name: message" per line, or save as .txt and upload.'],
  },
  {
    id: 'signal',
    icon: '🔵',
    label: 'Signal & anything else',
    accept: 'image/*',
    steps: ['Signal and many apps have no export. Scroll through the chat taking screenshots.', 'Add them with Read screenshots. Your bubbles (on the right) are kept apart from theirs automatically.'],
  },
]
