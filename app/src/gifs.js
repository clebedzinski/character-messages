// GIF search through GIPHY or Tenor (free keys, added in Settings → Images).
import { withProxy } from './main.js'

export function gifKeys(settings) {
  return { giphy: settings.imageKeys?.giphy?.trim() || '', tenor: settings.imageKeys?.tenor?.trim() || '' }
}

export function hasGifSearch(settings) {
  const k = gifKeys(settings)
  return !!(k.giphy || k.tenor)
}

async function getJson(settings, url) {
  const res = await fetch(withProxy(url, settings.proxyBase ?? ''))
  if (!res.ok) throw new Error(`GIF search failed (${res.status})`)
  return res.json()
}

export async function searchGifs(settings, query, limit = 24) {
  const q = String(query ?? '').trim()
  const { giphy, tenor } = gifKeys(settings)
  if (giphy) {
    const path = q ? `search?q=${encodeURIComponent(q)}&` : 'trending?'
    const j = await getJson(settings, `https://api.giphy.com/v1/gifs/${path}api_key=${encodeURIComponent(giphy)}&limit=${limit}&rating=r`)
    return (j.data ?? []).map((g) => ({
      url: g.images?.fixed_height?.url || g.images?.original?.url,
      preview: g.images?.fixed_height_small?.url || g.images?.fixed_height?.url,
      title: g.title || q,
      w: Number(g.images?.fixed_height?.width) || 200,
      h: Number(g.images?.fixed_height?.height) || 200,
    })).filter((g) => g.url)
  }
  if (tenor) {
    const path = q ? `search?q=${encodeURIComponent(q)}&` : 'featured?'
    const j = await getJson(settings, `https://tenor.googleapis.com/v2/${path}key=${encodeURIComponent(tenor)}&client_key=messages&limit=${limit}&contentfilter=off&media_filter=gif,tinygif`)
    return (j.results ?? []).map((g) => ({
      url: g.media_formats?.gif?.url || g.media_formats?.tinygif?.url,
      preview: g.media_formats?.tinygif?.url || g.media_formats?.gif?.url,
      title: g.content_description || q,
      w: g.media_formats?.tinygif?.dims?.[0] || 200,
      h: g.media_formats?.tinygif?.dims?.[1] || 200,
    })).filter((g) => g.url)
  }
  return []
}

// One fitting GIF for a character's [[GIF: …]] tag, picked from the top few.
export async function findGif(settings, query) {
  if (!hasGifSearch(settings)) return null
  const list = await searchGifs(settings, query, 8)
  if (!list.length) return null
  const g = list[Math.floor(Math.random() * Math.min(4, list.length))]
  return { url: g.url, title: g.title, w: g.w, h: g.h }
}
