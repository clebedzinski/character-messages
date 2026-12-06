// Wallpapers, comics and photo-journal captions.
// Like media.js, this hook gets the store's helpers in `core` and returns
// actions that are spread into the app value.
import { useState } from 'react'
import { noteDeleted } from './sync.js'
import { getDb, makeId, messageText, stripHiddenTags, completeOnce, clip, isRealPerson, hasUsableModel } from './main.js'
import { makeImage, makePhoto, shrinkImage, imageRecordSrc, genWith } from './images.js'

export const WALLPAPER_DEFAULTS = { blur: 0, dim: 25 }
// Comics are photo comics: each panel is a photorealistic film still.
const COMIC_STYLE = 'Photo comic panel: a photorealistic film still from a live-action movie, real people and real places, natural cinematic light, expressive faces, clear staging. Not a drawing, illustration, cartoon or render'
const NO_TEXT = 'No text, no letters, no speech bubbles, no captions anywhere in the picture.'

const json = (out) => JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
const jsonWith = (keys) => (v) => {
  try {
    const j = json(v)
    return keys.every((k) => j[k] !== undefined && j[k] !== '')
  } catch {
    return false
  }
}
function speakerName(raw, names, user) {
  if (!raw) return ''
  if (names.has(raw)) return raw
  if (/^(you|me|user|i)$/i.test(raw)) return user
  return [...names].find((n) => n.split(' ')[0].toLowerCase() === raw.split(' ')[0].toLowerCase()) ?? ''
}
const said = (m) => stripHiddenTags(messageText(m)).replace(/\s+/g, ' ').trim()
// Their lasting looks from Memory (eye colour, tattoos…), so drawings match.
const lasting = (c, n) => {
  const t = (c.memory?.looks ?? []).map((x) => x.text).join(', ')
  return t ? `. ${clip(t, n)}` : ''
}

