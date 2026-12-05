// Holidays and seasons: which days are special where you live, what's coming
// up, and the seasonal touches (snow on the chat list in December).

// Where you live, from Settings or the device language ("en-GB" → GB).
export function regionOf(settings) {
  const set = String(settings?.region ?? '').toUpperCase()
  if (/^[A-Z]{2}$/.test(set)) return set
  const lang = typeof navigator !== 'undefined' ? navigator.language ?? '' : ''
  return (lang.split('-')[1] ?? 'US').toUpperCase().slice(0, 2)
}
const SOUTH = new Set(['AU', 'NZ', 'ZA', 'AR', 'BR', 'CL', 'UY', 'PY'])

const day = (y, m, d) => new Date(y, m - 1, d)
// The nth weekday (0 = Sunday) of a month; n = -1 for the last one.
function nth(y, m, weekday, n) {
  if (n > 0) {
    const first = new Date(y, m - 1, 1)
    return new Date(y, m - 1, 1 + ((weekday - first.getDay() + 7) % 7) + (n - 1) * 7)
  }
  const last = new Date(y, m, 0)
  return new Date(y, m - 1, last.getDate() - ((last.getDay() - weekday + 7) % 7))
}
// Western Easter Sunday (anonymous Gregorian computus).
export function easter(y) {
  const a = y % 19
  const b = Math.floor(y / 100)
  const c = y % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  return new Date(y, month - 1, ((h + l - 7 * m + 114) % 31) + 1)
}
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

// Dates that move with the moon, for the years we know.
const LUNAR_NEW_YEAR = { 2025: [1, 29], 2026: [2, 17], 2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3] }
const DIWALI = { 2025: [10, 20], 2026: [11, 8], 2027: [10, 29] }
const HANUKKAH = { 2025: [12, 14], 2026: [12, 4], 2027: [12, 24] }

// Every holiday in a year for a region: { at, name, emoji, big }.
export function holidaysIn(y, region = 'US') {
  const list = [
    [day(y, 1, 1), "New Year's Day", '🎆', true],
    [day(y, 2, 14), "Valentine's Day", '💘', true],
    [day(y, 4, 1), "April Fools' Day", '🃏', false],
    [easter(y), 'Easter', '🐣', true],
    [day(y, 10, 31), 'Halloween', '🎃', true],
    [day(y, 12, 24), 'Christmas Eve', '🎄', true],
    [day(y, 12, 25), 'Christmas Day', '🎄', true],
    [day(y, 12, 31), "New Year's Eve", '🥂', true],
  ]
  if (LUNAR_NEW_YEAR[y]) list.push([day(y, ...LUNAR_NEW_YEAR[y]), 'Lunar New Year', '🧧', false])
  if (DIWALI[y]) list.push([day(y, ...DIWALI[y]), 'Diwali', '🪔', false])
  if (HANUKKAH[y]) list.push([day(y, ...HANUKKAH[y]), 'the first night of Hanukkah', '🕎', false])
  const add = (...h) => list.push(h)
  if (region === 'US') {
    add(nth(y, 1, 1, 3), 'Martin Luther King Jr. Day', '✊', false)
    add(day(y, 3, 17), "St. Patrick's Day", '☘️', false)
    add(nth(y, 5, 0, 2), "Mother's Day", '💐', true)
    add(nth(y, 5, 1, -1), 'Memorial Day', '🇺🇸', false)
    add(nth(y, 6, 0, 3), "Father's Day", '👔', true)
    add(day(y, 6, 19), 'Juneteenth', '✊', false)
    add(day(y, 7, 4), 'the Fourth of July', '🎆', true)
    add(nth(y, 9, 1, 1), 'Labor Day', '🇺🇸', false)
    add(nth(y, 11, 4, 4), 'Thanksgiving', '🦃', true)
  }
  if (region === 'GB') {
    add(plus(easter(y), -47), 'Pancake Day', '🥞', false)
    add(plus(easter(y), -21), "Mother's Day", '💐', true)
    add(nth(y, 6, 0, 3), "Father's Day", '👔', true)
    add(day(y, 11, 5), 'Bonfire Night', '🎇', true)
    add(day(y, 12, 26), 'Boxing Day', '🎁', false)
  }
  if (region === 'IE') {
    add(day(y, 3, 17), "St. Patrick's Day", '☘️', true)
    add(plus(easter(y), -21), "Mother's Day", '💐', true)
    add(day(y, 12, 26), "St. Stephen's Day", '🎁', false)
  }
  if (region === 'CA') {
    add(nth(y, 5, 0, 2), "Mother's Day", '💐', true)
    add(nth(y, 6, 0, 3), "Father's Day", '👔', true)
    add(day(y, 7, 1), 'Canada Day', '🍁', true)
    add(nth(y, 10, 1, 2), 'Thanksgiving', '🦃', true)
    add(day(y, 12, 26), 'Boxing Day', '🎁', false)
  }
  if (region === 'AU' || region === 'NZ') {
    if (region === 'AU') add(day(y, 1, 26), 'Australia Day', '🇦🇺', false)
    add(day(y, 4, 25), 'Anzac Day', '🌺', false)
    add(nth(y, 5, 0, 2), "Mother's Day", '💐', true)
    add(nth(y, 9, 0, region === 'AU' ? 1 : 1), "Father's Day", '👔', true)
    add(day(y, 12, 26), 'Boxing Day', '🎁', false)
  }
  if (region === 'MX') {
    add(day(y, 9, 16), 'Independence Day', '🇲🇽', true)
    add(day(y, 11, 2), 'Día de Muertos', '💀', true)
  }
  if (region === 'FR') add(day(y, 7, 14), 'Bastille Day', '🇫🇷', true)
  if (region === 'DE') add(day(y, 10, 3), 'German Unity Day', '🇩🇪', false)
  return list.map(([at, name, emoji, big]) => ({ at: at.getTime(), name, emoji, big }))
}

