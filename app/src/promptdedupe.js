// Image prompts are cleaned before they leave the device: repeated phrases
// come out, the forbidden illustration line is stripped, and every prompt
// starts with "an image of ".

const STYLIZED = /stylized[\w\s,]*not a photograph(?:,\s*not photorealistic)?(?:,?\s*of)?/gi

export function dedupePrompt(text) {
  let t = String(text ?? '')
    .replace(STYLIZED, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return ''

  // Drop immediately repeated runs of three or more words.
  t = t.replace(/\b((?:[\w'-]+\s+){2,}[\w'-]+)(?:[,\s]+\1)+\b/gi, '$1')

  // Drop duplicate sentences, keeping the first.
  const sentences = t.split(/(?<=[.!?])\s+/)
  const seenSent = new Set()
  const kept = []
  for (const s of sentences) {
    const key = s.toLowerCase().replace(/[^\w\s]/g, '').trim()
    if (!key || seenSent.has(key)) continue
    seenSent.add(key)
    kept.push(s)
  }
  t = kept.join(' ')

  // Drop a long chunk that already appeared earlier in the prompt.
  const words = t.split(' ')
  if (words.length >= 12) {
    const out = []
    const seen = new Set()
    for (let i = 0; i < words.length; ) {
      let skip = 0
      for (let n = Math.min(18, words.length - i); n >= 6; n -= 1) {
        const chunk = words.slice(i, i + n).join(' ').toLowerCase()
        if (seen.has(chunk)) {
          skip = n
          break
        }
      }
      if (skip) {
        i += skip
        continue
      }
      const word = words[i]
      out.push(word)
      if (out.length >= 6) seen.add(out.slice(-6).join(' ').toLowerCase())
      i += 1
    }
    t = out.join(' ')
  }

  return t.replace(/\s+/g, ' ').trim()
}

export function prepareImagePrompt(text) {
  let t = dedupePrompt(text)
  t = t.replace(/^(an image|a photo|a picture|a photograph) of\s+/i, '').trim()
  if (!t) t = 'a scene'
  return `an image of ${t}`.replace(/\s+/g, ' ').trim()
}
