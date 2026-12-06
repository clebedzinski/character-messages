// "Auto": research someone by name on the web and collect profile photos.
// Wikipedia and Wikidata give a reliable summary, verified social handles and
// whether the subject is a real person; an AI model with web search fills in
// how they talk. Photos come from the social accounts and Wikimedia.
import { completeOnce } from './main.js'

const WIKI = 'https://en.wikipedia.org'

async function getJson(url, init) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init?.timeout ?? 15000) })
  if (!res.ok) throw new Error(`${res.status}`)
  return res.json()
}

// Wikidata properties for social accounts.
const HANDLES = {
  P2003: 'instagram',
  P2002: 'x',
  P7085: 'tiktok',
  P2397: 'youtube',
  P5797: 'twitch',
  P2013: 'facebook',
  P4033: 'mastodon',
  P11892: 'threads',
}
const HUMAN = 'Q5'
const FICTIONAL = new Set(['Q95074', 'Q15632617', 'Q15773347', 'Q15773317', 'Q1114461', 'Q21070598', 'Q20643955', 'Q3658341', 'Q14897293'])

async function wikipedia(name) {
  const search = await getJson(`${WIKI}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=3&format=json&origin=*`)
  const hit = search.query?.search?.[0]
  if (!hit) return null
  const title = hit.title
  const summary = await getJson(`${WIKI}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`)
  let extract = ''
  try {
    const page = await getJson(`${WIKI}/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=plain&titles=${encodeURIComponent(title)}&format=json&origin=*`)
    extract = Object.values(page.query?.pages ?? {})[0]?.extract ?? ''
  } catch {
    /* summary is enough */
  }
  return {
    title,
    description: summary.description ?? '',
    summary: summary.extract ?? '',
    extract: extract.slice(0, 24000),
    image: summary.originalimage?.source ?? summary.thumbnail?.source ?? '',
    qid: summary.wikibase_item ?? '',
    url: summary.content_urls?.desktop?.page ?? '',
  }
}

async function wikidata(qid) {
  if (!qid) return null
  const data = await getJson(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`)
  const e = data.entities?.[qid]
  if (!e) return null
  const claim = (p) => (e.claims?.[p] ?? []).map((c) => c.mainsnak?.datavalue?.value).filter(Boolean)
  const kinds = claim('P31').map((v) => v.id)
  const handles = {}
  for (const [p, k] of Object.entries(HANDLES)) {
    const v = claim(p)[0]
    if (v) handles[k] = typeof v === 'string' ? v : v.id ?? ''
  }
  const gender = claim('P21')[0]?.id
  const image = claim('P18')[0]
  return {
    real: kinds.includes(HUMAN) ? true : kinds.some((k) => FICTIONAL.has(k)) ? false : null,
    handles,
    gender: gender === 'Q6581097' ? 'male' : gender === 'Q6581072' ? 'female' : gender ? 'nonbinary' : '',
    image: image ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(image)}?width=640` : '',
  }
}

const RESEARCH_PROMPT = (name, hint) => `Research ${name}${hint ? ` (${hint})` : ''} using web search. I am building a roleplay contact that should talk exactly like them.
Find and report, with specifics:
- who they are, their life and what they are known for
- personality, sense of humour, wit, how they banter and tease
- how they talk and write: catchphrases, slang, verbal tics, favourite words, emoji habits, typical message or sentence length
- likes, dislikes, opinions, interests, relationships, running jokes
- several real quotes, verbatim
- appearance
- their social media handles (Instagram, TikTok, X, YouTube, Twitch, Kick, Facebook) if they have public accounts
- whether they are a real person or a fictional character
End with a JSON block: {"kind":"real_person|fictional_character|other","handles":{"instagram":"","tiktok":"","x":"","youtube":"","twitch":"","kick":"","facebook":""}}`

function firstModel(settings, provider, avoid = /image|tts|audio|embed|lite/i) {
  return settings.models?.find((m) => m.provider === provider && m.enabled && !avoid.test(m.id))?.id
}

async function geminiSearch(settings, prompt) {
  const key = settings.keys?.gemini?.trim()
  if (!key) return null
  for (const model of [...new Set([firstModel(settings, 'gemini'), 'gemini-2.5-flash'].filter(Boolean))]) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }] }),
      signal: AbortSignal.timeout(90000),
    })
    if (res.status === 404 || res.status === 400) continue
    if (!res.ok) return null
    const json = await res.json()
    const text = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('')
    if (text.trim()) return text
  }
  return null
}

