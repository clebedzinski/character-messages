// Character cards (Batch 10): share a character as a PNG or JSON card in the
// format SillyTavern, Chub and most roleplay apps read (Character Card V2),
// and read lorebooks from cards people give you into the world book.
// Cards made here carry everything this app knows about the character in
// `extensions.messages_app`, so importing one back restores them fully.
import { isRealPerson } from './main.js'

// ---------- PNG chunks ----------
let CRC = null
function crc32(bytes) {
  if (!CRC) {
    CRC = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      CRC[n] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  const typed = new TextEncoder().encode(type)
  out.set(typed, 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}
const b64 = (s) => {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
// Puts a tEXt chunk with the card just before the image's end.
export function embedCard(pngBytes, json) {
  const text = new TextEncoder().encode(`chara\0${b64(JSON.stringify(json))}`)
  const extra = chunk('tEXt', text)
  // IEND is always the last 12 bytes.
  const end = pngBytes.length - 12
  const out = new Uint8Array(pngBytes.length + extra.length)
  out.set(pngBytes.subarray(0, end), 0)
  out.set(extra, end)
  out.set(pngBytes.subarray(end), end + extra.length)
  return out
}

// ---------- the card ----------
// Who they are, never what came from your chats (memories, how they've
// changed with you, chat history).
const KEEP = ['persona', 'description', 'greeting', 'intro', 'textHabit', 'gender', 'category', 'length', 'maxTokens', 'schedule', 'typos', 'birthday', 'place', 'timeZone', 'aiVoices', 'voiceURI', 'pitch', 'rate', 'look', 'appearance', 'styleNotes']
export function cardJson(c, { worldBook = [] } = {}) {
  const first = c.name.split(' ')[0].toLowerCase()
  const lore = worldBook.filter((e) => `${e.title ?? ''} ${(e.keys ?? []).join(' ')} ${e.text ?? ''}`.toLowerCase().includes(first))
  const app = Object.fromEntries(KEEP.filter((k) => c[k] != null).map((k) => [k, c[k]]))
  if (isRealPerson(c)) app.realPerson = true
  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: c.name,
      // Other apps read the description as the full character.
      description: c.persona || c.description || '',
      personality: c.description || '',
      scenario: '',
      first_mes: c.greeting || '',
      mes_example: '',
      creator_notes: `Shared from Messages. ${c.description ?? ''}`.trim(),
      system_prompt: '',
      post_history_instructions: '',
      alternate_greetings: [],
      tags: [c.category, c.gender].filter(Boolean),
      creator: '',
      character_version: '1',
      ...(lore.length
        ? {
            character_book: {
              name: `${c.name}'s world`,
              entries: lore.map((e, i) => ({ keys: e.keys ?? [], content: e.text, extensions: {}, enabled: e.on !== false, insertion_order: i, constant: !!e.always, name: e.title || (e.keys ?? [])[0] || `Entry ${i + 1}`, comment: e.title ?? '' })),
              extensions: {},
            },
          }
        : {}),
      extensions: { messages_app: { v: 1, ...app } },
    },
  }
}

// A portrait card picture: their profile picture over a soft backdrop with
// their name. Real people get a plain one, so no photo of them travels.
export async function cardPicture(c, avatarBlob) {
  const W = 400
  const H = 600
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const g = canvas.getContext('2d')
  const hue = [...c.name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7)
  const grad = g.createLinearGradient(0, 0, W, H)
  grad.addColorStop(0, `hsl(${hue} 55% 58%)`)
  grad.addColorStop(1, `hsl(${(hue + 70) % 360} 50% 38%)`)
  g.fillStyle = grad
  g.fillRect(0, 0, W, H)
  let drew = false
  if (avatarBlob && !isRealPerson(c)) {
    try {
      const bmp = await createImageBitmap(avatarBlob)
      const s = Math.min(bmp.width, bmp.height)
      g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, W, W * 1.2)
      drew = true
    } catch {
      /* fall back to the initial */
    }
  }
  if (!drew) {
    g.fillStyle = '#ffffffcc'
    g.font = '600 180px system-ui, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText((c.name.trim()[0] ?? '?').toUpperCase(), W / 2, H * 0.4)
  }
  const shade = g.createLinearGradient(0, H * 0.62, 0, H)
  shade.addColorStop(0, '#0000')
  shade.addColorStop(1, '#000a')
  g.fillStyle = shade
  g.fillRect(0, H * 0.6, W, H * 0.4)
  g.fillStyle = '#fff'
  g.textAlign = 'left'
  g.textBaseline = 'alphabetic'
  g.font = '600 34px system-ui, sans-serif'
  g.fillText(c.name.slice(0, 22), 24, H - 56)
  g.font = '400 17px system-ui, sans-serif'
  g.fillStyle = '#ffffffd8'
  g.fillText((c.description ?? '').slice(0, 44), 24, H - 26)
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'))
  return new Uint8Array(await blob.arrayBuffer())
}

export async function makeCard(c, { avatarBlob, worldBook, format = 'png' } = {}) {
  const json = cardJson(c, { worldBook })
  const safe = c.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'character'
  if (format === 'json') return { blob: new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }), name: `${safe}.json`, json }
  const png = embedCard(await cardPicture(c, avatarBlob), json)
  return { blob: new Blob([png], { type: 'image/png' }), name: `${safe}.png`, json }
}

// ---------- reading ----------
// Lorebook entries of a card, as world book entries.
export function lorebookEntries(book, from) {
  const list = Array.isArray(book?.entries) ? book.entries : book?.entries && typeof book.entries === 'object' ? Object.values(book.entries) : []
  return list
    .map((e) => ({
      title: String(e.name || e.comment || (e.keys ?? e.key ?? [])[0] || '').slice(0, 80),
      keys: (Array.isArray(e.keys) ? e.keys : Array.isArray(e.key) ? e.key : String(e.keys ?? e.key ?? '').split(','))
        .map((k) => String(k).trim())
        .filter(Boolean)
        .slice(0, 12),
      text: String(e.content ?? '').trim().slice(0, 4000),
      on: e.enabled !== false && e.disable !== true,
      always: !!e.constant,
      from,
    }))
    .filter((e) => e.text)
}
