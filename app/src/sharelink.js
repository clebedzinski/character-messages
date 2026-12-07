// Batch 10: share a character as a link or a QR code. The link carries who
// they are (never chats, memories or photos), packed small enough for a QR
// code a phone camera can read. Opening it shows them on the Import screen,
// ready to add.
import { deflateSync, inflateSync, strToU8, strFromU8 } from 'fflate'
import qrcode from 'qrcode-generator'
import { isRealPerson } from './main.js'
import { introLines, packIntro, unpackIntro, introPatch } from './intro.js'

const FIELDS = [
  ['n', 'name'],
  ['d', 'description'],
  ['p', 'persona'],
  ['g', 'greeting'],
  ['ge', 'gender'],
  ['c', 'category'],
  ['b', 'birthday'],
  ['a', 'appearance'],
  ['s', 'styleNotes'],
  ['l', 'length'],
  ['h', 'textHabit'],
  ['tz', 'timeZone'],
]
const LABELS = { h: 'texting habit', i: 'the introduction', g: 'their first message', s: 'texting style notes', a: 'their looks', tz: 'time zone', b: 'birthday', l: 'message length', p: 'part of who they are' }
// What goes first when it doesn't fit, in this order.
const DROP = ['s', 'i', 'g', 'a', 'tz', 'b', 'l', 'h']
// Characters in the packed part: a QR code of about version 25, which a
// phone reads easily off another screen.
export const LINK_MAX = 1100

const b64url = (bytes) => {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))
const pack = (o) => b64url(deflateSync(strToU8(JSON.stringify(o)), { level: 9 }))

export function appBase() {
  return `${location.origin}${location.pathname}`
}

// { url, trimmed: ['their first message', …] }
export function cardLink(c, base = appBase()) {
  const o = { v: 1 }
  for (const [k, f] of FIELDS) if (typeof c[f] === 'string' && c[f].trim()) o[k] = c[f].trim()
  // An introduction with more than their one opening text rides along too.
  const intro = introLines(c)
  if (intro.length > 1 || intro[0]?.from === 'me') o.i = packIntro(intro)
  if (isRealPerson(c)) o.r = 1
  const dropped = []
  let packed = pack(o)
  for (const k of DROP) {
    if (packed.length <= LINK_MAX) break
    if (o[k]) {
      delete o[k]
      dropped.push(k)
      packed = pack(o)
    }
  }
  while (packed.length > LINK_MAX && (o.p?.length ?? 0) > 240) {
    o.p = o.p.slice(0, Math.floor(o.p.length * 0.85)).replace(/\s+\S*$/, '…')
    if (!dropped.includes('p')) dropped.push('p')
    packed = pack(o)
  }
  return { url: `${base}#/import?card=${packed}`, trimmed: dropped.map((k) => LABELS[k]) }
}

// The packed part of a link, back as a card the Import screen reads.
export function readCardLink(packed) {
  const o = JSON.parse(strFromU8(inflateSync(unb64url(String(packed)))))
  if (!o?.n) throw new Error('That link has no character in it.')
  const extra = { v: 1 }
  for (const [k, f] of FIELDS) if (k !== 'n' && typeof o[k] === 'string') extra[f] = o[k].slice(0, 20000)
  if (typeof o.i === 'string' && o.i.trim()) Object.assign(extra, introPatch(unpackIntro(o.i.slice(0, 20000))))
  if (o.r) extra.realPerson = true
  return { name: String(o.n).slice(0, 80), description: extra.description ?? '', personality: '', scenario: '', greeting: extra.greeting ?? '', examples: '', book: null, extra }
}

// A QR code as a canvas: dark modules on white with a quiet border.
export function qrCanvas(text, { scale = 6, label = '' } = {}) {
  const qr = qrcode(0, 'L')
  qr.addData(text, 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  const pad = 4
  const size = (n + pad * 2) * scale
  const extra = label ? Math.round(scale * 9) : 0
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size + extra
  const g = canvas.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.fillStyle = '#000'
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect((col + pad) * scale, (r + pad) * scale, scale, scale)
  if (label) {
    g.fillStyle = '#222'
    g.font = `600 ${Math.round(scale * 4)}px system-ui, sans-serif`
    g.textAlign = 'center'
    g.fillText(label.slice(0, 40), size / 2, size + extra * 0.35)
  }
  return { canvas, modules: n }
}

// A link opened from outside (a QR code, a message): kept until the Import
// screen picks it up, since the app tidies the address as it starts.
const INCOMING = 'incoming-card'
try {
  const m = /[?&]card=([A-Za-z0-9_-]+)/.exec(location.hash)
  if (m) sessionStorage.setItem(INCOMING, m[1])
} catch {
  /* private mode: the link can be opened again */
}
export function takeIncomingCard() {
  try {
    const v = sessionStorage.getItem(INCOMING)
    sessionStorage.removeItem(INCOMING)
    return v
  } catch {
    return null
  }
}
