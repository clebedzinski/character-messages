// Reads whatever the user hands the Import screen and turns it into plain
// material for the AI: chat messages (with who sent them), loose text,
// photos, and ready-made character cards.
import { fileToDataUrl } from './main.js'

const MAX_TEXT = 200000

// Facebook and Instagram exports store UTF-8 bytes as Latin-1 escapes.
function fixMojibake(s) {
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

function readText(file) {
  return file.text()
}

// ---------- chat formats ----------
function smsBackup(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const out = []
  for (const n of doc.querySelectorAll('sms')) {
    const body = n.getAttribute('body')
    if (!body) continue
    const contact = n.getAttribute('contact_name') || n.getAttribute('address') || 'Them'
    const mine = n.getAttribute('type') === '2'
    out.push({ sender: mine ? 'Me' : contact, text: body, time: Number(n.getAttribute('date')) || 0, mine })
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
    out.push({ sender: mine ? 'Me' : contact, text, time: Number(n.getAttribute('date')) || 0, mine })
  }
  return out.sort((a, b) => a.time - b.time)
}

function metaJson(json) {
  // Messenger / Instagram / Facebook "messages" export.
  if (Array.isArray(json?.messages) && json.messages.some((m) => 'sender_name' in m)) {
    return json.messages
      .filter((m) => m.content || m.share?.share_text)
      .map((m) => ({
        sender: fixMojibake(m.sender_name),
        text: fixMojibake(m.content ?? m.share?.share_text ?? ''),
        time: m.timestamp_ms ?? 0,
      }))
      .sort((a, b) => a.time - b.time)
  }
  return null
}

function whatsapp(text) {
  const re = /^\[?(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AaPp]\.?[Mm]\.?)?)\]?\s*(?:-|–)?\s*([^:]{1,60}):\s([\s\S]*)$/
  const out = []
  for (const line of text.split(/\r?\n/)) {
    const m = re.exec(line)
    if (m) out.push({ sender: m[3].trim(), text: m[4], time: Date.parse(`${m[1]} ${m[2]}`) || 0 })
    else if (out.length && line.trim()) out[out.length - 1].text += `\n${line}`
  }
  return out.length >= 3 ? out : null
}

// "Name: message" logs, Twitch/Kick chat logs "[12:00] name: msg", Discord copies.
function genericChat(text) {
  const re = /^(?:\[[^\]]{1,30}\]\s*)?([A-Za-z0-9_.@' -]{1,40}):\s+(.+)$/
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const out = []
  for (const line of lines) {
    const m = re.exec(line)
    if (m) out.push({ sender: m[1].trim(), text: m[2] })
  }
  return out.length >= 4 && out.length >= lines.length * 0.5 ? out : null
}

function email(raw) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/)
  const header = (name) => new RegExp(`^${name}:\\s*(.+)$`, 'im').exec(head)?.[1]?.trim() ?? ''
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
  const name = d.name ?? d.char_name ?? d.title
  const looksLikeCard = name && (d.first_mes || d.greeting || d.definition || d.personality || d.description || d.char_persona)
  if (!looksLikeCard) return null
  return {
    name: String(name),
    description: String(d.description ?? d.title ?? d.char_persona ?? ''),
    personality: String(d.personality ?? d.char_persona ?? ''),
    scenario: String(d.scenario ?? d.world_scenario ?? ''),
    greeting: String(d.first_mes ?? d.greeting ?? d.char_greeting ?? ''),
    examples: String(d.mes_example ?? d.example_dialogue ?? d.definition ?? ''),
    creator: String(d.creator ?? d.user_username ?? ''),
  }
}

