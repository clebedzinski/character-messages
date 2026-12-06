// The studio (Batch 9): photos of the two of you, each character's own sticker
// pack, memes, photo dumps, your photo edited the way you ask, tiny looping
// clips and doodles. useStudio() runs inside the app store and gets its
// helpers as `core`. Nothing here shows a real person: they get no stickers
// or clips of themselves, and their photos stay of things around them.
import { useRef } from 'react'
import { completeOnce, hasUsableModel, isRealPerson, clip as cut } from './main.js'

export const STICKER_MOODS = [
  { id: 'happy', emoji: '😊', words: 'a big happy smile', also: /smile|glad|yay|good/ },
  { id: 'laughing', emoji: '😂', words: 'laughing so hard their eyes are squeezed shut', also: /laugh|lol|haha|lmao|funny/ },
  { id: 'love', emoji: '🥰', words: 'lovestruck, little hearts around them', also: /heart|love|aww|cute|crush/ },
  { id: 'shocked', emoji: '😱', words: 'shocked, jaw dropped, eyes wide', also: /shock|wow|omg|surpris|gasp/ },
  { id: 'sad', emoji: '😢', words: 'teary-eyed and pouting', also: /sad|cry|sorry|tear|pout/ },
  { id: 'sleepy', emoji: '😴', words: 'sleepy, mid-yawn', also: /sleep|tired|yawn|night|bed/ },
]
export const moodOf = (raw) => {
  const t = String(raw ?? '').toLowerCase()
  return STICKER_MOODS.find((m) => m.id === t) ?? STICKER_MOODS.find((m) => m.also.test(t)) ?? null
}
export function packSticker(value) {
  const [kind, characterId, mood, name] = String(value ?? '').split('|')
  return kind === 'pack' ? { characterId, mood, name } : null
}

