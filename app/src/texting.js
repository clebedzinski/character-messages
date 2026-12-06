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
// Every value of a tag that can appear more than once.
function takeAll(text, name) {
  const values = []
  const out = text.replace(TAG(name), (_, v) => {
    if ((v ?? '').trim()) values.push(v.trim())
    return ''
  })
  return [out, values]
}
const pipe = (v) => String(v).split('|').map((x) => x.trim().replace(/^["“']|["”']$/g, '').trim())

export function extractTextingTags(raw) {
  let text = String(raw ?? '')
  let react, song, location, gif, later, seen, unsend, voice, call, effect, hidden, viewOnce, hesitate, status, countdown, finger
  ;[text, react] = take(text, 'REACT')
  ;[text, song] = take(text, 'SONG')
  ;[text, location] = take(text, 'LOCATION')
  ;[text, gif] = take(text, 'GIF')
  ;[text, later] = take(text, 'LATER')
  ;[text, seen] = take(text, '(?:SEEN|LEAVE_ON_READ)')
  ;[text, unsend] = take(text, 'UNSEND')
  ;[text, voice] = take(text, '(?:VOICE|VOICE_NOTE)')
  ;[text, call] = take(text, '(?:CALL|PHONE_CALL)')
  ;[text, effect] = take(text, '(?:EFFECT|SCREEN_EFFECT)')
  ;[text, hidden] = take(text, '(?:HIDDEN|INVISIBLE[ _]INK|INK)')
  ;[text, viewOnce] = take(text, 'VIEW[ _-]?ONCE')
  ;[text, hesitate] = take(text, 'HESITATE')
  ;[text, status] = take(text, 'STATUS')
  ;[text, countdown] = take(text, 'COUNTDOWN')
  ;[text, finger] = take(text, '(?:FINGER|FINGER_DOWN)')
  let choices, link, clue, listAdd, listDone, secret, outfit
  ;[text, secret] = take(text, 'SECRET')
  ;[text, outfit] = take(text, 'OUTFIT')
  ;[text, choices] = take(text, '(?:CHOICES?|OPTIONS)')
  ;[text, link] = take(text, '(?:LINK|SHARE_LINK)')
  ;[text, clue] = take(text, 'CLUE')
  ;[text, listAdd] = takeAll(text, '(?:LIST_ADD|LIST)')
  ;[text, listDone] = takeAll(text, '(?:LIST_DONE|LIST_CHECK)')
  let people, poll
  ;[text, people] = takeAll(text, '(?:PERSON|NEW_PERSON)')
  ;[text, poll] = take(text, 'POLL')
  let sticker, meme, dump, editPhoto, clip, doodle
  ;[text, sticker] = take(text, 'STICKER')
  ;[text, meme] = take(text, 'MEME')
  ;[text, dump] = take(text, '(?:PHOTO_DUMP|DUMP)')
  ;[text, editPhoto] = take(text, '(?:EDIT_PHOTO|EDIT_YOUR_PHOTO)')
  ;[text, clip] = take(text, '(?:CLIP|VIDEO_CLIP)')
  ;[text, doodle] = take(text, '(?:DOODLE|DRAWING)')
  const out = { text }
  if (typeof sticker === 'string' && sticker.trim()) out.sticker = sticker.trim().toLowerCase().slice(0, 20)
  if (typeof meme === 'string') {
    const [top, bottom, picture] = pipe(meme)
    if ((top || bottom) && picture) out.meme = { top: (top ?? '').slice(0, 80), bottom: (bottom ?? '').slice(0, 80), picture: picture.slice(0, 200) }
  }
  if (typeof dump === 'string') {
    const items = pipe(dump).filter(Boolean).map((x) => x.slice(0, 200)).slice(0, 6)
    if (items.length >= 2) out.dump = items
  }
  if (typeof editPhoto === 'string' && editPhoto.trim()) out.editPhoto = editPhoto.trim().slice(0, 200)
  if (typeof clip === 'string' && clip.trim()) out.clip = clip.trim().slice(0, 60)
  if (typeof doodle === 'string' && doodle.trim()) out.doodle = doodle.trim().slice(0, 120)
  const folks = people
    .map(pipe)
    .filter(([name, role]) => name && role && name.length <= 40)
    .map(([name, role]) => ({ name, role: role.slice(0, 40) }))
    .slice(0, 3)
  if (folks.length) out.people = folks
  if (typeof poll === 'string') {
    const [question, ...options] = pipe(poll)
    const opts = options.filter(Boolean).map((x) => x.slice(0, 60)).slice(0, 4)
    if (question && opts.length >= 2) out.poll = { question: question.slice(0, 140), options: opts }
  }
  if (typeof choices === 'string') {
    const items = pipe(choices).filter(Boolean).map((x) => x.slice(0, 80)).slice(0, 4)
    if (items.length >= 2) out.choices = items
  }
  if (typeof link === 'string') {
    const [title, site, desc] = pipe(link)
    if (title) out.link = { title: title.slice(0, 90), site: (site ?? '').slice(0, 40), desc: (desc ?? '').slice(0, 140) }
  }
  if (typeof clue === 'string') out.clue = clue.slice(0, 160)
  if (secret) out.secret = true
  if (typeof outfit === 'string') out.outfit = outfit.slice(0, 160)
  const listOps = (arr, op) =>
    arr
      .map(pipe)
      .filter(([list, item]) => list && item)
      .map(([list, item]) => ({ op, list: list.slice(0, 40), item: item.slice(0, 80) }))
  const lists = [...listOps(listAdd, 'add'), ...listOps(listDone, 'done')].slice(0, 8)
  if (lists.length) out.lists = lists
  if (effect) out.effect = typeof effect === 'string' ? effect : 'confetti'
  if (hidden) out.hidden = true
  if (viewOnce) out.viewOnce = true
  if (hesitate) out.hesitate = true
  if (finger) out.finger = true
  if (typeof status === 'string') out.status = status.replace(/^["']|["']$/g, '').trim().slice(0, 40)
  if (typeof countdown === 'string') {
    const [title, when] = countdown.split('|').map((x) => x.trim())
    const at = parseDay(when)
    if (title && at) out.countdown = { title: title.slice(0, 50), at }
  }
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

// A day for a countdown: "2026-12-24", "Dec 24", "24 December", "next Friday",
// "in 5 days", "tomorrow". Returns local midnight of that day, or null.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
export function parseDay(input, now = new Date()) {
  const s = String(input ?? '').toLowerCase().trim()
  if (!s) return null
  const day = (d) => {
    const x = new Date(d)
    x.setHours(0, 0, 0, 0)
    return x.getTime()
  }
  const today = day(now)
  const plus = (n) => {
    const d = new Date(today)
    d.setDate(d.getDate() + n)
    return day(d)
  }
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return day(new Date(+m[1], +m[2] - 1, +m[3]))
  if (/\btoday\b|\btonight\b/.test(s)) return today
  if (/\btomorrow\b/.test(s)) return plus(1)
  m = s.match(/in\s+(\d+)\s*(day|week|month)s?/)
  if (m) return m[2] === 'day' ? plus(+m[1]) : m[2] === 'week' ? plus(+m[1] * 7) : day(new Date(now.getFullYear(), now.getMonth() + +m[1], now.getDate()))
  const mi = MONTHS.findIndex((x) => new RegExp(`\\b${x}`).test(s))
  if (mi >= 0) {
    const dm = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/)
    if (!dm) return null
    const yy = s.match(/\b(20\d{2})\b/)
    let d = new Date(yy ? +yy[1] : now.getFullYear(), mi, +dm[1])
    if (!yy && day(d) < today) d = new Date(now.getFullYear() + 1, mi, +dm[1])
    return day(d)
  }
  const wi = WEEKDAYS.findIndex((x) => new RegExp(`\\b${x}`).test(s))
  if (wi >= 0) {
    let n = (wi - now.getDay() + 7) % 7
    if (n === 0 || /\bnext\b/.test(s)) n = n === 0 ? 7 : n
    return plus(n)
  }
  m = s.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?$/)
  if (m) {
    const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : now.getFullYear()
    const us = /^en-us/i.test(navigator.language ?? '')
    const [mm, dd] = us ? [+m[1], +m[2]] : [+m[2], +m[1]]
    return day(new Date(y, mm - 1, dd))
  }
  return null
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
export function textingInstructions({ userName, bursts = true, gifs = true, voiceNotes = 'sometimes', calls = true, effects = true, status = true, choices = true }) {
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
    effects ? `- For a real celebration or a big feeling (news, love, a birthday, New Year), add [[EFFECT: confetti, hearts, fireworks, balloons, sparkles or snow]] and it plays across ${userName}'s screen. Rarely.` : '',
    `- For a spoiler, a confession or a surprise, add [[HIDDEN]]: the text (and any photo) sits under a shimmer until ${userName} taps it.`,
    `- A photo you only want seen once (a teasing reveal): add [[VIEW ONCE]] next to the photo tag. It disappears after one look.`,
    `- When you're unsure how to say something (nervous, guilty, holding back), add [[HESITATE]]: ${userName} sees you typing, stopping and starting again. Then send the shorter, safer version.`,
    status ? `- The short status under your name: when what you're doing changes, set it with [[STATUS: a few words, maybe an emoji]] like "at the gym 🏋️", "do not disturb" or "in Lisbon ✈️". Under 30 characters.` : '',
    `- Share a link like a real person (a video, an article, a meme, a recipe, a listing): [[LINK: its title | the site | a few words on what it is]]. A link card appears. Only things that plausibly exist; now and then, not every day.`,
    `- You and ${userName} can keep shared lists (groceries, movies to watch, packing, bucket list…). Add to one with [[LIST_ADD: list name | item]] (one tag per item) and tick something off with [[LIST_DONE: list name | item]]. Use it when it comes up naturally.`,
    choices ? `- At a real turning point in the story (not small talk), you may offer ${userName} two or three ways forward: [[CHOICES: option | option | option]], each a few words in ${userName}'s own voice, like "Follow him" or "Call the police". Rarely.` : '',
    `- When you and ${userName} fix a date for something to look forward to (a trip, a concert, seeing each other), add [[COUNTDOWN: what | the date, like Dec 24 or next Friday]] and a countdown appears in the chat.`,
    voiceNotes !== 'off'
      ? `- ${voiceNotes === 'often' ? 'Often' : 'Now and then'}, send a voice note instead of typing (telling a story, big feelings, laughing too hard to type, hands busy): start with [[VOICE]] and write exactly the words you say out loud, no *actions*.`
      : '',
    calls ? `- If you would rather talk than type right now (big news, you miss their voice, something urgent), add [[CALL]] and you will phone ${userName}. Rarely, and never twice in a row.` : '',
    `These tags are hidden from everyone and handled automatically.`,
  ]
    .filter(Boolean)
    .join('\n')
}