async function openaiSearch(settings, prompt) {
  const key = settings.keys?.openai?.trim()
  const model = firstModel(settings, 'openai')
  if (!key || !model) return null
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, tools: [{ type: 'web_search' }], input: prompt }),
    signal: AbortSignal.timeout(120000),
  })
  if (!res.ok) return null
  const json = await res.json()
  return (
    json.output_text ??
    (json.output ?? [])
      .flatMap((o) => o.content ?? [])
      .map((c) => c.text ?? '')
      .join('')
  )
}

async function anthropicSearch(settings, prompt) {
  const key = settings.keys?.anthropic?.trim()
  const model = firstModel(settings, 'anthropic')
  if (!key || !model) return null
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model,
      max_tokens: 3000,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 6 }],
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(120000),
  })
  if (!res.ok) return null
  const json = await res.json()
  return (json.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('')
}

// One web search with whichever service you have a key for (Gemini with
// Google Search, OpenAI or Anthropic web search). Null when none can search.
export const canSearchWeb = (settings) => ['gemini', 'openai', 'anthropic'].some((p) => settings.keys?.[p]?.trim())
export async function searchWeb(settings, prompt) {
  for (const fn of [geminiSearch, openaiSearch, anthropicSearch]) {
    try {
      const web = await fn(settings, prompt)
      if (web?.trim()) return web
    } catch {
      /* the next service */
    }
  }
  return null
}

function handlesFromText(text) {
  const m = /\{[^{}]*"handles"\s*:\s*\{[^{}]*\}[^{}]*\}/.exec(text ?? '')
  if (!m) return { kind: '', handles: {} }
  try {
    const j = JSON.parse(m[0])
    const handles = {}
    for (const [k, v] of Object.entries(j.handles ?? {})) if (typeof v === 'string' && v.trim()) handles[k] = v.trim().replace(/^@/, '').replace(/^https?:\/\/[^/]+\//, '').split(/[/?]/)[0]
    return { kind: j.kind ?? '', handles }
  } catch {
    return { kind: '', handles: {} }
  }
}

// Profile photo candidates, best first. Verified handles (from Wikidata) come
// before handles the AI found.
const AVATAR_PLATFORMS = ['instagram', 'x', 'tiktok', 'youtube', 'twitch', 'facebook']
export function photoCandidates({ verified = {}, found = {}, wikiImages = [] }) {
  const list = []
  const add = (url, label, verifiedFlag) => url && !list.some((c) => c.url === url) && list.push({ url, label, verified: verifiedFlag })
  for (const p of AVATAR_PLATFORMS) if (verified[p] && p !== 'youtube') add(`https://unavatar.io/${p === 'x' ? 'x' : p}/${encodeURIComponent(verified[p])}?fallback=false`, `${p} (verified)`, true)
  for (const img of wikiImages) add(img, 'Wikipedia', true)
  for (const p of AVATAR_PLATFORMS) if (found[p] && !verified[p]) add(`https://unavatar.io/${p}/${encodeURIComponent(found[p])}?fallback=false`, p, false)
  return list
}

export function imageLoads(url, timeout = 9000) {
  return new Promise((resolve) => {
    const img = new Image()
    const t = setTimeout(() => resolve(false), timeout)
    img.onload = () => {
      clearTimeout(t)
      resolve(img.naturalWidth > 16)
    }
    img.onerror = () => {
      clearTimeout(t)
      resolve(false)
    }
    img.referrerPolicy = 'no-referrer'
    img.src = url
  })
}

// Runs every lookup it can and returns the material for the analysis step.
export async function autoResearch(settings, name, onStatus) {
  const out = { name, text: '', handles: {}, verifiedHandles: {}, real: null, gender: '', photos: [], sources: [] }
  onStatus?.('Looking them up…')
  let wiki = null
  let wd = null
  try {
    wiki = await wikipedia(name)
    if (wiki) {
      out.sources.push(`Wikipedia: ${wiki.title}`)
      wd = await wikidata(wiki.qid).catch(() => null)
    }
  } catch {
    /* offline or blocked */
  }
  const hint = wiki ? `${wiki.title}${wiki.description ? `, ${wiki.description}` : ''}` : ''
  onStatus?.('Searching the web…')
  let web = await searchWeb(settings, RESEARCH_PROMPT(name, hint))
  if (!web?.trim()) {
    onStatus?.('Asking the AI what it knows…')
    try {
      web = await completeOnce(settings, 'You are a meticulous researcher. Answer from your own knowledge. If you do not know the person, say so plainly.', RESEARCH_PROMPT(name, hint), 2500, {
        maxAttempts: 4,
      })
    } catch {
      web = ''
    }
  } else out.sources.push('Web search')
  const parsed = handlesFromText(web)
  out.verifiedHandles = wd?.handles ?? {}
  out.handles = { ...parsed.handles, ...out.verifiedHandles }
  out.real = wd?.real ?? (parsed.kind === 'real_person' ? true : parsed.kind === 'fictional_character' ? false : null)
  out.gender = wd?.gender ?? ''
  out.text = [
    wiki ? `WIKIPEDIA (${wiki.title}${wiki.description ? `, ${wiki.description}` : ''}):\n${wiki.summary}\n\n${wiki.extract}` : '',
    web ? `WEB RESEARCH:\n${web}` : '',
  ]
    .filter(Boolean)
    .join('\n\n====\n\n')
    .slice(0, 45000)
  onStatus?.('Finding a profile photo…')
  const candidates = photoCandidates({ verified: out.verifiedHandles, found: parsed.handles, wikiImages: [wiki?.image, wd?.image].filter(Boolean) })
  const checked = await Promise.all(candidates.map(async (c) => ((await imageLoads(c.url)) ? c : null)))
  out.photos = checked.filter(Boolean)
  return out
}

// Saves a photo into the contact so it never breaks later.
export async function photoToDataUrl(url, toDataUrl) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' })
    if (!res.ok) return url
    const blob = await res.blob()
    if (!blob.type.startsWith('image/')) return url
    return await toDataUrl(blob)
  } catch {
    return url
  }
}

