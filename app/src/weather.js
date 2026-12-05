// Real weather from Open-Meteo (free, no key): where you are and where a
// character lives. Results are cached for half an hour.

const GEO = 'https://geocoding-api.open-meteo.com/v1/search'
const FORECAST = 'https://api.open-meteo.com/v1/forecast'
const TTL = 30 * 60_000
const CACHE = 'weather-cache-v1'

const CODES = {
  0: ['clear skies', '☀️'],
  1: ['mostly clear', '🌤️'],
  2: ['partly cloudy', '⛅'],
  3: ['overcast', '☁️'],
  45: ['fog', '🌫️'],
  48: ['freezing fog', '🌫️'],
  51: ['light drizzle', '🌦️'],
  53: ['drizzle', '🌦️'],
  55: ['heavy drizzle', '🌧️'],
  56: ['freezing drizzle', '🌧️'],
  57: ['freezing drizzle', '🌧️'],
  61: ['light rain', '🌦️'],
  63: ['rain', '🌧️'],
  65: ['heavy rain', '🌧️'],
  66: ['freezing rain', '🌧️'],
  67: ['freezing rain', '🌧️'],
  71: ['light snow', '🌨️'],
  73: ['snow', '🌨️'],
  75: ['heavy snow', '❄️'],
  77: ['snow grains', '🌨️'],
  80: ['rain showers', '🌦️'],
  81: ['rain showers', '🌧️'],
  82: ['violent rain showers', '⛈️'],
  85: ['snow showers', '🌨️'],
  86: ['heavy snow showers', '❄️'],
  95: ['a thunderstorm', '⛈️'],
  96: ['a thunderstorm with hail', '⛈️'],
  99: ['a thunderstorm with hail', '⛈️'],
}

export function usesFahrenheit(settings) {
  if (settings?.tempUnit) return settings.tempUnit === 'F'
  return /-(US|LR|MM)\b/i.test(typeof navigator !== 'undefined' ? navigator.language ?? '' : '')
}

// Places matching a name, for the pickers in Settings and the contact editor.
export async function findPlaces(query) {
  const q = String(query ?? '').trim()
  if (q.length < 2) return []
  const res = await fetch(`${GEO}?name=${encodeURIComponent(q)}&count=6&language=en&format=json`)
  if (!res.ok) throw new Error(`The place search answered ${res.status}`)
  const j = await res.json()
  return (j.results ?? []).map((r) => ({
    name: r.name,
    label: [r.name, r.admin1 && r.admin1 !== r.name ? r.admin1 : '', r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
    tz: r.timezone ?? '',
    country: r.country_code ?? '',
  }))
}

const key = (p, f) => `${Number(p.lat).toFixed(2)},${Number(p.lon).toFixed(2)},${f ? 'F' : 'C'}`
function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
function writeCache(all) {
  try {
    const keep = Object.fromEntries(Object.entries(all).filter(([, v]) => Date.now() - v.at < 6 * 3600_000))
    localStorage.setItem(CACHE, JSON.stringify(keep))
  } catch {
    /* only a cache */
  }
}

// What's cached for a place, even if a little old (null when nothing is).
export function cachedWeather(place, fahrenheit) {
  if (!place?.lat && place?.lat !== 0) return null
  const hit = readCache()[key(place, fahrenheit)]
  return hit && Date.now() - hit.at < 3 * 3600_000 ? hit : null
}

const busy = new Map()
export async function weatherAt(place, fahrenheit, { force = false } = {}) {
  if (place?.lat == null || place?.lon == null) return null
  const k = key(place, fahrenheit)
  const hit = readCache()[k]
  if (hit && !force && Date.now() - hit.at < TTL) return hit
  if (busy.has(k)) return busy.get(k)
  const job = (async () => {
    const url = `${FORECAST}?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,weather_code,is_day,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto${fahrenheit ? '&temperature_unit=fahrenheit' : ''}`
    const res = await fetch(url)
    if (!res.ok) throw new Error(`The weather service answered ${res.status}`)
    const j = await res.json()
    const code = j.current?.weather_code ?? 0
    const [desc, emoji] = CODES[code] ?? ['changeable weather', '🌡️']
    const w = {
      at: Date.now(),
      temp: Math.round(j.current?.temperature_2m ?? 0),
      high: Math.round(j.daily?.temperature_2m_max?.[0] ?? j.current?.temperature_2m ?? 0),
      low: Math.round(j.daily?.temperature_2m_min?.[0] ?? j.current?.temperature_2m ?? 0),
      wind: Math.round(j.current?.wind_speed_10m ?? 0),
      code,
      desc,
      emoji,
      isDay: j.current?.is_day !== 0,
      unit: fahrenheit ? '°F' : '°C',
      tz: j.timezone ?? '',
    }
    const all = readCache()
    all[k] = w
    writeCache(all)
    return w
  })()
  busy.set(k, job)
  try {
    return await job
  } finally {
    busy.delete(k)
  }
}

export function weatherLine(w) {
  if (!w) return ''
  return `${w.temp}${w.unit} and ${w.desc}${w.isDay ? '' : ' (dark out)'}, high ${w.high}${w.unit}, low ${w.low}${w.unit}${w.wind >= 35 ? ', very windy' : ''}`
}
