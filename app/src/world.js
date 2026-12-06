// The real world around the story: holidays and seasons, real weather, time
// zones, late nights and countdowns, plus two story tools, time skip and plot
// twist. useWorld() runs inside the app store and gets its helpers as `core`.
import { completeOnce, stripHiddenTags, makeId, hasUsableModel, clip, messageText } from './main.js'
import { holidayPrompt, regionOf, seasonLine } from './seasons.js'
import { cachedWeather, weatherAt, weatherLine, usesFahrenheit } from './weather.js'
import { zoneOf, zoneOffset, timeIn } from './schedule.js'
import { warmNews, newsExtra, freshNews, markNewsUsed, newsFor } from './news.js'
import { canSearchWeb } from './research.js'

export const SKIPS = [
  { id: 'later', icon: '🕐', label: 'Later that day', phrase: 'a few hours later, the same day' },
  { id: 'evening', icon: '🌆', label: 'That evening', phrase: 'that evening' },
  { id: 'morning', icon: '🌅', label: 'The next morning', phrase: 'the next morning' },
  { id: 'days', icon: '📆', label: 'A few days later', phrase: 'a few days later' },
  { id: 'week', icon: '🗓️', label: 'A week later', phrase: 'a week later' },
  { id: 'month', icon: '🍂', label: 'A month later', phrase: 'a month later' },
]
export const TWISTS = {
  mild: { icon: '🙃', label: 'Mild', what: 'a small surprise: an unexpected call or message, a change of plans, a misunderstanding, running into someone' },
  spicy: { icon: '🌶️', label: 'Spicy', what: 'a real complication: someone from the past turns up, a secret slips out, the plan falls apart, bad news arrives' },
  wild: { icon: '🌀', label: 'Wild', what: 'a dramatic turn nobody saw coming: a shocking reveal, an accident, a mystery, the ground shifting under the story' },
}

const DAY = 86400_000
const midnight = (t) => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
export function daysUntil(at, now = Date.now()) {
  return Math.round((midnight(at) - midnight(now)) / DAY)
}
export function countdownLabel(cd, now = Date.now()) {
  const days = daysUntil(cd.at, now)
  if (days < 0) return days === -1 ? 'yesterday' : `${-days} days ago`
  if (days === 0) return 'today!'
  if (days === 1) return 'tomorrow'
  if (days < 14) return `in ${days} days`
  if (days < 60) return `in ${Math.round(days / 7)} weeks`
  return `in ${Math.round(days / 30)} months`
}
const EMOJI = [
  [/trip|flight|holiday|vacation|travel|fly|abroad|beach/i, '✈️'],
  [/concert|gig|show|festival|tour/i, '🎤'],
  [/birthday|bday/i, '🎂'],
  [/wedding/i, '💍'],
  [/date|dinner|see you|seeing|visit|meet/i, '💞'],
  [/christmas|xmas/i, '🎄'],
  [/new year/i, '🎆'],
  [/exam|test|interview|deadline/i, '📝'],
  [/move|moving|new place|apartment/i, '📦'],
  [/game|match|final/i, '🏟️'],
  [/movie|film|premiere/i, '🎬'],
]
export const guessEmoji = (title) => EMOJI.find(([re]) => re.test(title))?.[1] ?? '⏳'
export const fmtDay = (at) => new Date(at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })

export function useWorld(core) {
  const s = () => core.settingsRef.current
  async function systemLine(convId, text, extra = {}, at = Date.now()) {
    const m = { id: makeId('m'), conversationId: convId, sender: 'system', versions: [{ text, createdAt: at }], versionIndex: 0, createdAt: at, ...extra }
    await core.putMessage(m, false)
    return m
  }
  function members(convId) {
    return (core.findConversation(convId)?.characterIds ?? []).map((id) => core.findCharacter(id)).filter((c) => c && !c.blocked)
  }
  function storySoFar(convId, n = 16) {
    const user = core.userNameFor(convId)
    return core
      .conversationMessages(convId)
      .filter((m) => m.sender !== 'sensory')
      .slice(-n)
      .map((m) => `${m.sender === 'user' ? user : m.sender === 'system' ? 'Narration' : core.findCharacter(m.characterId)?.name ?? 'Someone'}: ${clip(stripHiddenTags(messageText(m)), 280)}`)
      .join('\n')
  }

  // ----- countdowns -----
  function countdownsOf(convId) {
    return [...(core.findConversation(convId)?.countdowns ?? [])].sort((a, b) => a.at - b.at)
  }
  async function addCountdown(convId, { title, at, emoji, by }, { quiet = true } = {}) {
    const conv = core.findConversation(convId)
    const name = String(title ?? '').trim()
    if (!conv || !name || !Number.isFinite(at)) return null
    if ((conv.countdowns ?? []).some((c) => c.title.toLowerCase() === name.toLowerCase() && Math.abs(c.at - at) < DAY)) return null
    const cd = { id: makeId('cd'), title: clip(name, 50), at: midnight(at), emoji: emoji || guessEmoji(name), by: by ?? 'user', createdAt: Date.now() }
    await core.patchConversation(convId, { countdowns: [...(conv.countdowns ?? []), cd] })
    if (by && by !== 'user') {
      const who = core.findCharacter(by)?.name.split(' ')[0] ?? 'They'
      await systemLine(convId, `${cd.emoji} ${who} started a countdown: ${cd.title}, ${fmtDay(cd.at)}`, { countdownLine: true })
    } else if (!quiet) core.showToast(`${cd.emoji} Countdown added: ${cd.title}`)
    return cd
  }
  async function removeCountdown(convId, id) {
    const conv = core.findConversation(convId)
    if (conv) await core.patchConversation(convId, { countdowns: (conv.countdowns ?? []).filter((c) => c.id !== id) })
  }

  // ----- weather -----
  // Resolves once every place's weather is fresh (or failed), so screens can redraw.
  function warmWeather(convId) {
    const st = s()
    if (!st.weather) return Promise.resolve()
    const f = usesFahrenheit(st)
    const places = [st.weatherPlace, ...(convId ? members(convId).map((c) => c.place) : [])].filter((p) => p?.lat != null)
    return Promise.all(places.map((p) => weatherAt(p, f).catch(() => null)))
  }

  // ----- what goes into every reply prompt -----
  function promptExtras(convId, characterId, { call = false } = {}) {
    const out = []
    const st = s()
    const user = core.userNameFor(convId)
    const c = characterId ? core.findCharacter(characterId) : null
    const now = new Date()
    const clock = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    if (st.lateNight !== false && now.getHours() < 5) {
      const really = now.getHours() * 60 + now.getMinutes() >= 150
      out.push(
        `It's ${clock} at night for ${user}. Late-night ${call ? 'talk' : 'texting'}: if you're awake, you're sleepier, softer and more honest than in the day, and say things you might not at noon.${really ? ` It's really late: you may ask (once) why ${user} is still up.` : ''}`,
      )
    }
    const tz = zoneOf(c)
    if (tz && Math.abs(zoneOffset(tz, now)) >= 60)
      out.push(`You live in another time zone: it's ${timeIn(tz, now, true)} where you are, and ${now.toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })} for ${user}. Live on your own clock.`)
    if (c?.place?.label) out.push(`You live in ${c.place.label}.`)
    if (st.holidays !== false) {
      const region = regionOf(st)
      out.push(`It's ${seasonLine(now, region)} where ${user} lives.`)
      out.push(...holidayPrompt(now, region, user))
    }
    if (st.weather) {
      const f = usesFahrenheit(st)
      const mine = st.weatherPlace ? cachedWeather(st.weatherPlace, f) : null
      if (mine) out.push(`The real weather where ${user} is (${st.weatherPlace.name}) right now: ${weatherLine(mine)}. It can come up naturally ("stay dry"), never as a weather report.`)
      const theirs = c?.place ? cachedWeather(c.place, f) : null
      if (theirs && c.place.name !== st.weatherPlace?.name) out.push(`The real weather where you are (${c.place.name}): ${weatherLine(theirs)}.`)
      warmWeather(convId)
    }
    const cds = countdownsOf(convId).filter((cd) => daysUntil(cd.at) >= -2)
    for (const cd of cds.slice(0, 3)) {
      const d = daysUntil(cd.at)
      if (d === 0) out.push(`Today is the day you and ${user} have been counting down to: ${cd.title}! Be excited about it, in your own way.`)
      else if (d > 0) out.push(`Coming up for you and ${user}: ${cd.title} on ${fmtDay(cd.at)} (${countdownLabel(cd)}). Bring it up now and then, more often and more excitedly as it gets close.`)
      else out.push(`${cd.title} was ${countdownLabel(cd)}. You can talk about how it went.`)
    }
    // What's happening: real news they'd care about, found once a day.
    if (c && st.news !== false) {
      const line = newsExtra(c.id, user)
      if (line) out.push(line)
    }
    if (c?.status?.text && Date.now() - (c.status.at ?? 0) < 8 * 3600_000) out.push(`The status under your name says "${c.status.text}". Change it with [[STATUS: …]] when that stops being true.`)
    return out
  }

  // ----- time skip -----
  async function timeSkip(convId, skip) {
    const ids = members(convId)
    const c = ids[0]
    if (!c) return
    const user = core.userNameFor(convId)
    const phrase = skip.phrase || skip.label
    core.interrupt?.()
    let card = { title: skip.label, summary: '' }
    let where = ''
    if (hasUsableModel(s())) {
      try {
        const out = await completeOnce(
          s(),
          'You are the narrator of an interactive story told through messages. Reply with JSON only.',
          `Story so far:\n${storySoFar(convId)}\n\nThe story now jumps ahead: ${phrase}.\nReturn {"title":"a short card title like \\"The next morning\\" (2 to 5 words)","summary":"one or two sentences in present tense about what plausibly happened in between, without dialogue and without deciding how ${user} feels","where":"together or apart after the jump"}`,
          300,
          {
            temperature: 0.7,
            maxAttempts: 3,
            validate: (v) => {
              try {
                return !!JSON.parse(v.slice(v.indexOf('{'), v.lastIndexOf('}') + 1)).summary
              } catch {
                return false
              }
            },
          },
        )
        const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
        card = { title: clip(String(j.title || skip.label), 40), summary: clip(String(j.summary ?? ''), 320) }
        where = /apart/i.test(j.where ?? '') ? 'texting' : /together/i.test(j.where ?? '') ? 'in_person' : ''
      } catch {
        /* the card works without a summary */
      }
    }
    await systemLine(convId, `⏩ ${card.title}${card.summary ? `. ${card.summary}` : ''}`, { timeSkip: { label: card.title, summary: card.summary, jump: phrase } })
    if (where && ids.length === 1) await core.setSituation(convId, c.id, where)
    core.noteEvent?.('time-skip')
    await core.generateFor(convId, c.id, {
      mode: 'spontaneous',
      direction: `Time has jumped ahead: ${phrase}. In between: ${card.summary || 'life went on'}. Send your first message after the gap, the way you would now.`,
      keep: true,
      noBanter: true,
    })
  }

  // ----- plot twist -----
  async function plotTwist(convId, level = 'spicy') {
    const t = TWISTS[level] ?? TWISTS.spicy
    const c = members(convId)[0]
    if (!c) return
    const user = core.userNameFor(convId)
    core.interrupt?.()
    await systemLine(convId, `${t.icon} Plot twist`, { twistLine: true, twist: level })
    core.noteEvent?.('plot-twist')
    await core.generateFor(convId, c.id, {
      mode: 'spontaneous',
      direction: `Plot twist, right now: ${t.what}. Make it happen in your next message in a way that fits the story, the world and who you are. Don't explain it away or solve it; leave ${user} room to react.`,
      keep: true,
      noBanter: true,
    })
  }

  // ----- what's happening -----
  // They text you about something real that happened today.
  async function bringUpNews(convId, characterId) {
    const c = core.findCharacter(characterId ?? members(convId)[0]?.id)
    if (!c) return
    const first = c.name.split(' ')[0]
    let items = freshNews(c.id)
    if (!items.length) {
      core.showToast(`Looking up what ${first} would care about…`)
      await warmNews(s(), c, { force: true })
      items = freshNews(c.id)
    }
    if (!items.length) return core.showToast(`Couldn't look up the news. It needs a Gemini, OpenAI or Anthropic key.`)
    const pick = items[Math.floor(Math.random() * Math.min(items.length, 3))]
    markNewsUsed(c.id, pick.headline)
    core.noteEvent?.('news')
    await core.generateFor(convId, c.id, {
      mode: 'spontaneous',
      direction: `Text ${core.userNameFor(convId)} about something real you just saw: ${pick.headline}${pick.when ? ` (${pick.when})` : ''}. React the way you would (excited, annoyed, amused, gossipy), with your own opinion, in your own words. Not a news report.`,
      keep: true,
    })
  }

  // Today's news is looked up in a quiet moment (the app open a while, no
  // texts for a minute), one character at a time, never while a reply is
  // being written.
  const news = { openedAt: Date.now(), lastTry: 0 }
  function newsTick() {
    const st = s()
    const now = Date.now()
    if (st.news === false || !canSearchWeb(st) || document.visibilityState !== 'visible') return
    if (now - news.openedAt < 120e3 || now - news.lastTry < 60e3) return
    const convs = core.conversationsRef.current.filter((cv) => !cv.archived && cv.characterIds.length === 1)
    if (convs.some((cv) => now - (cv.updatedAt ?? 0) < 60e3)) return
    const next = convs
      .filter((cv) => now - (cv.updatedAt ?? 0) < 3 * DAY)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((cv) => core.findCharacter(cv.characterIds[0]))
      .find((c) => c && !c.blocked && !newsFor(c.id))
    if (!next) return
    news.lastTry = now
    warmNews(st, next)
  }

  // Old countdowns tidy themselves away; called from the store's clock.
  async function tick() {
    newsTick()
    for (const conv of [...core.conversationsRef.current]) {
      const old = (conv.countdowns ?? []).filter((cd) => daysUntil(cd.at) < -3)
      if (old.length) await core.patchConversation(conv.id, { countdowns: conv.countdowns.filter((cd) => !old.includes(cd)) })
    }
  }

  return { countdownsOf, addCountdown, removeCountdown, warmWeather, promptExtras, timeSkip, plotTwist, bringUpNews, worldTick: tick }
}