// ---------- finding a profile picture online ----------
async function commonsSearch(q, limit = 8) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&gsrnamespace=6&gsrlimit=${limit}&prop=imageinfo&iiprop=url&iiurlwidth=512&format=json&origin=*`
  const j = await getJson(url)
  return Object.values(j.query?.pages ?? {})
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => p.imageinfo?.[0]?.thumburl)
    .filter(Boolean)
}
async function openverseSearch(q, limit = 8) {
  const j = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=${limit}`)
  return (j.results ?? []).map((r) => r.thumbnail || r.url).filter(Boolean)
}

// Profile picture candidates for a character. Known people and characters
// come from Wikipedia/Wikidata and their social accounts; anything else from
// a picture search on the description.
export async function findPhotos({ name = '', description = '', handles = {}, generic = true }, onStatus) {
  const found = []
  const add = (url, label) => url && !found.some((c) => c.url === url) && found.push({ url, label })
  onStatus?.('Searching for a photo…')
  let wd = null
  if (name.trim()) {
    try {
      const wiki = await wikipedia(name)
      const sameName = wiki && wiki.title.toLowerCase().includes(name.trim().toLowerCase().split(/\s+/)[0])
      if (wiki && sameName) {
        wd = await wikidata(wiki.qid).catch(() => null)
        add(wiki.image, 'Wikipedia')
        add(wd?.image, 'Wikimedia')
      }
    } catch {
      /* not on Wikipedia */
    }
  }
  const all = { ...(wd?.handles ?? {}), ...handles }
  for (const p of AVATAR_PLATFORMS) if (all[p] && p !== 'youtube') add(`https://unavatar.io/${p}/${encodeURIComponent(all[p])}?fallback=false`, p)
  if (generic) {
    const words = `${description}`.replace(/[^\w\s'-]/g, ' ').split(/\s+/).filter((w) => w.length > 3).slice(0, 6).join(' ')
    const queries = [found.length ? '' : name, words].filter((q) => q.trim())
    for (const q of queries) {
      for (const fn of [commonsSearch, openverseSearch]) {
        try {
          for (const url of await fn(q, 6)) add(url, fn === commonsSearch ? 'Wikimedia Commons' : 'Openverse')
        } catch {
          /* search unavailable */
        }
      }
      if (found.length >= 10) break
    }
  }
  onStatus?.('Checking photos…')
  const ok = await Promise.all(found.slice(0, 16).map(async (c) => ((await imageLoads(c.url)) ? c : null)))
  return ok.filter(Boolean)
}
