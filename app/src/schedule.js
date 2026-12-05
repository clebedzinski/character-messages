// Daily routines for characters (sleep, work, other busy times) and the
// human-feeling timing that simulated texting is built on. Times are in the
// device's local time.
import { completeOnce, hasUsableModel } from './main.js'

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const rand = (a, b) => a + Math.random() * (b - a)

export function toMin(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? '')
  return m ? (Number(m[1]) % 24) * 60 + Number(m[2]) : null
}
export function fmtMin(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
export function niceTime(date) {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

// Is a minute-of-day inside start→end (which may wrap past midnight), on one
// of the given days? A block that wraps belongs to the day it started.
function inBlock(block, date) {
  const start = toMin(block.start)
  const end = toMin(block.end)
  if (start == null || end == null) return false
  const day = date.getDay()
  const min = date.getHours() * 60 + date.getMinutes()
  const days = block.days ?? [0, 1, 2, 3, 4, 5, 6]
  if (start <= end) return days.includes(day) && min >= start && min < end
  if (min >= start) return days.includes(day)
  return min < end && days.includes((day + 6) % 7)
}

function stateAt(schedule, date) {
  if (!schedule) return { state: 'free', label: '' }
  if (schedule.sleep && inBlock(schedule.sleep, date)) return { state: 'asleep', label: 'asleep' }
  if (schedule.work && inBlock(schedule.work, date)) return { state: 'work', label: schedule.work.label || 'at work' }
  for (const b of schedule.busy ?? []) if (inBlock(b, date)) return { state: 'busy', label: b.label || 'busy' }
  return { state: 'free', label: schedule.freeLabel || 'free' }
}

// Where the character is right now and until when.
export function availability(schedule, now = new Date()) {
  const cur = stateAt(schedule, now)
  const t = new Date(now)
  t.setSeconds(0, 0)
  for (let i = 0; i < 48 * 4; i += 1) {
    t.setMinutes(t.getMinutes() + 15)
    if (stateAt(schedule, t).state !== cur.state) return { ...cur, until: new Date(t) }
  }
  return { ...cur, until: null }
}

// ---------- time zones ----------
// A character abroad keeps their own clock: their routine is written in their
// time and moved onto this device's clock here.
export function zoneOffset(tz, now = new Date()) {
  if (!tz) return 0
  try {
    const wall = new Date(now.toLocaleString('en-US', { timeZone: tz }))
    const here = new Date(now.toLocaleString('en-US'))
    return Math.round((wall.getTime() - here.getTime()) / 60000)
  } catch {
    return 0
  }
}
function shiftBlock(b, diff) {
  if (!b) return b
  const st = toMin(b.start)
  const en = toMin(b.end)
  if (st == null || en == null) return b
  const ns = st - diff
  const dayShift = Math.floor(ns / 1440)
  return { ...b, start: fmtMin(ns), end: fmtMin(en - diff), ...(b.days ? { days: b.days.map((d) => (((d + dayShift) % 7) + 7) % 7) } : {}) }
}
export function shiftSchedule(schedule, diff) {
  if (!schedule || !diff) return schedule
  return { ...schedule, sleep: shiftBlock(schedule.sleep, diff), work: shiftBlock(schedule.work, diff), busy: (schedule.busy ?? []).map((b) => shiftBlock(b, diff)) }
}
// "6:12 AM Saturday" in their time zone.
export function timeIn(tz, now = new Date(), withDay = false) {
  try {
    return now.toLocaleString([], { timeZone: tz, hour: 'numeric', minute: '2-digit', ...(withDay ? { weekday: 'long' } : {}) })
  } catch {
    return ''
  }
}
export function zoneOf(c) {
  return c?.timeZone || c?.place?.tz || ''
}

// ---------- defaults ----------
function hash(s) {
  let h = 7
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}
// A sensible routine from the character's description when no AI is around.
export function defaultSchedule(c) {
  const text = `${c.name} ${c.description} ${c.persona ?? ''}`.toLowerCase()
  const j = (hash(c.id || c.name) % 90) - 45
  const shift = (hhmm, extra = 0) => fmtMin(toMin(hhmm) + j + extra)
  if (/vampire|dracula|night owl|nocturnal|bartender|\bdj\b|club|night shift|graveyard shift|night nurse|after dark/.test(text))
    return { sleep: { start: shift('05:30'), end: shift('13:30') }, work: { days: [3, 4, 5, 6, 0], start: shift('20:00'), end: shift('02:30'), label: 'working the night shift' }, busy: [], generated: 'default' }
  if (/student|college|university|school|campus|class/.test(text))
    return { sleep: { start: shift('00:45'), end: shift('08:15') }, work: { days: [1, 2, 3, 4, 5], start: shift('09:00'), end: shift('15:30'), label: 'in class' }, busy: [], generated: 'default' }
  if (/baker|farmer|fisher|sailor|surgeon|nurse|doctor|dawn|early riser|swimmer/.test(text))
    return { sleep: { start: shift('21:45'), end: shift('05:15') }, work: { days: [1, 2, 3, 4, 5, 6], start: shift('06:00'), end: shift('14:30'), label: 'at work' }, busy: [], generated: 'default' }
  if (/object|toaster|mirror|lamp|robot|android|ai\b/.test(text) || c.gender === 'object')
    return { sleep: { start: shift('02:00'), end: shift('06:00') }, work: null, busy: [], generated: 'default' }
  return { sleep: { start: shift('23:30'), end: shift('07:15') }, work: { days: [1, 2, 3, 4, 5], start: shift('09:00'), end: shift('17:30'), label: 'at work' }, busy: [], generated: 'default' }
}

const validTime = (v) => typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v.trim())

// Asks the AI for a routine that fits the character.
export async function generateSchedule(settings, c) {
  if (!hasUsableModel(settings)) return defaultSchedule(c)
  try {
    const out = await completeOnce(
      settings,
      'You design believable daily routines for fictional characters. Return only JSON.',
      `Character: ${c.name}. ${c.description}\n${(c.persona ?? '').slice(0, 1500)}\n\nGive them a realistic weekly routine in 24-hour local time that fits who they are (a night-shift worker sleeps in the day, a student has classes, a retiree has no job, and so on).
Return JSON: {"sleep":{"start":"HH:MM","end":"HH:MM"},"work":{"days":[0-6 where 0 is Sunday],"start":"HH:MM","end":"HH:MM","label":"short phrase like at the studio"} or null,"busy":[{"days":[...],"start":"HH:MM","end":"HH:MM","label":"e.g. at the gym"}],"summary":"one sentence"}`,
      400,
      { temperature: 0.7, validate: (v) => v.includes('{'), maxAttempts: 4 },
    )
    const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
    if (!validTime(j.sleep?.start) || !validTime(j.sleep?.end)) throw new Error('bad schedule')
    const block = (b) =>
      b && validTime(b.start) && validTime(b.end)
        ? { days: Array.isArray(b.days) ? b.days.filter((d) => d >= 0 && d <= 6) : [1, 2, 3, 4, 5], start: b.start.trim(), end: b.end.trim(), label: String(b.label ?? '').slice(0, 40) }
        : null
    return {
      sleep: { start: j.sleep.start.trim(), end: j.sleep.end.trim() },
      work: block(j.work),
      busy: (Array.isArray(j.busy) ? j.busy : []).map(block).filter(Boolean).slice(0, 4),
      summary: String(j.summary ?? '').slice(0, 160),
      generated: 'ai',
    }
  } catch {
    return defaultSchedule(c)
  }
}

// ---------- timing ----------
function pick(weights) {
  let r = Math.random() * weights.reduce((n, w) => n + w[0], 0)
  for (const [w, v] of weights) if ((r -= w) <= 0) return v
  return weights.at(-1)[1]
}
const min = 60000

// How and when a character answers a text, given where they are.
export function replyPlan({ schedule, now = new Date(), userName }) {
  const a = availability(schedule, now)
  const t = niceTime(now)
  if (a.state === 'asleep') {
    const kind = pick([
      [65, 'wake'],
      [20, 'groggy'],
      [15, 'awake'],
    ])
    if (kind === 'wake' && a.until) {
      const due = a.until.getTime() + rand(3, 40) * min
      return {
        kind,
        dueAt: due,
        readAt: due - rand(0.5, 3) * min,
        direction: `You were asleep when ${userName} texted. You just woke up (it is now about ${niceTime(new Date(due))}) and are reading their messages from the night. Reply like someone who just woke up.`,
      }
    }
    if (kind === 'groggy') {
      const delay = rand(4, 25) * min
      return { kind, dueAt: now.getTime() + delay, readAt: now.getTime() + delay - rand(0.3, 2) * min, direction: `It is ${t} and you were asleep. ${userName}'s text woke you up; you are half-asleep. Reply groggily, briefly, sweetly or a little annoyed, in character.` }
    }
    const delay = rand(0.3, 3) * min
    return { kind: 'awake', dueAt: now.getTime() + delay, readAt: now.getTime() + delay * rand(0.2, 0.6), direction: `It is ${t}. You should be asleep but you are lying awake in bed and cannot sleep.` }
  }
  if (a.state === 'work' || a.state === 'busy') {
    const kind = pick([
      [55, 'quick'],
      [32, 'later'],
      [13, 'after'],
    ])
    const delay = kind === 'quick' ? rand(2, 18) * min : kind === 'later' ? rand(18, 65) * min : Math.max(rand(5, 25) * min, (a.until?.getTime() ?? now.getTime()) - now.getTime() + rand(3, 20) * min)
    const due = now.getTime() + delay
    return {
      kind: a.state,
      dueAt: due,
      readAt: due - Math.min(delay * 0.8, rand(0.3, 6) * min),
      direction:
        kind === 'after'
          ? `You were ${a.label} and could not answer until now (${niceTime(new Date(due))}). Reply now that you are free.`
          : `You are ${a.label} right now (it is ${niceTime(new Date(due))}) and sneaking a moment to reply. Keep it shorter than usual.`,
    }
  }
  const delay = pick([
    [58, rand(0.25, 1.5)],
    [30, rand(1.5, 6)],
    [12, rand(6, 25)],
  ]) * min
  const due = now.getTime() + delay
  return { kind: 'free', dueAt: due, readAt: now.getTime() + delay * rand(0.15, 0.7), direction: `It is ${niceTime(new Date(due))} and you are free, texting from your phone.` }
}

// Chance per check (every few minutes) that a character texts first.
export function spontaneousChance({ schedule, now = new Date(), minutesSinceLast, theyTextedLast, closeness, flirty, checkMinutes }) {
  if (minutesSinceLast < 25) return { p: 0 }
  const a = availability(schedule, now)
  let meanHours = Math.max(1.5, 7 - Math.log2(1 + closeness))
  if (theyTextedLast) meanHours *= 4
  if (a.state === 'work' || a.state === 'busy') meanHours *= 3
  if (a.state === 'asleep') {
    // Only the "can't sleep" kind of text, and only once they are close.
    const sinceBed = (now.getHours() * 60 + now.getMinutes() - toMin(schedule?.sleep?.start ?? '23:00') + 1440) % 1440
    if (!flirty || theyTextedLast || sinceBed > 210) return { p: 0 }
    return { p: 1 - Math.exp(-checkMinutes / (60 * 40)), late: true }
  }
  return { p: 1 - Math.exp(-checkMinutes / (60 * meanHours)), state: a.state }
}

export function describeSchedule(s) {
  if (!s) return ''
  const days = (d) => (d?.length === 7 ? 'every day' : d?.length === 5 && [1, 2, 3, 4, 5].every((x) => d.includes(x)) ? 'weekdays' : (d ?? []).map((x) => DAYS[x]).join(', '))
  const parts = [`sleeps ${s.sleep.start}–${s.sleep.end}`]
  if (s.work) parts.push(`${s.work.label || 'works'} ${s.work.start}–${s.work.end} ${days(s.work.days)}`)
  for (const b of s.busy ?? []) parts.push(`${b.label} ${b.start}–${b.end} ${days(b.days)}`)
  return parts.join(' · ')
}
