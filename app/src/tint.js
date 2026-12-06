// Batch 10: chats that take on their colors. The main color of someone's
// profile picture tints their chat (bubbles, background), in light and dark.
import { useEffect, useState } from 'react'

const STORE = 'messages-tints-v1'
const mem = new Map()
function readAll() {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}')
  } catch {
    return {}
  }
}
const keyOf = (c) => (c.avatarOverride ? `${c.avatarOverride.length}:${c.avatarOverride.slice(-24)}` : `auto:${c.avatarVersion ?? 0}`)

// The most colourful common hue of an image, as [h, s, l].
export async function tintOf(src) {
  const img = await new Promise((res, rej) => {
    const i = new Image()
    i.crossOrigin = 'anonymous'
    i.onload = () => res(i)
    i.onerror = rej
    i.src = src
  })
  const n = 24
  const canvas = document.createElement('canvas')
  canvas.width = n
  canvas.height = n
  const g = canvas.getContext('2d', { willReadFrequently: true })
  g.drawImage(img, 0, 0, n, n)
  const px = g.getImageData(0, 0, n, n).data
  // Hue buckets weighted by saturation, so skin and grey backgrounds count less.
  const buckets = Array.from({ length: 36 }, () => ({ w: 0, s: 0, l: 0 }))
  for (let i = 0; i < px.length; i += 4) {
    const [h, s, l] = rgbToHsl(px[i], px[i + 1], px[i + 2])
    if (l < 0.12 || l > 0.92 || s < 0.15) continue
    const b = buckets[Math.floor(h / 10) % 36]
    const w = s * s
    b.w += w
    b.s += s * w
    b.l += l * w
  }
  const best = buckets.reduce((a, b, i) => (b.w > a.b.w ? { b, i } : a), { b: buckets[0], i: 0 })
  if (best.b.w < 0.5) return null
  return [best.i * 10 + 5, Math.round((best.b.s / best.b.w) * 100), Math.round((best.b.l / best.b.w) * 100)]
}
function rgbToHsl(r, g, b) {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

// The chat colours for a hue, readable in light and dark.
export function tintVars([h, s], dark) {
  const sat = Math.max(40, Math.min(78, s))
  return dark
    ? { '--chat-bg': `hsl(${h} 22% 9%)`, '--sheet-bg': `hsl(${h} 22% 12%)`, '--incoming': `hsl(${h} 22% 20%)`, '--outgoing': `hsl(${h} ${sat}% 38%)`, '--in-ink': `hsl(${h} 30% 93%)`, '--out-ink': '#fff', '--meta-ink': `hsl(${h} 18% 68%)`, '--top-ink': `hsl(${h} 30% 93%)` }
    : { '--chat-bg': `hsl(${h} 55% 97%)`, '--sheet-bg': `hsl(${h} 55% 98.5%)`, '--incoming': `hsl(${h} 45% 92%)`, '--outgoing': `hsl(${h} ${sat}% 42%)`, '--in-ink': `hsl(${h} 45% 14%)`, '--out-ink': '#fff' }
}

// The tint for one character, worked out once and remembered.
export function useTint(c, getPicture, on = true) {
  const key = c ? keyOf(c) : ''
  const cached = c ? (mem.get(`${c.id}|${key}`) ?? (readAll()[c.id]?.key === key ? readAll()[c.id].hsl : undefined)) : undefined
  const [hsl, setHsl] = useState(cached)
  useEffect(() => {
    if (!on || !c || cached !== undefined) {
      setHsl(cached)
      return
    }
    let gone = false
    ;(async () => {
      let out = null
      try {
        const src = await getPicture(c.id)
        out = src ? await tintOf(src) : null
      } catch {
        out = null
      }
      mem.set(`${c.id}|${key}`, out)
      try {
        const all = readAll()
        all[c.id] = { key, hsl: out }
        localStorage.setItem(STORE, JSON.stringify(all))
      } catch {
        /* recomputed next time */
      }
      if (!gone) setHsl(out)
    })()
    return () => {
      gone = true
    }
  }, [c?.id, key, on])
  return on ? hsl : null
}