// PNG character cards keep base64 JSON in a tEXt chunk named "chara".
async function pngCard(file) {
  const buf = new Uint8Array(await file.arrayBuffer())
  let i = 8
  while (i + 8 < buf.length) {
    const len = (buf[i] << 24) | (buf[i + 1] << 16) | (buf[i + 2] << 8) | buf[i + 3]
    const type = String.fromCharCode(...buf.slice(i + 4, i + 8))
    if (type === 'tEXt' || type === 'iTXt') {
      const data = buf.slice(i + 8, i + 8 + len)
      const zero = data.indexOf(0)
      const key = new TextDecoder().decode(data.slice(0, zero))
      if (key === 'chara' || key === 'ccv3') {
        let raw = new TextDecoder().decode(data.slice(zero + 1)).replace(/^[\0]+/, '')
        if (type === 'iTXt') raw = raw.replace(/^[\0\w-]*\0[\0\w-]*\0/, '')
        try {
          return cardFrom(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.trim()), (c) => c.charCodeAt(0)))))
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

// Pulls every string out of an unknown JSON export (posts, comments, bios).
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

// ---------- entry point ----------
export async function readSource(file) {
  const name = file.name
  const lower = name.toLowerCase()
  const base = { id: `${name}-${file.size}-${file.lastModified}`, name, size: file.size }
  try {
    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic)$/.test(lower)) {
      if (lower.endsWith('.png')) {
        const card = await pngCard(file)
        if (card) return { ...base, kind: 'card', label: `Character card: ${card.name}`, card, photo: await fileToDataUrl(file) }
      }
      return { ...base, kind: 'photo', label: 'Photo', photo: await fileToDataUrl(file) }
    }
    const text = (await readText(file)).slice(0, MAX_TEXT)
    if (lower.endsWith('.json') || /^\s*[[{]/.test(text)) {
      try {
        const json = JSON.parse(text)
        const card = cardFrom(json)
        if (card) return { ...base, kind: 'card', label: `Character card: ${card.name}`, card }
        const msgs = metaJson(json)
        if (msgs?.length) {
          const people = [...new Set(msgs.map((m) => m.sender))]
          return { ...base, kind: 'chat', label: `Chat export · ${msgs.length} messages · ${people.join(', ')}`, messages: msgs }
        }
        return { ...base, kind: 'text', label: 'Data export', text: jsonStrings(json) }
      } catch {
        /* not JSON after all */
      }
    }
    if (lower.endsWith('.xml') && /<smses|<sms /.test(text)) {
      const msgs = smsBackup(text)
      return { ...base, kind: 'chat', label: `SMS backup · ${msgs.length} messages`, messages: msgs }
    }
    if (lower.endsWith('.eml') || /^(From|Received|Return-Path|Delivered-To):/m.test(text.slice(0, 2000))) {
      const e = email(text)
      return { ...base, kind: 'email', label: `Email: ${e.subject || '(no subject)'}`, email: e, text: `From: ${e.from}\nTo: ${e.to}\nDate: ${e.date}\nSubject: ${e.subject}\n\n${e.body}` }
    }
    if (lower.endsWith('.mbox')) {
      const mails = text.split(/\r?\nFrom .+\r?\n/).slice(0, 300).map(email)
      return {
        ...base,
        kind: 'email',
        label: `Mailbox · ${mails.length} emails`,
        text: mails.map((e) => `From: ${e.from}\nSubject: ${e.subject}\n${e.body.slice(0, 3000)}`).join('\n\n---\n\n'),
      }
    }
    if (/\.(html?|xhtml)$/.test(lower) || /<html|<body|<div/i.test(text.slice(0, 500))) {
      return { ...base, kind: 'text', label: 'Web page / HTML export', text: stripHtml(text) }
    }
    const wa = whatsapp(text)
    if (wa) return { ...base, kind: 'chat', label: `WhatsApp chat · ${wa.length} messages`, messages: wa }
    const chat = genericChat(text)
    if (chat) return { ...base, kind: 'chat', label: `Chat log · ${chat.length} messages`, messages: chat }
    if (lower.endsWith('.csv')) return { ...base, kind: 'text', label: 'Spreadsheet', text: text.replace(/,/g, ' , ') }
    return { ...base, kind: 'text', label: 'Text', text }
  } catch (err) {
    return { ...base, kind: 'error', label: `Could not read: ${err instanceof Error ? err.message : err}` }
  }
}

// The platforms the user can name, with how we turn a link into a hint.
export const PLATFORMS = [
  { id: 'facebook', label: 'Facebook', icon: '📘', placeholder: 'facebook.com/their.name' },
  { id: 'messenger', label: 'Messenger', icon: '💬', placeholder: 'm.me/their.name' },
  { id: 'instagram', label: 'Instagram', icon: '📸', placeholder: '@handle or link' },
  { id: 'tiktok', label: 'TikTok', icon: '🎵', placeholder: '@handle or video link' },
  { id: 'youtube', label: 'YouTube', icon: '▶️', placeholder: 'channel or video link' },
  { id: 'twitch', label: 'Twitch', icon: '🟣', placeholder: 'twitch.tv/name' },
  { id: 'kick', label: 'Kick', icon: '🟢', placeholder: 'kick.com/name' },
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

// Public oEmbed lookups (titles and author names) for video links. Most
// social sites block browser apps, so failures are expected and ignored.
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

// Picks the most likely "them" in a chat: the most active sender that is not
// the user.
export function guessTarget(messages, userNames = []) {
  const mine = new Set(['me', 'you', ...userNames.map((n) => n.toLowerCase())])
  const counts = new Map()
  for (const m of messages) {
    if (m.mine || mine.has(String(m.sender).toLowerCase())) continue
    counts.set(m.sender, (counts.get(m.sender) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
}

// Builds the study material: their own messages first (that is where their
// voice lives), then some back-and-forth for context, then everything else.
export function buildCorpus({ sources, target, pasted, links, budget = 60000 }) {
  const parts = []
  const chats = sources.filter((s) => s.kind === 'chat')
  const theirs = []
  const dialogue = []
  for (const s of chats)
    for (const m of s.messages) {
      const isThem = target && m.sender === target
      if (isThem) theirs.push(m.text)
      dialogue.push(`${isThem ? target : m.mine ? 'Me' : m.sender}: ${m.text}`)
    }
  if (theirs.length) {
    const step = Math.max(1, Math.floor(theirs.length / 400))
    const sample = theirs.filter((_, i) => i % step === 0).slice(0, 400)
    parts.push(`MESSAGES WRITTEN BY ${target} (verbatim, oldest to newest):\n${sample.map((t) => `- ${t.replace(/\n/g, ' ')}`).join('\n')}`)
  }
  if (dialogue.length) {
    const tail = dialogue.slice(-160).join('\n')
    parts.push(`RECENT CONVERSATION EXCERPT:\n${tail}`)
  }
  if (pasted.trim()) parts.push(`PASTED MATERIAL:\n${pasted.trim()}`)
  for (const s of sources)
    if (s.kind === 'text' || s.kind === 'email') parts.push(`FILE "${s.name}" (${s.label}):\n${(s.text ?? '').slice(0, 15000)}`)
  for (const s of sources)
    if (s.kind === 'card') {
      const c = s.card
      parts.push(
        `CHARACTER CARD "${c.name}":\nDescription: ${c.description}\nPersonality: ${c.personality}\nScenario: ${c.scenario}\nGreeting: ${c.greeting}\nExample dialogue: ${c.examples}`,
      )
    }
  const linkLines = links.filter((l) => l.value.trim()).map((l) => `${l.label}: ${l.value.trim()} (handle: ${handleFrom(l.value)})${l.details ? ` · ${l.details}` : ''}`)
  if (linkLines.length) parts.push(`PROFILES AND LINKS (names and handles only; the pages themselves could not be read):\n${linkLines.join('\n')}`)
  let text = parts.join('\n\n====\n\n')
  if (text.length > budget) text = `${text.slice(0, budget)}\n[...trimmed]`
  return { text, theirCount: theirs.length, examples: pickExamples(theirs) }
}

function pickExamples(list) {
  const clean = list.map((t) => t.trim()).filter((t) => t.length > 3 && t.length < 280 && !/^https?:/.test(t))
  if (clean.length <= 14) return clean
  const step = clean.length / 14
  return Array.from({ length: 14 }, (_, i) => clean[Math.floor(i * step)])
}