// Only plain drawing elements survive, with plain attributes.
const SVG_TAGS = new Set(['path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect', 'g'])
const SVG_ATTRS = new Set(['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'points', 'stroke', 'stroke-width', 'fill', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity'])
export function cleanSvg(text) {
  const src = String(text ?? '')
  const a = src.indexOf('<svg')
  const b = src.lastIndexOf('</svg>')
  if (a < 0 || b < 0) return null
  let doc
  try {
    doc = new DOMParser().parseFromString(src.slice(a, b + 6), 'image/svg+xml')
  } catch {
    return null
  }
  if (doc.querySelector('parsererror')) return null
  let count = 0
  const walk = (el, depth) => {
    let out = ''
    for (const child of el.children) {
      const tag = child.tagName.toLowerCase()
      if (!SVG_TAGS.has(tag) || depth > 3 || count > 60) continue
      count++
      const attrs = [...child.attributes]
        .filter((x) => SVG_ATTRS.has(x.name) && /^[\w\s.,#%()+-]*$/.test(x.value) && !/url|script|expression/i.test(x.value))
        .map((x) => `${x.name}="${x.value.slice(0, 4000)}"`)
        .join(' ')
      out += tag === 'g' ? `<g ${attrs}>${walk(child, depth + 1)}</g>` : `<${tag} ${attrs}/>`
    }
    return out
  }
  const body = walk(doc.documentElement, 0)
  if (!count) return null
  const vb = /^[\d\s.-]+$/.test(doc.documentElement.getAttribute('viewBox') ?? '') ? doc.documentElement.getAttribute('viewBox') : '0 0 200 200'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="none" stroke="#222" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
}

export function useStudio(core) {
  const busy = useRef(new Set())
  const s = () => core.settingsRef.current
  const first = (c) => c?.name.split(' ')[0] ?? 'They'
  async function once(key, fn) {
    if (busy.current.has(key)) return null
    busy.current.add(key)
    try {
      return await fn()
    } finally {
      busy.current.delete(key)
    }
  }
  async function setPart(messageId, vi, key, patch) {
    await core.updateMessage(messageId, (m) => ({
      ...m,
      versions: m.versions.map((v, i) => (i === vi && v[key] ? { ...v, [key]: typeof patch === 'function' ? patch(v[key]) : { ...v[key], ...patch } } : v)),
    }))
  }
  const failed = (err) => (err instanceof Error ? err.message.slice(0, 200) : 'failed')

  // ---------- their own stickers ----------
  const packOf = (characterId) => core.findCharacter(characterId)?.stickers?.items ?? []
  async function makeStickerPack(characterId) {
    const c = core.findCharacter(characterId)
    if (!c || isRealPerson(c)) return null
    return once(`stickers:${characterId}`, async () => {
      const { reference, appearance } = await core.lookOf(c)
      const items = []
      for (const mood of STICKER_MOODS) {
        try {
          const prompt = `A die-cut photo sticker of one person${appearance ? `: ${cut(appearance, 400)}` : ` (${cut(c.description ?? '', 200)})`}. ${mood.words}. A photo sticker: a photorealistic cut-out photograph of a real-looking person, head and shoulders, with a thick white die-cut border around the figure, plain white background. Not a cartoon, drawing or illustration. No text, letters or watermark. An adult.`
          const record = await core.makePicture({
            prompt,
            reference,
            referencePrompt: `Turn the person in the reference picture into a photo chat sticker: a photorealistic cut-out photograph of the same person, same face, hair, skin tone and features, ${mood.words}. A thick white die-cut border, plain white background, head and shoulders. Keep it a real photograph, not a cartoon or drawing. No text. An adult.`,
            shape: 'square',
            kind: 'sticker',
            from: c.id,
            label: `🏷️ ${first(c)}'s sticker`,
            brief: `${first(c)}'s ${mood.id} sticker`,
          })
          items.push({ mood: mood.id, imageId: record.id })
          await core.patchCharacter(c.id, { stickers: { at: Date.now(), items: [...items] } })
        } catch (err) {
          if (!items.length) {
            core.fail(err)
            return null
          }
        }
      }
      if (items.length) core.showToast(`🏷️ ${first(c)}'s stickers are ready`)
      core.noteEvent?.('sticker-pack')
      return items
    })
  }
  async function deleteStickerPack(characterId) {
    await core.patchCharacter(characterId, { stickers: undefined })
  }
  // [[STICKER: laughing]] → their own sticker, or the matching emoji one.
  function stickerFor(characterId, raw) {
    const mood = moodOf(raw)
    if (!mood) return null
    const c = core.findCharacter(characterId)
    if (s().stickerPacks !== false && packOf(characterId).some((x) => x.mood === mood.id)) return `pack|${characterId}|${mood.id}|${first(c)}`
    return mood.emoji
  }

  // ---------- memes, dumps, clips, doodles that arrive in a text ----------
  async function developMedia(messageId, vi) {
    const m = core.findMessage(messageId)
    const v = m?.versions[vi]
    if (!v) return
    if (v.meme && v.meme.status !== 'ready') makeMeme(messageId, vi)
    if (v.dump) developDump(messageId, vi)
    if (v.clip && v.clip.status !== 'ready') developClip(messageId, vi)
    if (v.doodle && v.doodle.status !== 'ready') drawDoodle(messageId, vi)
  }
  async function makeMeme(messageId, vi) {
    const m = core.findMessage(messageId)
    const meme = m?.versions[vi]?.meme
    const c = core.findCharacter(m?.characterId)
    if (!meme || !c) return
    await setPart(messageId, vi, 'meme', { status: 'loading', error: undefined })
    try {
      const record = await core.makePicture({
        prompt: `A photorealistic photo for a meme: ${meme.picture}. A real camera photograph, funny and expressive, one clear subject, like a classic reaction photo. No text, letters or captions anywhere in the picture. Not a real or famous person; any person shown is an adult.`,
        shape: 'square',
        convId: m.conversationId,
        messageId,
        from: c.id,
        kind: 'meme',
        label: `😂 ${first(c)}'s meme`,
        brief: `A meme ${c.name} made: "${[meme.top, meme.bottom].filter(Boolean).join(' / ')}"`,
      })
      await setPart(messageId, vi, 'meme', { status: 'ready', imageId: record.id })
      core.noteEvent?.('meme')
    } catch (err) {
      await setPart(messageId, vi, 'meme', { status: 'failed', error: failed(err) })
    }
  }
  async function developDump(messageId, vi) {
    const m = core.findMessage(messageId)
    const c = core.findCharacter(m?.characterId)
    const items = m?.versions[vi]?.dump?.items ?? []
    if (!c) return
    return once(`dump:${messageId}:${vi}`, async () => {
      for (let i = 0; i < items.length; i++) {
        const cur = core.findMessage(messageId)?.versions[vi]?.dump?.items[i]
        if (!cur || cur.status === 'sent') continue
        const put = (patch) => setPart(messageId, vi, 'dump', (d) => ({ ...d, items: d.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
        await put({ status: 'developing', error: undefined })
        try {
          const record = await core.shootPhoto({ c, convId: m.conversationId, at: m.createdAt, messageId, brief: cur.brief, kind: cur.kind })
          await put({ status: 'sent', imageId: record.id })
        } catch (err) {
          await put({ status: 'failed', error: failed(err) })
        }
      }
      core.noteEvent?.('photo-dump')
    })
  }
  // A tiny loop: a selfie, then the same moment twice more as it moves.
  async function developClip(messageId, vi) {
    const m = core.findMessage(messageId)
    const c = core.findCharacter(m?.characterId)
    const clip = m?.versions[vi]?.clip
    if (!c || !clip || isRealPerson(c)) return
    return once(`clip:${messageId}:${vi}`, async () => {
      await setPart(messageId, vi, 'clip', { status: 'developing', error: undefined })
      try {
        const f0 = await core.shootPhoto({ c, convId: m.conversationId, at: m.createdAt, messageId, brief: `a selfie, just about to do this: ${clip.action}`, kind: 'selfie' })
        const ref = await core.imageDataUrl(f0.id)
        const frames = [f0.id]
        for (const ask of [`${c.name} is now doing this, caught mid-motion: ${clip.action}`, `${c.name} at the peak of the motion: ${clip.action}`]) {
          const f = await core.editPicture({ ref, base: f0.prompt, ask, shape: f0.shape, convId: m.conversationId, messageId, from: c.id, kind: 'clip-frame', label: `🎞️ ${first(c)}'s clip`, brief: `A frame of ${first(c)}'s clip: ${clip.action}` })
          frames.push(f.id)
        }
        await setPart(messageId, vi, 'clip', { status: 'ready', frames })
        core.noteEvent?.('clip')
      } catch (err) {
        await setPart(messageId, vi, 'clip', { status: 'failed', error: failed(err) })
      }
    })
  }
  async function svgDoodle(subject) {
    const out = await completeOnce(
      s(),
      'You draw quick doodles as simple SVG line drawings. Reply with the SVG only.',
      `Draw "${subject}" the way someone doodles with a finger in a chat: a few simple strokes, cute and easy to read. viewBox="0 0 200 200". Use only <path>, <circle>, <ellipse>, <line>, <polyline>, <polygon> and <rect>, with stroke, stroke-width, fill (none or one flat colour), stroke-linecap and stroke-linejoin. No text, gradients, images, styles or scripts. At most 25 shapes.`,
      1400,
      { temperature: 0.8, maxAttempts: 3, validate: (v) => !!cleanSvg(v) },
    )
    return cleanSvg(out)
  }
  async function drawDoodle(messageId, vi) {
    const m = core.findMessage(messageId)
    const d = m?.versions[vi]?.doodle
    if (!d) return
    await setPart(messageId, vi, 'doodle', { status: 'drawing', error: undefined })
    try {
      const svg = await svgDoodle(d.subject)
      if (!svg) throw new Error('The drawing came out blank.')
      await setPart(messageId, vi, 'doodle', { status: 'ready', svg })
    } catch (err) {
      await setPart(messageId, vi, 'doodle', { status: 'failed', error: failed(err) })
    }
  }

  // ---------- asking for things ----------
  async function askTogether(convId) {
    await core.send?.(convId, 'Send me a photo of us? 📸')
  }
  async function askEdit(convId, messageId, ask) {
    const m = core.findMessage(messageId)
    if (!m?.image || !ask.trim()) return
    await core.send?.(convId, `Can you edit this photo for me? ${ask.trim()}`, undefined, { id: m.id, from: 'You', text: 'Photo' })
  }

  // ---------- what they know they can do ----------
  function studioExtras(convId, characterId) {
    const c = characterId ? core.findCharacter(characterId) : null
    const conv = core.findConversation(convId)
    if (!c || !conv) return []
    const st = s()
    const user = core.userNameFor(convId)
    const real = isRealPerson(c)
    const lines = []
    const pack = packOf(c.id)
    if (pack.length && st.stickerPacks !== false) lines.push(`You have your own sticker pack (${pack.map((x) => x.mood).join(', ')}). Now and then, instead of an emoji, send one: [[STICKER: mood]].`)
    if (st.memes !== false) lines.push(`Rarely, when something ${user} said is meme-worthy, send a meme: [[MEME: top text | bottom text | the picture (a reaction image, an animal, a scene; never a real or famous person)]].`)
    if (st.photos !== false)
      lines.push(`After a trip, a party or a big weekend you can send a photo dump instead of one photo: [[PHOTO_DUMP: photo 1 | photo 2 | photo 3 | photo 4]] (4 to 6 short descriptions${real ? '' : '; start one with "selfie:" for a photo of yourself'}).`)
    if (!real && st.clips !== false) lines.push(`Now and then, instead of a selfie, send a tiny looping clip of yourself: [[CLIP: what you do (a wave, a laugh, a wink…)]]. Rarely.`)
    const recent = core.conversationMessages(convId).slice(-8)
    const yours = [...recent].reverse().find((m) => m.sender === 'user' && m.image && !m.viewOnce)
    if (yours && st.photos !== false) lines.push(`${user} recently sent you a photo. If they ask you to change it (put them somewhere else, add something, make it a painting), you can: add [[EDIT_PHOTO: exactly what to change]].`)
    if (st.doodles !== false) {
      const last = recent.filter((m) => m.sender === 'user').at(-1)
      if (last?.doodle) lines.push(`${user} just drew you a doodle (the picture they sent). Say what you see, react to it, and maybe draw one back: [[DOODLE: what you draw]].`)
      else lines.push(`Rarely, you can doodle something for ${user}: [[DOODLE: what you draw]].`)
    }
    return lines.length ? [`Extras you can send (each one hidden at the end of your text, at most one per message):\n${lines.map((l) => `- ${l}`).join('\n')}`] : []
  }

  return {
    makeStickerPack,
    deleteStickerPack,
    stickerFor,
    developMedia,
    makeMeme,
    developDump,
    developClip,
    drawDoodle,
    svgDoodle,
    askTogether,
    askEdit,
    studioExtras,
  }
}
