// Long memory: finds moments from far back in a story that matter to what is
// being said now, so characters can bring them up hundreds of messages later.
// Plain word matching (BM25) on the device: no extra AI calls, works offline.

const STOP = new Set(
  `a an the and or but if then so to of in on at for with from by as is are was were be been being am i you he she it we they me him her us them my your his its our their this that these those there here what which who whom whose when where why how not no yes do does did done have has had having will would can could should shall may might must just very really too also only about into over than out up down off again once all any both each few more most other some such own same ok okay oh ah lol yeah yep hey hi hello im youre dont its thats ill ive id get got gonna wanna let lets know think thing things like well now still even much many one two way back going want see say said tell told make made come came take took look need right good time yes sure maybe something anything nothing someone everyone`.split(
    /\s+/,
  ),
)

function stem(w) {
  if (w.length > 6 && w.endsWith('ies')) return `${w.slice(0, -3)}y`
  for (const s of ['ingly', 'edly', 'ness', 'ment', 'ing', 'ed', 'es', 'ly']) if (w.length - s.length >= 4 && w.endsWith(s)) return w.slice(0, -s.length)
  if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

export function tokens(text = '') {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[’']/g, '')
      .match(/[a-z0-9]+/g) ?? []
  )
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d{1,2}$/.test(w))
    .map(stem)
}

const cache = new Map() // key → tokens
function tokensOf(m) {
  const key = `${m.id}:${m.text.length}`
  let t = cache.get(key)
  if (!t) {
    t = tokens(m.text)
    if (cache.size > 20000) cache.clear()
    cache.set(key, t)
  }
  return t
}

// messages: [{ id, createdAt, who, text, where? }] oldest first (the pool to
// search). query: [{ text, weight }]. Returns up to k moments, each a short
// run of messages around a match, best first.
export function recall(messages, query, { k = 4, around = 1 } = {}) {
  const docs = messages.filter((m) => m.text)
  if (docs.length < 3) return []
  const q = new Map()
  for (const { text, weight = 1 } of query) for (const t of tokens(text)) q.set(t, Math.max(q.get(t) ?? 0, weight))
  if (!q.size) return []
  const df = new Map()
  let total = 0
  const toks = docs.map((m) => {
    const t = tokensOf(m)
    total += t.length
    for (const w of new Set(t)) if (q.has(w)) df.set(w, (df.get(w) ?? 0) + 1)
    return t
  })
  const N = docs.length
  const avg = total / N || 1
  const idf = (w) => Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5))
  const k1 = 1.2
  const b = 0.75
  const scored = []
  toks.forEach((t, i) => {
    if (!t.length) return
    const tf = new Map()
    for (const w of t) if (q.has(w)) tf.set(w, (tf.get(w) ?? 0) + 1)
    if (!tf.size) return
    let s = 0
    let rare = 0
    for (const [w, f] of tf) {
      const weight = idf(w)
      if (weight > 2.2) rare += 1
      s += q.get(w) * weight * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * t.length) / avg)))
    }
    // One common word in common is noise; two words, or one rare one, is a memory.
    if (tf.size < 2 && !rare) return
    scored.push({ i, s, terms: [...tf.keys()] })
  })
  scored.sort((x, y) => y.s - x.s)
  const used = new Set()
  const out = []
  for (const hit of scored) {
    // Much weaker than the best match: a coincidence, not a memory.
    if (out.length >= k || hit.s < scored[0].s * 0.3) break
    const from = Math.max(0, hit.i - around)
    const to = Math.min(docs.length - 1, hit.i + around)
    let clash = false
    for (let j = from; j <= to; j += 1) if (used.has(j)) clash = true
    if (clash) continue
    for (let j = from; j <= to; j += 1) used.add(j)
    // Keep neighbours only when they belong to the same moment (within 6 hours).
    const lines = docs.slice(from, to + 1).filter((m) => Math.abs(m.createdAt - docs[hit.i].createdAt) < 6 * 3600e3)
    out.push({ at: docs[hit.i].createdAt, score: hit.s, terms: hit.terms, where: docs[hit.i].where, lines: lines.map((m) => ({ who: m.who, text: m.text, hit: m.id === docs[hit.i].id })) })
  }
  return out
}

export function ago(t, now = Date.now()) {
  const d = Math.round((now - t) / 86400e3)
  if (d <= 0) return 'earlier today'
  if (d === 1) return 'yesterday'
  if (d < 7) return `${d} days ago`
  if (d < 14) return 'last week'
  if (d < 60) return `${Math.round(d / 7)} weeks ago`
  if (d < 365) return `${Math.round(d / 30)} months ago`
  return new Date(t).toLocaleDateString([], { month: 'long', year: 'numeric' })
}

const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

export function recallPrompt(moments, { userName, now = Date.now() } = {}) {
  if (!moments.length) return ''
  const lines = moments
    .slice()
    .sort((a, b) => a.at - b.at)
    .map((m) => `- ${ago(m.at, now)}${m.where ? ` (${m.where})` : ''}: ${m.lines.map((l) => `${l.who}: "${short(l.text.replace(/\s+/g, ' '), 220)}"`).join(' / ')}`)
  return `Moments from much earlier in your story with ${userName}. These really happened. If one fits what is being said now, remember it naturally (details, callbacks, how it felt); never list them or say you were reminded:\n${lines.join('\n')}`
}