const midnight = (d) => {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x.getTime()
}
const DAY = 86400_000

// Today's holidays, and the big ones coming up within `ahead` days.
export function holidaysNear(now = new Date(), region = 'US', ahead = 10) {
  const today = midnight(now)
  const all = [...holidaysIn(now.getFullYear(), region), ...holidaysIn(now.getFullYear() + 1, region)]
  const todays = all.filter((h) => h.at === today)
  const coming = all
    .filter((h) => h.big && h.at > today && h.at - today <= ahead * DAY)
    .sort((a, b) => a.at - b.at)
    .map((h) => ({ ...h, inDays: Math.round((h.at - today) / DAY) }))
  return { today: todays, coming }
}

export function seasonLine(now = new Date(), region = 'US') {
  const m = now.getMonth()
  const north = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][m]
  const flip = { winter: 'summer', summer: 'winter', spring: 'autumn', autumn: 'spring' }
  const season = SOUTH.has(region) ? flip[north] : north
  const part = now.getDate() <= 10 ? 'early' : now.getDate() <= 20 ? 'mid' : 'late'
  return `${part} ${now.toLocaleDateString('en-US', { month: 'long' })}, ${season}`
}

// What the app looks like this time of year: snow in December, pumpkins at Halloween.
export function seasonalTouch(now = new Date(), region = 'US') {
  const m = now.getMonth() + 1
  const d = now.getDate()
  if ((m === 12 || (m === 1 && d <= 6)) && !SOUTH.has(region)) return 'snow'
  if (m === 12 || (m === 1 && d <= 1)) return 'sparkle'
  if (m === 10 && d >= 24) return 'halloween'
  if (m === 2 && d >= 10 && d <= 14) return 'hearts'
  return null
}

// The banner chip on the chat list: today's holiday, or a big one very close.
export function holidayChip(now = new Date(), region = 'US') {
  const { today, coming } = holidaysNear(now, region, 3)
  const t = today.find((h) => h.big)
  if (t) return { emoji: t.emoji, text: greeting(t.name) }
  const c = coming[0]
  if (c) return { emoji: c.emoji, text: `${cap(c.name)} ${c.inDays === 1 ? 'is tomorrow' : `in ${c.inDays} days`}` }
  return null
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
function greeting(name) {
  if (/Christmas/.test(name)) return name === 'Christmas Eve' ? "It's Christmas Eve" : 'Merry Christmas'
  if (/New Year's Day/.test(name)) return 'Happy New Year'
  if (/New Year's Eve/.test(name)) return "It's New Year's Eve"
  if (/Halloween/.test(name)) return 'Happy Halloween'
  if (/Hanukkah/.test(name)) return 'Happy Hanukkah'
  return `Happy ${name.replace(/^the /, '')}`
}

// One or two lines for the reply prompt.
export function holidayPrompt(now = new Date(), region = 'US', userName = 'they') {
  const { today, coming } = holidaysNear(now, region, 10)
  const out = []
  const big = today.filter((h) => h.big)
  const small = today.filter((h) => !h.big)
  if (big.length) out.push(`Today is ${big.map((h) => h.name).join(' and ')} where ${userName} lives. Bring it up naturally, the way you would (a greeting, plans, how you feel about it), unless the story is somewhere it wouldn't matter.`)
  if (small.length) out.push(`Today is also ${small.map((h) => h.name).join(' and ')}. Only bring it up if it means something to you or to ${userName}.`)
  const next = coming.filter((h) => !today.some((t) => t.name === h.name)).slice(0, 2)
  if (next.length) out.push(`Coming up: ${next.map((h) => `${h.name} in ${h.inDays} day${h.inDays === 1 ? '' : 's'}`).join(', ')}. Mention it only if it fits.`)
  return out
}
