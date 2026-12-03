// Texting realism: hidden tags for tap-backs, songs, locations, GIFs,
// promises and leaving you on read; reply bursts; human typos; times.

const TAG = (name) => new RegExp(`\\[\\[\\s*${name}\\s*(?::\\s*([^\\]]*?))?\\s*\\]\\]`, 'gi')

function take(text, name) {
  let value = null
  const out = text.replace(TAG(name), (_, v) => {
    value = (v ?? '').trim() || true
    return ''
  })
  return [out, value]
}

export function extractTextingTags(raw) {
  let text = String(raw ?? '')
  let react, song, location, gif, later, seen, unsend, voice, call
  ;[text, react] = take(text, 'REACT')
  ;[text, song] = take(text, 'SONG')
  ;[text, location] = take(text, 'LOCATION')
  ;[text, gif] = take(text, 'GIF')
  ;[text, later] = take(text, 'LATER')
  ;[text, seen] = take(text, '(?:SEEN|LEAVE_ON_READ)')
  ;[text, unsend] = take(text, 'UNSEND')
  ;[text, voice] = take(text, '(?:VOICE|VOICE_NOTE)')
  ;[text, call] = take(text, '(?:CALL|PHONE_CALL)')
  const out = { text }
  if (voice) out.voice = true
  if (call) out.call = true
  if (typeof react === 'string') {
    const e = react.match(/\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/u)?.[0]
    if (e) out.react = e
  }
  if (typeof song === 'string') {
    const [a, b] = song.split(/\s+[-–—|]\s+/)
    out.song = b ? { artist: a.trim(), title: b.trim() } : { artist: '', title: song.trim() }
  }
  if (typeof location === 'string') {
    const [name, detail] = location.split('|').map((s) => s.trim())
    if (name) out.location = { name, detail: detail ?? '' }
  }
  if (typeof gif === 'string' && gif) out.gif = { query: gif }
  if (typeof later === 'string') {
    const [when, about] = later.split('|').map((s) => s.trim())
    const at = parseWhen(when)
    if (at) out.later = { at, about: about ?? '' }
  }
  if (seen) out.seen = { minutes: Math.min(240, Math.max(5, parseInt(seen, 10) || 30)) }
  if (unsend) out.unsend = true
  return out
}

// "8pm", "20:00", "8:30 PM", "in 2 hours", "in 45 min", "tomorrow 9am", "tonight".
export function parseWhen(input, now = new Date()) {
  const s = String(input ?? '').toLowerCase().trim()
  if (!s) return null
  const rel = s.match(/in\s+(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?)/)
  if (rel) {
    const n = parseFloat(rel[1])
    const ms = /^h/.test(rel[2]) ? n * 3600_000 : n * 60_000
    return now.getTime() + ms
  }
  const d = new Date(now)
  let dayShift = /tomorrow/.test(s) ? 1 : 0
  let h = null
  let m = 0
  const clock = s.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/)
  if (clock) {
    h = parseInt(clock[1], 10)
    m = clock[2] ? parseInt(clock[2], 10) : 0
    const ap = clock[3]?.[0]
    if (ap === 'p' && h < 12) h += 12
    if (ap === 'a' && h === 12) h = 0
    if (!ap && h < 8 && !/morning/.test(s)) h += 12
  } else if (/tonight|evening/.test(s)) h = 20
  else if (/morning/.test(s)) h = 9
  else if (/lunch|noon/.test(s)) h = 12
  else if (/afternoon/.test(s)) h = 15
  if (h == null || h > 23 || m > 59) return null
  // A bare "9" at 3 PM means tonight, not tomorrow morning.
  if (clock && !clock[3] && h < 12 && !dayShift && !/morning/.test(s)) {
    const t = new Date(now)
    t.setHours(h, m, 0, 0)
    if (t.getTime() < now.getTime()) h += 12
  }
  d.setHours(h, m, 0, 0)
  if (!dayShift && d.getTime() < now.getTime() - 60_000) dayShift = 1
  d.setDate(d.getDate() + dayShift)
  return d.getTime()
}

