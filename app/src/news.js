// Batch 10: what's happening. Once a day per character, a web search finds a
// few real, current things they'd care about (news, matches, releases), so
// they can bring them up like anyone texting would. Needs a Gemini, OpenAI
// or Anthropic key (those can search the web).
import { searchWeb, canSearchWeb } from './research.js'
import { clip, stripHiddenTags } from './main.js'

const CACHE = 'messages-news-v1'
const localDay = (t = Date.now()) => new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString().slice(0, 10)

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE) || '{}')
  } catch {
    return {}
  }
}
function writeCache(all) {
  try {
    // Only today's and yesterday's lists are kept.
    const keep = new Set([localDay(), localDay(Date.now() - 86400e3)])
    localStorage.setItem(CACHE, JSON.stringify(Object.fromEntries(Object.entries(all).filter(([, v]) => keep.has(v.day)))))
  } catch {
    /* storage full: it is fetched again tomorrow */
  }
}

export function newsFor(characterId) {
  const v = readCache()[characterId]
  return v?.day === localDay() ? v.items : null
}
export function newsAt(characterId) {
  return readCache()[characterId]?.at ?? 0
}

export function newsPrompt(c, { region = '', today = new Date() } = {}) {
  const who = clip(`${c.description ?? ''}\n${c.persona ?? ''}`.replace(/\s+/g, ' '), 900)
  return `Today is ${today.toDateString()}. Use web search to find 5 real things happening right now (the last few days) that this person would care about and might text a friend about: news in their field, a match or race of a team or sport they'd follow, a new album, film, game, book or show, a local event${region ? ` (they live in or near ${region})` : ''}. Skip anything grim unless it's big news they couldn't ignore.

The person: ${c.name}. ${who}

Reply with JSON only: {"items":[{"topic":"2 to 4 words","headline":"what happened, one plain sentence with names and numbers","why":"why they'd care, a few words","when":"e.g. yesterday, this weekend, out Friday"}]}`
}

export function parseNews(text) {
  const raw = String(text ?? '')
  const m = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)
  const j = JSON.parse(m)
  return (Array.isArray(j.items) ? j.items : [])
    .map((x) => ({ topic: clip(stripHiddenTags(String(x.topic ?? '')), 40), headline: clip(stripHiddenTags(String(x.headline ?? '')), 220), why: clip(String(x.why ?? ''), 80), when: clip(String(x.when ?? ''), 30) }))
    .filter((x) => x.headline)
    .slice(0, 6)
}

const running = new Map()
// Fetches today's list once (and never more than once an hour on failure).
export function warmNews(settings, c, { force = false } = {}) {
  if (!c || settings.news === false || !canSearchWeb(settings)) return Promise.resolve(null)
  if (!force && newsFor(c.id)) return Promise.resolve(newsFor(c.id))
  const all = readCache()
  if (!force && all[c.id]?.failedAt && Date.now() - all[c.id].failedAt < 3600e3) return Promise.resolve(null)
  if (running.has(c.id)) return running.get(c.id)
  const job = (async () => {
    try {
      const out = await searchWeb(settings, newsPrompt(c, { region: c.place?.label || settings.weatherPlace?.name || '' }))
      const items = out ? parseNews(out) : []
      const next = readCache()
      if (items.length) next[c.id] = { day: localDay(), at: Date.now(), items, used: [] }
      else next[c.id] = { ...(next[c.id] ?? {}), failedAt: Date.now() }
      writeCache(next)
      return items.length ? items : null
    } catch {
      const next = readCache()
      next[c.id] = { ...(next[c.id] ?? {}), failedAt: Date.now() }
      writeCache(next)
      return null
    } finally {
      running.delete(c.id)
    }
  })()
  running.set(c.id, job)
  return job
}

// Marks an item as brought up, so the next one is something else.
export function markNewsUsed(characterId, headline) {
  const all = readCache()
  const v = all[characterId]
  if (!v) return
  v.used = [...new Set([...(v.used ?? []), headline])]
  writeCache(all)
}
export function freshNews(characterId) {
  const v = readCache()[characterId]
  if (v?.day !== localDay()) return []
  return v.items.filter((x) => !(v.used ?? []).includes(x.headline))
}

export function newsExtra(characterId, user) {
  const items = freshNews(characterId)
  if (!items.length) return null
  return `Real things happening right now that you'd know about (from today's news; bring one up only if it fits the moment, the way a friend would mention it, in your own words and opinion; never list them or sound like a news anchor):\n${items
    .slice(0, 4)
    .map((x) => `- ${x.headline}${x.when ? ` (${x.when})` : ''}`)
    .join('\n')}\nIf ${user} asks what's new with you, one of these is fair game.`
}