export function useArt(core) {
  const s = () => core.settingsRef.current
  const [comicJobs, setComicJobs] = useState({}) // convId → { step, done, total }
  const job = (convId, v) => setComicJobs((all) => (v ? { ...all, [convId]: v } : Object.fromEntries(Object.entries(all).filter(([k]) => k !== convId))))

  async function putImage(record) {
    await (await getDb()).put('images', record)
    const withSrc = { ...record, src: imageRecordSrc(record) }
    const rest = core.imagesRef.current.filter((i) => i.id !== record.id)
    core.setImages([...rest, withSrc])
    return withSrc
  }
  async function patchImage(id, patch) {
    const db = await getDb()
    const rec = await db.get('images', id)
    if (!rec) return
    const next = { ...rec, ...patch }
    await db.put('images', { ...next, syncAt: Date.now() })
    core.setImages(core.imagesRef.current.map((i) => (i.id === id ? { ...i, ...patch } : i)))
  }
  async function dropImages(ids) {
    const db = await getDb()
    for (const id of ids) await db.delete('images', id)
    noteDeleted('images', ids)
    const gone = new Set(ids)
    for (const i of core.imagesRef.current) if (gone.has(i.id) && i.src?.startsWith('blob:')) URL.revokeObjectURL(i.src)
    core.setImages(core.imagesRef.current.filter((i) => !gone.has(i.id)))
  }

  // ---------- wallpapers ----------
  async function setWallpaper(convId, patch) {
    const conv = core.findConversation(convId)
    if (!conv) return
    const wallpaper = patch === null ? null : { ...WALLPAPER_DEFAULTS, ...(conv.wallpaper ?? {}), ...patch }
    await core.patchConversation(convId, { wallpaper })
  }
  async function uploadWallpaper(convId, file) {
    const dataUrl = await shrinkImage(file, 1440, 0.86)
    const rec = await putImage({ id: makeId('img'), conversationId: convId, kind: 'wallpaper', prompt: 'Your picture', dataUrl, createdAt: Date.now(), provider: 'Uploaded' })
    await setWallpaper(convId, { imageId: rec.id, blur: 0 })
    return rec
  }
  // Paints the place the story is happening in right now, without people.
  async function paintWallpaper(convId) {
    const recent = core
      .conversationMessages(convId)
      .filter((m) => m.sender === 'user' || m.sender === 'character' || m.sender === 'system')
      .slice(-14)
      .map(said)
      .filter(Boolean)
      .join('\n')
    let place = ''
    const placeSystem =
      'You describe where a story is happening right now, as a picture for a phone wallpaper. Only the place, the time of day, the light and the weather. No people, no animals in focus, no text. 25 to 60 words, one paragraph, no preamble.'
    const placeInput = `The story so far (latest at the bottom):\n${clip(recent, 3000)}`
    let writer = null
    if (hasUsableModel(s()) && recent) {
      try {
        place = await completeOnce(s(), placeSystem, placeInput, 220, { maxAttempts: 3 })
        writer = { system: placeSystem, input: placeInput, output: place }
        place = clip(stripHiddenTags(place).replace(/\s+/g, ' ').trim(), 400)
      } catch {
        place = ''
      }
    }
    if (!place) place = recent ? `the setting of this moment: ${clip(recent.split('\n').slice(-3).join(' '), 300)}` : 'a quiet city at dusk'
    const prompt = `Phone wallpaper, a photorealistic photograph: ${place}. Real camera photo, atmospheric natural light, gentle depth of field, low contrast so text stays readable, no people, no text. Not an illustration or painting.`
    const r = await makeImage(s(), prompt, 0, { raw: true, shape: 'portrait' })
    if (r.demo) throw new Error(`Couldn't paint a wallpaper. Image services didn't answer. ${(r.errors ?? []).slice(-2).join(' · ')}`.trim())
    const rec = await putImage({
      id: makeId('img'),
      conversationId: convId,
      kind: 'wallpaper',
      prompt,
      blob: r.blob,
      dataUrl: r.blob ? undefined : r.url,
      createdAt: Date.now(),
      provider: `🖼️ ${r.provider}`,
      gen: genWith(r, { brief: 'A wallpaper of where the story is right now.', ...(writer ? { writer } : { from: `Built by the app from the latest messages:\n${clip(recent, 600)}` }) }),
    })
    await setWallpaper(convId, { imageId: rec.id, blur: 0 })
    return rec
  }

  // ---------- comics ----------
  function comicSource(convId, { fromId, size = 8 } = {}) {
    const msgs = core.conversationMessages(convId).filter((m) => (m.sender === 'user' || m.sender === 'character') && said(m))
    if (!msgs.length) return []
    const i = fromId ? msgs.findIndex((m) => m.id === fromId) : -1
    return i >= 0 ? msgs.slice(i, i + size) : msgs.slice(-size)
  }
  function castOf(convId) {
    const conv = core.findConversation(convId)
    const user = core.userNameFor(convId)
    const people = (conv?.characterIds ?? []).map((id) => core.findCharacter(id)).filter(Boolean)
    const lines = people.map((c) => {
      if (isRealPerson(c)) return `${c.name}: draw as a simple, stylised figure with no likeness of any real person.`
      const looks = c.look?.description || c.appearance || clip(c.description ?? '', 200)
      return `${c.name}: ${looks}${lasting(c, 240)}`
    })
    lines.push(`${user}: the reader's own character; keep them simple, often seen from behind or in part.`)
    return { people, user, text: lines.join('\n') }
  }
  async function drawPanel(convId, panel, cast, index) {
    const look = core.lookRefsFor?.(convId)
    const inPanel = cast.people.filter((c) => new RegExp(`\\b${c.name.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(`${panel.scene} ${panel.speaker}`))
    const visual = inPanel
      .filter((c) => !isRealPerson(c))
      .map((c) => `${c.name.split(' ')[0]}: ${c.look?.description || c.appearance || clip(c.description ?? '', 140)}${lasting(c, 160)}`)
      .join('; ')
    const prompt = `${COMIC_STYLE}. ${panel.scene}${visual ? ` Characters: ${visual}.` : ''} ${NO_TEXT}`
    const r = look?.refs?.length
      ? await makePhoto(s(), prompt, {
          reference: look.refs,
          referencePrompt: `Make this a photorealistic film still for a photo comic, like a frame from a live-action movie. The people in the reference pictures appear in it: keep their faces, hair and features recognisable (${look.who}). ${panel.scene} ${NO_TEXT}`,
          shape: 'square',
          raw: true,
        })
      : await makeImage(s(), prompt, index, { raw: true, shape: 'square' })
    return r
  }
  async function makeComic(convId, { fromId, size = 8 } = {}) {
    const slice = comicSource(convId, { fromId, size })
    if (slice.length < 2) throw new Error('A comic needs at least two messages.')
    if (!hasUsableModel(s())) throw new Error('A comic needs an AI model. Add a key in Settings.')
    const cast = castOf(convId)
    const who = (m) => (m.sender === 'user' ? cast.user : core.findCharacter(m.characterId)?.name ?? 'Someone')
    const count = Math.max(3, Math.min(6, Math.round(slice.length * 0.6)))
    job(convId, { step: 'planning', done: 0, total: count })
    try {
      const planSystem =
        'You turn a stretch of a texting roleplay into a short comic strip. Show what is happening in the story; when people are only texting, show each of them with their phone where they are. Reply with JSON only.'
      const planInput = [
        `Cast:\n${cast.text}`,
        `Messages:\n${slice.map((m) => `${who(m)}: ${clip(said(m), 400)}`).join('\n')}`,
        `Return {"title":"2 to 5 words","panels":[{"scene":"what the panel shows, 20 to 50 words, visual only, names allowed","speaker":"exact name of who speaks, or empty","line":"what they say, at most 90 characters, taken or shortened from the messages","caption":"optional narration, at most 60 characters"}]} with exactly ${count} panels in story order.`,
      ].join('\n\n')
      const out = await completeOnce(s(), planSystem, planInput, 1400, { temperature: 0.7, validate: jsonWith(['panels']), maxAttempts: 3 })
      const planner = { system: planSystem, input: planInput, output: out }
      const plan = json(out)
      const names = new Set([cast.user, ...cast.people.map((c) => c.name)])
      const panels = (Array.isArray(plan.panels) ? plan.panels : [])
        .slice(0, 6)
        .map((p) => ({
          scene: clip(String(p.scene ?? '').trim(), 400),
          speaker: speakerName(String(p.speaker ?? '').trim(), names, cast.user),
          line: clip(String(p.line ?? '').trim(), 120),
          caption: clip(String(p.caption ?? '').trim(), 80),
        }))
        .filter((p) => p.scene)
      if (!panels.length) throw new Error("The AI didn't plan any panels. Try again.")
      job(convId, { step: 'drawing', done: 0, total: panels.length })
      const comicId = makeId('comic')
      const made = new Array(panels.length)
      let done = 0
      const errors = []
      let next = 0
      const worker = async () => {
        while (next < panels.length) {
          const k = next++
          try {
            const r = await drawPanel(convId, panels[k], cast, k)
            if (r.demo) throw new Error((r.errors ?? []).slice(-1)[0] ?? 'no image service answered')
            const rec = await putImage({
              id: makeId('img'),
              conversationId: convId,
              kind: 'comic-panel',
              comicId,
              prompt: panels[k].scene,
              blob: r.blob,
              dataUrl: r.blob ? undefined : r.url,
              createdAt: Date.now(),
              provider: r.provider,
              gen: genWith(r, { brief: `Comic panel ${k + 1} of ${panels.length}: ${panels[k].scene}`, writer: planner }),
            })
            made[k] = rec
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err))
          }
          done += 1
          job(convId, { step: 'drawing', done, total: panels.length })
        }
      }
      await Promise.all([worker(), worker()])
      if (!made.some(Boolean)) throw new Error(`Couldn't draw the comic. Image services didn't answer. ${errors.slice(-2).join(' · ')}`.trim())
      job(convId, { step: 'lettering', done, total: panels.length })
      const title = clip(String(plan.title ?? 'Comic').replace(/^["']|["']$/g, ''), 60)
      const record = {
        id: comicId,
        conversationId: convId,
        kind: 'comic',
        title,
        prompt: title,
        panels: panels.map((p, k) => ({ ...p, imageId: made[k]?.id ?? null })),
        fromId: slice[0].id,
        toId: slice.at(-1).id,
        createdAt: Date.now(),
        provider: '💬 Comic',
        // The page itself is lettered by the app; each panel keeps its own prompt.
        gen: { composite: true, brief: `A comic page put together by the app from ${made.filter(Boolean).length} AI-drawn panels, with the speech bubbles and captions added on top.`, at: Date.now() },
      }
      const blob = await renderComic({ title, panels: record.panels.map((p, k) => ({ ...p, src: made[k]?.src })) }).catch(() => null)
      const saved = await putImage(blob ? { ...record, blob } : record)
      core.noteEvent?.('comic')
      return saved
    } finally {
      job(convId, null)
    }
  }
  async function setComicPanel(comicId, index, patch) {
    const comic = core.imagesRef.current.find((i) => i.id === comicId)
    if (!comic) return
    const panels = comic.panels.map((p, k) => (k === index ? { ...p, ...patch } : p))
    const srcOf = (id) => core.imagesRef.current.find((i) => i.id === id)?.src
    const blob = await renderComic({ title: comic.title, panels: panels.map((p) => ({ ...p, src: srcOf(p.imageId) })) }).catch(() => null)
    const db = await getDb()
    const rec = await db.get('images', comicId)
    if (!rec) return
    const next = { ...rec, panels, ...(blob ? { blob, dataUrl: undefined } : {}) }
    await db.put('images', { ...next, syncAt: Date.now() })
    if (comic.src?.startsWith('blob:')) URL.revokeObjectURL(comic.src)
    core.setImages(core.imagesRef.current.map((i) => (i.id === comicId ? { ...next, src: imageRecordSrc(next) } : i)))
  }
  async function deleteComic(comicId) {
    const ids = core.imagesRef.current.filter((i) => i.id === comicId || i.comicId === comicId).map((i) => i.id)
    await dropImages(ids)
  }

  // ---------- photo journal ----------
  async function setCaption(imageId, caption) {
    await patchImage(imageId, { caption: clip(caption.trim(), 240) })
  }
  // Writes short scrapbook captions for the journal's pictures that have none.
  async function captionJournal(convId, entries) {
    const todo = entries.filter((e) => !e.caption).slice(0, 24)
    if (!todo.length) return 0
    const msgs = core.conversationMessages(convId)
    const near = (t) =>
      msgs
        .filter((m) => Math.abs(m.createdAt - t) < 30 * 60e3 && (m.sender === 'user' || m.sender === 'character'))
        .slice(-4)
        .map((m) => `${m.sender === 'user' ? core.userNameFor(convId) : core.findCharacter(m.characterId)?.name ?? 'Someone'}: ${clip(said(m), 160)}`)
        .join(' / ')
    const out = await completeOnce(
      s(),
      'You write captions for a photo journal of a story told in text messages. Each caption is one warm, specific sentence of 6 to 16 words, past tense, like a scrapbook note. No hashtags, no quotes around it. Reply with JSON only.',
      `Pictures:\n${todo
        .map((e) => `${e.id} · ${new Date(e.createdAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })} · ${e.kind === 'photo' ? `photo sent by ${e.who}` : 'illustration'} · shows: ${clip(e.prompt ?? '', 220)}${e.line ? ` · message: ${clip(e.line, 160)}` : ''} · chat around it: ${near(e.createdAt) || '-'}`)
        .join('\n')}\n\nReturn {"captions":{"<id>":"caption", ...}} for every picture.`,
      1400,
      { temperature: 0.7, validate: jsonWith(['captions']), maxAttempts: 3 },
    )
    const caps = json(out).captions ?? {}
    let n = 0
    for (const e of todo) {
      const c = typeof caps[e.id] === 'string' ? caps[e.id].replace(/^["“]|["”]$/g, '').trim() : ''
      if (c) {
        await setCaption(e.id, c)
        n += 1
      }
    }
    return n
  }

  return {
    comicJobs,
    setWallpaper,
    uploadWallpaper,
    paintWallpaper,
    comicSource,
    makeComic,
    setComicPanel,
    deleteComic,
    setCaption,
    captionJournal,
  }
}

// ---------- comic strip picture ----------
const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const i = new Image()
    i.crossOrigin = 'anonymous'
    i.onload = () => resolve(i)
    i.onerror = reject
    i.src = src
  })
function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
function wrap(ctx, text, max) {
  const words = text.split(/\s+/).filter(Boolean)
  const lines = []
  let line = ''
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (ctx.measureText(t).width > max && line) {
      lines.push(line)
      line = w
    } else line = t
  }
  if (line) lines.push(line)
  return lines
}
const COMIC_FONT = '"Comic Neue", "Comic Sans MS", "Chalkboard SE", "Segoe Print", system-ui, sans-serif'

// Draws the panels, speech bubbles and captions into one picture to save or share.
export async function renderComic({ title, panels }) {
  const W = 1080
  const g = 18
  const cell = (W - g * 3) / 2
  const head = 92
  const rows = Math.ceil(panels.length / 2)
  const H = head + rows * (cell + g) + g
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#fffaf0'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#111'
  ctx.font = `bold 48px ${COMIC_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(title.toUpperCase(), W / 2, head / 2 + 6, W - 2 * g)
  const pics = await Promise.all(panels.map((p) => (p.src ? loadImage(p.src).catch(() => null) : null)))
  panels.forEach((p, k) => {
    const row = Math.floor(k / 2)
    const lone = k === panels.length - 1 && panels.length % 2 === 1
    const x = lone ? g : g + (k % 2) * (cell + g)
    const y = head + row * (cell + g)
    const w = lone ? W - 2 * g : cell
    const h = cell
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    const img = pics[k]
    if (img) {
      const k2 = Math.max(w / img.naturalWidth, h / img.naturalHeight)
      const iw = img.naturalWidth * k2
      const ih = img.naturalHeight * k2
      ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih)
    } else {
      ctx.fillStyle = '#e9e2d0'
      ctx.fillRect(x, y, w, h)
      ctx.fillStyle = '#6b6252'
      ctx.font = `italic 24px ${COMIC_FONT}`
      ctx.textAlign = 'center'
      wrap(ctx, p.scene ?? '', w - 60)
        .slice(0, 6)
        .forEach((l, i) => ctx.fillText(l, x + w / 2, y + h / 2 - 60 + i * 30))
    }
    ctx.restore()
    ctx.lineWidth = 6
    ctx.strokeStyle = '#111'
    ctx.strokeRect(x, y, w, h)
    // speech bubble
    if (p.line) {
      ctx.font = `bold 25px ${COMIC_FONT}`
      const maxW = Math.min(w * 0.66, 420)
      const lines = wrap(ctx, p.line, maxW - 36).slice(0, 5)
      const tw = Math.max(...lines.map((l) => ctx.measureText(l).width), p.speaker ? ctx.measureText(p.speaker.toUpperCase()).width * 0.7 : 0)
      const bw = Math.min(maxW, tw + 40)
      const bh = lines.length * 30 + (p.speaker ? 52 : 30)
      const right = k % 2 === 1
      const bx = right ? x + w - bw - 18 : x + 18
      const by = y + 18
      ctx.fillStyle = '#fff'
      ctx.strokeStyle = '#111'
      ctx.lineWidth = 3
      rounded(ctx, bx, by, bw, bh, 26)
      ctx.fill()
      ctx.stroke()
      // tail
      const tx = right ? bx + bw * 0.7 : bx + bw * 0.3
      ctx.beginPath()
      ctx.moveTo(tx - 14, by + bh - 2)
      ctx.lineTo(tx + (right ? 18 : -18), by + bh + 30)
      ctx.lineTo(tx + 14, by + bh - 2)
      ctx.fillStyle = '#fff'
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(tx - 14, by + bh)
      ctx.lineTo(tx + (right ? 18 : -18), by + bh + 30)
      ctx.lineTo(tx + 14, by + bh)
      ctx.stroke()
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      let ty = by + 14
      if (p.speaker) {
        ctx.fillStyle = '#7b1fa2'
        ctx.font = `bold 17px ${COMIC_FONT}`
        ctx.fillText(p.speaker.toUpperCase(), bx + 20, ty)
        ty += 24
      }
      ctx.fillStyle = '#111'
      ctx.font = `bold 25px ${COMIC_FONT}`
      lines.forEach((l, i) => ctx.fillText(l, bx + 20, ty + i * 30))
    }
    if (p.caption) {
      ctx.font = `bold 20px ${COMIC_FONT}`
      const lines = wrap(ctx, p.caption, w - 80).slice(0, 2)
      const cw = Math.min(w - 36, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 28)
      const ch = lines.length * 26 + 16
      const cx = x + 12
      const cy = y + h - ch - 12
      ctx.fillStyle = '#ffe680'
      ctx.fillRect(cx, cy, cw, ch)
      ctx.lineWidth = 3
      ctx.strokeStyle = '#111'
      ctx.strokeRect(cx, cy, cw, ch)
      ctx.fillStyle = '#111'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      lines.forEach((l, i) => ctx.fillText(l, cx + 14, cy + 8 + i * 26))
    }
  })
  return await new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not draw the comic'))), 'image/jpeg', 0.9))
}