// Long replies become two to four texts, split where a person would hit send.
export function splitBurst(text, max = 4) {
  const t = String(text ?? '').trim()
  if (!t) return [t]
  let parts = t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  if (parts.length === 1 && t.length > 170) {
    const sentences = t.match(/[^.!?…]+(?:[.!?…]+["'”’)]*|$)\s*/g)?.map((x) => x.trim()).filter(Boolean) ?? [t]
    if (sentences.length >= 3) {
      const chunks = Math.min(max - 1, Math.ceil(t.length / 120))
      const per = Math.ceil(sentences.length / Math.max(2, chunks))
      parts = []
      for (let i = 0; i < sentences.length; i += per) parts.push(sentences.slice(i, i + per).join(' '))
    }
  }
  // Keep *actions* attached to the words that follow them.
  const merged = []
  for (const p of parts) {
    if (merged.length && /^\*[^*]+\*$/.test(merged[merged.length - 1])) merged[merged.length - 1] += ` ${p}`
    else merged.push(p)
  }
  while (merged.length > max) {
    const last = merged.pop()
    merged[merged.length - 1] += `\n${last}`
  }
  return merged
}

// How long the gap before the next text in a burst feels natural.
export function burstGap(next) {
  return Math.round(Math.min(3200, 650 + (next?.length ?? 20) * 18 + Math.random() * 600))
}

// ---------- human typos ----------
const NEIGHBOURS = {
  a: 'sqw', b: 'vnhg', c: 'xvd', d: 'sfe', e: 'wrd', f: 'dgr', g: 'fht', h: 'gjy', i: 'uok', j: 'hku', k: 'jli', l: 'ko', m: 'nj',
  n: 'bmh', o: 'ipl', p: 'ol', q: 'wa', r: 'etf', s: 'adw', t: 'ryg', u: 'yij', v: 'cbf', w: 'qes', x: 'zcs', y: 'tuh', z: 'xa',
}

function seeded(seed) {
  let x = seed || 1
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    return x / 0x7fffffff
  }
}

// How often this character slips: explicit setting, or guessed from who they are.
export function typoRate(c) {
  const set = c?.typos ?? 'auto'
  if (set === 'never') return 0
  if (set === 'sometimes') return 0.14
  if (set === 'often') return 0.28
  const about = `${c?.description ?? ''} ${c?.persona ?? ''} ${c?.category ?? ''}`.toLowerCase()
  if (/formal|butler|professor|doctor|lawyer|detective|victorian|regency|duke|lord|lady|captain|queen|king|sir\b|precise|meticulous|19th|18th|classic/.test(about)) return 0
  if (/teen|student|chaotic|bubbly|clumsy|gamer|party|skater|drunk|sleepy|barista|casual|messy|goofy/.test(about)) return 0.16
  return 0.07
}

// Returns null when no believable typo fits.
export function makeTypo(text, seed = Date.now()) {
  const rnd = seeded(seed)
  const words = [...String(text).matchAll(/\b[a-zA-Z]{4,}\b/g)].filter((m) => !/^[A-Z]/.test(m[0]))
  if (!words.length) return null
  const pick = words[Math.floor(rnd() * words.length)]
  const w = pick[0]
  const i = 1 + Math.floor(rnd() * (w.length - 2))
  let wrong
  const kind = rnd()
  if (kind < 0.4) wrong = w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2)
  else if (kind < 0.75) {
    const n = NEIGHBOURS[w[i].toLowerCase()] ?? 'e'
    wrong = w.slice(0, i) + n[Math.floor(rnd() * n.length)] + w.slice(i + 1)
  } else wrong = w.slice(0, i) + w.slice(i + 1)
  if (wrong === w) return null
  return { text: text.slice(0, pick.index) + wrong + text.slice(pick.index + w.length), word: w, wrong }
}

// ---------- instructions for the model ----------
export function textingInstructions({ userName, bursts = true, gifs = true, voiceNotes = 'sometimes', calls = true }) {
  return [
    `Texting extras (all optional, use them like a real person would, not every message):`,
    bursts ? `- You may send a few short texts in a row instead of one long one: separate them with a blank line.` : '',
    `- Tap-back: if ${userName}'s last text deserves a reaction (❤️ something sweet, 😂 a joke, 😮 news, 😬 an overshare, 👍 plans), add [[REACT: emoji]].`,
    `- Share what you are listening to when it fits your mood: [[SONG: Artist - Title]] (a real song).`,
    `- Share where you are: [[LOCATION: place name | a few words about it]].`,
    gifs ? `- Send a GIF reaction: [[GIF: two or three search words]].` : '',
    `- Promise to text later and mean it: [[LATER: time like 8pm or "in 2 hours" | what you will text about]]. You will be reminded when it is time.`,
    `- If ${userName} genuinely hurt or angered you, you may leave them on read: reply with only [[SEEN: minutes]] and no text, or answer with one cold word.`,
    `- Rarely, at a dramatic moment, send something and regret it: add [[UNSEND]] and it disappears a few seconds after they see it.`,
    voiceNotes !== 'off'
      ? `- ${voiceNotes === 'often' ? 'Often' : 'Now and then'}, send a voice note instead of typing (telling a story, big feelings, laughing too hard to type, hands busy): start with [[VOICE]] and write exactly the words you say out loud, no *actions*.`
      : '',
    calls ? `- If you would rather talk than type right now (big news, you miss their voice, something urgent), add [[CALL]] and you will phone ${userName}. Rarely, and never twice in a row.` : '',
    `These tags are hidden from everyone and handled automatically.`,
  ]
    .filter(Boolean)
    .join('\n')
}
