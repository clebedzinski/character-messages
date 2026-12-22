// Image generation for the Storybook and "Imagine". Results are turned into
// Blobs and stored in IndexedDB, so pictures survive closing the app (links
// from most providers expire within hours).
import { IMAGE_PROVIDERS, imagePrompt, demoImage, randomSeed, withProxy, GEMINI_SAFETY } from './main.js'
import { noteGen } from './gen.js'
import { guardedPrompt, ADULT_NEGATIVE, AdultGuardError } from './adultimages.js'
import { prepareImagePrompt } from './promptdedupe.js'
import { skipAdultImageServices } from './minors.js'
export { noteGen, genAt } from './gen.js'

// Honour the optional proxy prefix from Settings → Advanced for every image
// request, the same way chat requests do.
let proxyBase = ''
// Settings of the request in progress (the adult-content services read their model and address from here).
let cfg = {}
const realFetch = (...a) => globalThis.fetch(...a)
const fetch = (url, init) => realFetch(typeof url === 'string' && proxyBase && /^https:\/\//.test(url) ? withProxy(url, proxyBase) : url, init)

const TIMEOUT = 60000

// Portrait shots look like phone photos; the rest stay square.
const SHAPES = {
  square: { w: 832, h: 832, openai: '1024x1024', fal: 'square_hd', aspect: '1:1' },
  portrait: { w: 768, h: 1024, openai: '1024x1536', fal: 'portrait_4_3', aspect: '3:4' },
  landscape: { w: 1024, h: 768, openai: '1536x1024', fal: 'landscape_4_3', aspect: '4:3' },
}
let shape = SHAPES.square
let extraNegative = ''
const negativePrompt = (base) => [base, extraNegative].filter(Boolean).join(', ')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function imageRecordSrc(record) {
  const src = record.blob instanceof Blob && record.blob.size ? URL.createObjectURL(record.blob) : record.dataUrl ?? record.url ?? ''
  if (src && madeByAI(record)) noteGen(src, { recordId: record.id })
  return src
}

// ---------- what went into a picture ----------
// Every AI picture keeps what was actually sent for it (the exact prompt, the
// reference pictures, the service, size and seed) plus what shaped that prompt.
// Uploaded pictures and the user's own photos are not AI-made.
export function madeByAI(record) {
  if (!record) return false
  if (record.gen) return true
  return !!record.prompt && !!record.provider && record.provider !== 'Uploaded' && record.from !== 'user'
}
// The picture's details plus what shaped its prompt: a short brief, how the app
// built it (from), or the AI call that wrote it (writer). Clipped so records stay small.
export function genWith(result, extra = {}) {
  if (!result?.gen) return undefined
  const cut = (t, n) => (typeof t === 'string' && t.length > n ? `${t.slice(0, n)}…` : t)
  const w = extra.writer
  return {
    ...result.gen,
    ...extra,
    ...(extra.from ? { from: cut(extra.from, 2000) } : {}),
    ...(w ? { writer: { system: cut(w.system, 3000), input: cut(w.input, 12000), output: cut(w.output, 3000) } } : {}),
  }
}
const SEEDED = new Set(['venice', 'local', 'pollinations', 'replicate', 'deepinfra', 'ideogram', 'together', 'fal', 'runware', 'getimg', 'novita'])
const clipField = (t, n) => (typeof t === 'string' && t.length > n ? `${t.slice(0, n)}…` : t)
function modelName(provider, attempt) {
  if (provider.id === 'pollinations') return ['flux', 'turbo', 'flux'][attempt % 3]
  if (provider.id === 'openai') return 'gpt-image-1'
  if (provider.id === 'gemini') return 'gemini-2.5-flash-image'
  return provider.id
}
async function describe({ prompt, provider, via, shapeName = 'square', seed, refs, note, model, source, pieces, forced, character, attempts }) {
  const list = refList(refs ?? [])
  const thumbs = []
  for (const r of list.slice(0, 6)) {
    try {
      thumbs.push(await shrinkImage(r, 160, 0.72))
    } catch {
      /* a reference that can't be read is still counted */
    }
  }
  const forcedRefs = []
  for (const r of refList(forced?.refs ?? []).slice(0, 4)) {
    try {
      forcedRefs.push(await shrinkImage(r, 160, 0.72))
    } catch {
      /* still counted */
    }
  }
  const sz = SHAPES[shapeName] ?? SHAPES.square
  return {
    prompt,
    provider,
    ...(model ? { model } : {}),
    via,
    shape: shapeName,
    size: `${sz.w}×${sz.h}`,
    ...(seed != null ? { seed } : {}),
    ...(list.length ? { refCount: list.length, refs: thumbs } : {}),
    ...(note ? { note } : {}),
    ...(source ? { source: { type: source.type || 'picture', text: clipField(source.text || '', 2000) } } : {}),
    ...(pieces?.length
      ? { pieces: pieces.slice(0, 12).map((p) => ({ id: p.id, label: p.label, from: p.from, text: clipField(p.text || '', 2000), on: p.on !== false })) }
      : {}),
    ...(forced
      ? {
          forced: {
            texts: (forced.texts ?? []).slice(0, 8).map((t) => clipField(t, 500)),
            ...(forcedRefs.length ? { refCount: forced.refCount ?? forcedRefs.length, refs: forcedRefs } : forced.refCount ? { refCount: forced.refCount } : {}),
          },
        }
      : {}),
    ...(character ? { character: { id: character.id, name: character.name, detail: clipField(character.detail || '', 800) } } : {}),
    ...(attempts?.length ? { attempts: attempts.slice(-24).map((a) => ({ ...a, error: clipField(a.error || '', 300) })) } : {}),
    at: Date.now(),
  }
}

function keyFor(settings, id) {
  return settings.imageKeys?.[id]?.trim() || settings.keys?.[id]?.trim() || ''
}

// Finds the image in the many JSON shapes providers use.
function findImage(json) {
  if (!json || typeof json !== 'object') return null
  const asImage = (v) => {
    if (!v) return null
    if (typeof v === 'string') {
      if (v.startsWith('http') || v.startsWith('data:')) return v
      if (v.length > 200 && /^[A-Za-z0-9+/=\s]+$/.test(v.slice(0, 200))) return `data:image/png;base64,${v}`
      return null
    }
    if (typeof v === 'object')
      return (
        asImage(v.b64_json) ||
        asImage(v.base64) ||
        asImage(v.url) ||
        asImage(v.imageURL) ||
        asImage(v.image_url) ||
        asImage(v.image) ||
        asImage(v.img)
      )
    return null
  }
  const candidates = [
    json.data?.[0],
    json.images?.[0],
    json.output?.[0],
    json.output,
    json.artifacts?.[0],
    json.image,
    json.url,
    json.generations?.[0],
    json.result?.sample,
    json.result,
  ]
  for (const c of candidates) {
    const hit = asImage(c)
    if (hit) return hit
  }
  return null
}

async function readResponse(res) {
  if (!res.ok) throw new Error(`${res.status} ${(await res.text().catch(() => '')).slice(0, 140)}`)
  const type = res.headers.get('content-type') ?? ''
  if (type.includes('json')) {
    const hit = findImage(await res.json())
    if (!hit) throw new Error('no image in response')
    return hit
  }
  const blob = await res.blob()
  if (!blob.type.startsWith('image/') && blob.size < 800) throw new Error('not an image')
  return blob
}

function postJson(url, key, body, extraHeaders = {}) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...extraHeaders },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT),
  })
}

async function pollinations(prompt, seed, attempt) {
  const models = ['flux', 'turbo', 'flux']
  const params = new URLSearchParams({
    seed: String(seed),
    width: String(shape.w),
    height: String(shape.h),
    nologo: 'true',
    private: 'true',
    model: models[attempt % models.length],
  })
  const res = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${params}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT),
  })
  return readResponse(res)
}

async function horde(prompt) {
  const start = await fetch('https://stablehorde.net/api/v2/generate/async', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: '0000000000', 'Client-Agent': 'character-messages:6:anon' },
    body: JSON.stringify({
      prompt,
      params: { width: 512, height: 512, steps: 20, n: 1, sampler_name: 'k_euler_a' },
      r2: false,
    }),
    signal: AbortSignal.timeout(20000),
  })
  if (!start.ok) throw new Error(`horde ${start.status}`)
  const { id } = await start.json()
  if (!id) throw new Error('horde gave no job')
  const deadline = Date.now() + 150000
  while (Date.now() < deadline) {
    await sleep(5000)
    const check = await fetch(`https://stablehorde.net/api/v2/generate/check/${id}`).catch(() => null)
    if (!check?.ok) continue
    const state = await check.json()
    if (state.faulted) throw new Error('horde job failed')
    if (!state.done) continue
    const status = await fetch(`https://stablehorde.net/api/v2/generate/status/${id}`)
    const img = (await status.json()).generations?.[0]?.img
    if (img) return img.startsWith('http') ? img : `data:image/webp;base64,${img}`
  }
  throw new Error('horde timed out')
}

async function replicate(prompt, seed, key) {
  const res = await postJson(
    'https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions',
    key,
    { input: { prompt, seed, output_format: 'png' } },
    { Prefer: 'wait=55' },
  )
  if (!res.ok) throw new Error(`replicate ${res.status}`)
  let json = await res.json()
  const deadline = Date.now() + 90000
  while (!findImage(json) && json.urls?.get && Date.now() < deadline && json.status !== 'failed') {
    await sleep(2500)
    json = await (await fetch(json.urls.get, { headers: { Authorization: `Bearer ${key}` } })).json()
  }
  const hit = findImage(json)
  if (!hit) throw new Error('replicate gave no image')
  return hit
}

async function leonardo(prompt, key) {
  const res = await postJson('https://cloud.leonardo.ai/api/rest/v1/generations', key, {
    prompt,
    width: 768,
    height: 768,
    num_images: 1,
    alchemy: false,
  })
  if (!res.ok) throw new Error(`leonardo ${res.status}`)
  const id = (await res.json()).sdGenerationJob?.generationId
  if (!id) throw new Error('leonardo gave no job')
  const deadline = Date.now() + 90000
  while (Date.now() < deadline) {
    await sleep(3000)
    const poll = await fetch(`https://cloud.leonardo.ai/api/rest/v1/generations/${id}`, {
      headers: { Authorization: `Bearer ${key}` },
    })
    const url = (await poll.json()).generations_by_pk?.generated_images?.[0]?.url
    if (url) return url
  }
  throw new Error('leonardo timed out')
}

async function gemini(prompt, key) {
  for (const model of ['gemini-2.5-flash-image', 'gemini-2.0-flash-preview-image-generation']) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['IMAGE', 'TEXT'], ...(shape.aspect !== '1:1' ? { imageConfig: { aspectRatio: shape.aspect } } : {}) },
        safetySettings: GEMINI_SAFETY,
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (res.status === 404) continue
    if (!res.ok) throw new Error(`gemini ${res.status}`)
    const part = (await res.json()).candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data || p.inline_data?.data)
    const data = part?.inlineData ?? part?.inline_data
    if (data?.data) return `data:${data.mimeType ?? data.mime_type ?? 'image/png'};base64,${data.data}`
    throw new Error('gemini gave no image')
  }
  throw new Error('gemini image model not found')
}

async function openai(prompt, key) {
  let res = await postJson('https://api.openai.com/v1/images/generations', key, {
    model: 'gpt-image-1',
    prompt,
    size: shape.openai,
    quality: 'medium',
  })
  if (res.status === 400 || res.status === 404 || res.status === 403)
    res = await postJson('https://api.openai.com/v1/images/generations', key, {
      model: 'dall-e-3',
      prompt,
      size: '1024x1024',
      response_format: 'b64_json',
    })
  return readResponse(res)
}

// ---------- adult-content services ----------
// Only used when you switch them on in Settings → Images and confirm you are
// 18 or older. Every prompt goes through the adults-only guard first.
const ADULT_PROVIDERS = new Set(['venice', 'local'])

// Venice AI. Pay per picture; lustify-v8 is about one US cent. safe_mode:false
// is what turns off the adult-content blur for this request.
async function venice(prompt, seed, key) {
  const res = await postJson('https://api.venice.ai/api/v1/image/generate', key, {
    model: cfg.veniceModel?.trim() || 'lustify-v8',
    prompt: guardedPrompt(prompt, 1500),
    negative_prompt: negativePrompt(ADULT_NEGATIVE),
    width: shape.w,
    height: shape.h,
    steps: 30,
    seed,
    format: 'png',
    return_binary: true,
    hide_watermark: true,
    safe_mode: false,
    variants: 1,
  })
  return readResponse(res)
}

// Stable Diffusion running on your own computer (AUTOMATIC1111 or Forge
// started with --api). Free, private, and nothing leaves your machine.
async function localSD(prompt, seed) {
  const base = (cfg.localImageUrl?.trim() || '').replace(/\/+$/, '')
  if (!base) throw new Error('no address for your own Stable Diffusion (Settings → Images)')
  const res = await fetch(`${base}/sdapi/v1/txt2img`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: guardedPrompt(prompt, 1500),
      negative_prompt: negativePrompt(ADULT_NEGATIVE),
      width: shape.w,
      height: shape.h,
      steps: 25,
      cfg_scale: 6,
      seed,
    }),
    signal: AbortSignal.timeout(300000),
  })
  return readResponse(res)
}

async function run(id, prompt, seed, key, attempt) {
  switch (id) {
    case 'pollinations':
      return pollinations(prompt, seed, attempt)
    case 'horde':
      return horde(prompt)
    case 'local':
      return localSD(prompt, seed)
    case 'craiyon': {
      const res = await fetch('https://api.craiyon.com/v3', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, token: null, model: 'photo', negative_prompt: extraNegative }),
        signal: AbortSignal.timeout(TIMEOUT),
      })
      if (!res.ok) throw new Error(`craiyon ${res.status}`)
      const img = (await res.json()).images?.[0]
      if (!img) throw new Error('craiyon gave no image')
      return img.startsWith('data:') || img.startsWith('http') ? img : `https://img.craiyon.com/${img}`
    }
  }
  if (!key) throw new Error('no key')
  switch (id) {
    case 'gemini':
      return gemini(prompt, key)
    case 'venice':
      return venice(prompt, seed, key)
    case 'openai':
      return openai(prompt, key)
    case 'stability': {
      const form = new FormData()
      form.set('prompt', prompt)
      form.set('output_format', 'png')
      return readResponse(
        await fetch('https://api.stability.ai/v2beta/stable-image/generate/core', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, Accept: 'image/*' },
          body: form,
          signal: AbortSignal.timeout(TIMEOUT),
        }),
      )
    }
    case 'together':
      return readResponse(
        await postJson('https://api.together.xyz/v1/images/generations', key, {
          model: 'black-forest-labs/FLUX.1-schnell',
          prompt,
          width: shape.w,
          height: shape.h,
          steps: 4,
          response_format: 'b64_json',
          seed,
        }),
      )
    case 'fal':
      return readResponse(
        await fetch('https://fal.run/fal-ai/flux/schnell', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Key ${key}` },
          body: JSON.stringify({ prompt, seed, image_size: shape.fal, enable_safety_checker: false }),
          signal: AbortSignal.timeout(TIMEOUT),
        }),
      )
    case 'replicate':
      return replicate(prompt, seed, key)
    case 'huggingface':
      return readResponse(
        await fetch('https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'image/png' },
          body: JSON.stringify({ inputs: prompt }),
          signal: AbortSignal.timeout(TIMEOUT),
        }),
      )
    case 'deepinfra':
      return readResponse(
        await postJson('https://api.deepinfra.com/v1/inference/black-forest-labs/FLUX-1-schnell', key, { prompt, seed }),
      )
    case 'fireworks':
      return readResponse(
        await postJson(
          'https://api.fireworks.ai/inference/v1/workflows/accounts/fireworks/models/flux-1-schnell-fp8/text_to_image',
          key,
          { prompt, seed, aspect_ratio: '1:1' },
          { Accept: 'image/jpeg' },
        ),
      )
    case 'segmind':
      return readResponse(
        await fetch('https://api.segmind.com/v1/fast-flux-schnell', {
          method: 'POST',
          headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, seed }),
          signal: AbortSignal.timeout(TIMEOUT),
        }),
      )
    case 'leonardo':
      return leonardo(prompt, key)
    case 'ideogram':
      return readResponse(
        await fetch('https://api.ideogram.ai/generate', {
          method: 'POST',
          headers: { 'Api-Key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ image_request: { prompt, seed, model: 'V_2_TURBO' } }),
          signal: AbortSignal.timeout(TIMEOUT),
        }),
      )
    case 'recraft':
      return readResponse(
        await postJson('https://external.api.recraft.ai/v1/images/generations', key, {
          prompt,
          style: 'realistic_image',
          size: '1024x1024',
        }),
      )
    case 'runware':
      return readResponse(
        await postJson('https://api.runware.ai/v1', key, [
          {
            taskType: 'imageInference',
            taskUUID: crypto.randomUUID(),
            positivePrompt: prompt,
            model: 'runware:100@1',
            width: 768,
            height: 768,
            seed,
            outputType: 'URL',
          },
        ]),
      )
    case 'getimg':
      return readResponse(
        await postJson('https://api.getimg.ai/v1/flux-schnell/text-to-image', key, {
          prompt,
          width: 768,
          height: 768,
          seed,
          response_format: 'b64',
        }),
      )
    case 'novita':
      return readResponse(
        await postJson('https://api.novita.ai/v3/flux-1-schnell', key, {
          prompt,
          width: 768,
          height: 768,
          seed,
          steps: 4,
          image_num: 1,
        }),
      )
    case 'xai':
      return readResponse(
        await postJson('https://api.x.ai/v1/images/generations', key, {
          model: 'grok-imagine-image',
          prompt,
          n: 1,
          response_format: 'b64_json',
        }),
      )
  }
  throw new Error('unknown provider')
}

async function toBlob(out) {
  if (out instanceof Blob) return out
  try {
    const res = await fetch(out, { signal: AbortSignal.timeout(30000) })
    if (!res.ok) return null
    const blob = await res.blob()
    return blob.size > 200 ? blob : null
  } catch {
    return null // CORS-blocked link: keep the URL instead
  }
}

// The providers to try, best first. With smart order on, providers you have
// a key for go first because paid APIs answer far more reliably.
export function imageOrder(settings) {
  const enabled = (settings.imageProviders ?? [])
    .filter((p) => p.enabled)
    .map((p) => IMAGE_PROVIDERS.find((x) => x.id === p.id))
    .filter(Boolean)
  const usable = enabled.filter((p) => {
    // Adult-content services need your 18+ confirmation, and their key or address.
    if (ADULT_PROVIDERS.has(p.id)) {
      if (settings.adultImagesOk !== true) return false
      return p.id === 'local' ? !!settings.localImageUrl?.trim() : !!keyFor(settings, p.id)
    }
    return !p.needsKey || keyFor(settings, p.id)
  })
  const list = usable.length ? usable : IMAGE_PROVIDERS.filter((p) => p.id === 'pollinations')
  if (settings.smartImageOrder === false) return list
  return [...list.filter((p) => p.needsKey || p.id === 'local'), ...list.filter((p) => !p.needsKey && p.id !== 'local')]
}

// True when an adult-content service is switched on, confirmed and set up.
export function adultImagesReady(settings) {
  return imageOrder({ ...settings, smartImageOrder: true }).some((p) => ADULT_PROVIDERS.has(p.id))
}

export async function makeImage(settings, rawPrompt, index = 0, opts = {}) {
  proxyBase = settings.proxyBase?.trim() ?? ''
  cfg = settings
  extraNegative = String(opts.extraNegative || '')
  const shapeName = SHAPES[opts.shape] ? opts.shape : 'square'
  shape = SHAPES[shapeName]
  const prompt = prepareImagePrompt(opts.raw ? rawPrompt : imagePrompt(rawPrompt))
  // opts.only: use just these services (the "Generate image" button uses only the adult-content ones).
  // opts.providerId: the recipe editor's chosen service, and nothing else.
  let order = imageOrder(settings).filter((p) => !opts.only || opts.only.includes(p.id))
  if (opts.providerId) order = order.filter((p) => p.id === opts.providerId)
  // Adult-content services stay adults-only. A minor, or a prompt that names
  // one, uses the ordinary picture services instead.
  if (!opts.only && skipAdultImageServices(prompt, opts.characters || (opts.character ? [opts.character] : []))) {
    order = order.filter((p) => p.id !== 'venice' && p.id !== 'local')
    if (!order.length) order = IMAGE_PROVIDERS.filter((p) => p.id === 'pollinations')
  }
  const errors = []
  const attempts = []
  if (opts.only && !order.length) throw new Error('No adult-content picture service is set up yet. Settings → Images.')
  if (opts.providerId && (opts.providerId === 'venice' || opts.providerId === 'local') && skipAdultImageServices(prompt, opts.characters || (opts.character ? [opts.character] : []))) {
    throw new Error('Adult picture services are not used for this prompt.')
  }
  if (opts.providerId && !order.length) throw new Error('That picture service is switched off or needs a key. Settings → Images.')
  const detail = () => ({
    source: opts.source,
    pieces: opts.pieces,
    forced: opts.forced,
    character: opts.character,
    attempts,
  })
  for (let k = 0; k < order.length; k += 1) {
    const p = order[(index + k) % order.length]
    const tries = p.needsKey ? 1 : 3
    for (let attempt = 0; attempt < tries; attempt += 1) {
      const model = modelName(p, attempt)
      const seed = opts.seed ?? randomSeed()
      try {
        const out = await run(p.id, prompt, seed, keyFor(settings, p.id), attempt)
        const blob = await toBlob(out)
        attempts.push({ provider: p.label, model, status: 'ok', at: Date.now() })
        const gen = await describe({ prompt, provider: p.label, model, via: opts.via || 'text', shapeName, seed: SEEDED.has(p.id) ? seed : undefined, refs: opts.refs, ...detail() })
        return blob ? { blob, provider: p.label, demo: false, gen } : { url: out, provider: p.label, demo: false, gen }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        errors.push(`${p.label}: ${message}`)
        attempts.push({ provider: p.label, model, status: 'fail', error: message, at: Date.now() })
        // A refused prompt is not retried, and with opts.only nothing else may try it.
        if (err instanceof AdultGuardError) {
          if (opts.only) throw err
          break
        }
        if (attempt < tries - 1) await sleep(1500 * (attempt + 1))
      }
    }
  }
  if (opts.only || opts.providerId) throw new Error(`No image service answered. ${errors.slice(-2).join(' · ')}`)
  return {
    url: demoImage(prompt, ['#3d2a6b', '#d7b0ff']),
    demo: true,
    provider: 'placeholder',
    errors,
    gen: await describe({ prompt, provider: 'Placeholder (no service answered)', via: opts.via || 'text', shapeName, ...detail() }),
  }
}

// ---------- photos with a reference picture ----------
// Providers that can take the character's profile picture and keep the same
// face. Tried first for selfies; plain text-to-image is the fallback.
function dataUrlParts(dataUrl) {
  const m = /^data:(.*?);base64,(.*)$/.exec(dataUrl)
  return m ? { mime: m[1], data: m[2] } : null
}
// Every reference function takes one picture or a list (a character's locked look).
const refList = (ref) => (Array.isArray(ref) ? ref : [ref]).filter(Boolean)
async function geminiWithReference(prompt, ref, key) {
  const parts = refList(ref).map(dataUrlParts).filter(Boolean)
  if (!parts.length) throw new Error('bad reference')
  for (const withAspect of [true, false]) {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [...parts.map((p) => ({ inline_data: { mime_type: p.mime, data: p.data } })), { text: prompt }] }],
        generationConfig: { responseModalities: ['IMAGE', 'TEXT'], ...(withAspect ? { imageConfig: { aspectRatio: shape.aspect } } : {}) },
        safetySettings: GEMINI_SAFETY,
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (res.status === 400 && withAspect) continue
    if (!res.ok) throw new Error(`gemini ${res.status}`)
    const part = (await res.json()).candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data || p.inline_data?.data)
    const d = part?.inlineData ?? part?.inline_data
    if (d?.data) return `data:${d.mimeType ?? d.mime_type ?? 'image/png'};base64,${d.data}`
    throw new Error('gemini gave no image')
  }
  throw new Error('gemini failed')
}
async function openaiWithReference(prompt, ref, key) {
  const form = new FormData()
  form.set('model', 'gpt-image-1')
  form.set('prompt', prompt)
  form.set('size', shape.openai)
  let n = 0
  for (const r of refList(ref)) {
    const blob = await (await fetch(r)).blob()
    form.append('image[]', new File([blob], `reference-${++n}.png`, { type: blob.type || 'image/png' }))
  }
  const res = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(120000),
  })
  return readResponse(res)
}
async function falWithReference(prompt, ref, key) {
  const refs = refList(ref)
  const multi = refs.length > 1
  return readResponse(
    await fetch(multi ? 'https://fal.run/fal-ai/flux-pro/kontext/max/multi' : 'https://fal.run/fal-ai/flux-pro/kontext', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Key ${key}` },
      body: JSON.stringify({ prompt, ...(multi ? { image_urls: refs } : { image_url: refs[0] }), aspect_ratio: shape.aspect, safety_tolerance: '6' }),
      signal: AbortSignal.timeout(120000),
    }),
  )
}
async function replicateWithReference(prompt, ref, key) {
  const res = await postJson(
    'https://api.replicate.com/v1/models/black-forest-labs/flux-kontext-pro/predictions',
    key,
    { input: { prompt, input_image: refList(ref)[0], aspect_ratio: shape.aspect, output_format: 'png', safety_tolerance: 6 } },
    { Prefer: 'wait=55' },
  )
  if (!res.ok) throw new Error(`replicate ${res.status}`)
  let json = await res.json()
  const deadline = Date.now() + 120000
  while (!findImage(json) && json.urls?.get && Date.now() < deadline && json.status !== 'failed') {
    await sleep(2500)
    json = await (await fetch(json.urls.get, { headers: { Authorization: `Bearer ${key}` } })).json()
  }
  const hit = findImage(json)
  if (!hit) throw new Error('replicate gave no image')
  return hit
}
const REFERENCE = { gemini: geminiWithReference, openai: openaiWithReference, fal: falWithReference, replicate: replicateWithReference }
const REFERENCE_NAMES = { gemini: 'Gemini 2.5 Flash Image', openai: 'OpenAI gpt-image-1', fal: 'fal FLUX Kontext', replicate: 'Replicate FLUX Kontext' }

// A photo a character texts: portrait-shaped, photorealistic, and when a
// reference is given, the same person as in it.
export async function makePhoto(settings, prompt, { reference, referencePrompt, shape: s = 'portrait', fallbackPrompt, raw = true, providerId, source, pieces, forced, character, characters, extraNegative: neg } = {}) {
  proxyBase = settings.proxyBase?.trim() ?? ''
  extraNegative = String(neg || '')
  shape = SHAPES[s] ?? SHAPES.portrait
  prompt = prepareImagePrompt(prompt)
  if (referencePrompt) referencePrompt = prepareImagePrompt(referencePrompt)
  if (fallbackPrompt) fallbackPrompt = prepareImagePrompt(fallbackPrompt)
  const errors = []
  const attempts = []
  const detail = { source, pieces, forced, character, characters }
  const ids = Object.keys(REFERENCE).filter((id) => !providerId || providerId === id)
  if (refList(reference ?? []).length) {
    for (const id of ids) {
      const key = keyFor(settings, id)
      const enabled = settings.imageProviders?.find((p) => p.id === id)?.enabled !== false
      if (!key || !enabled) {
        if (providerId === id) attempts.push({ provider: REFERENCE_NAMES[id] || id, model: id, status: 'fail', error: 'Switched off or missing a key', at: Date.now() })
        continue
      }
      try {
        const sent = referencePrompt ?? prompt
        const out = await REFERENCE[id](sent, reference, key)
        const blob = await toBlob(out)
        attempts.push({ provider: REFERENCE_NAMES[id], model: id, status: 'ok', at: Date.now() })
        const gen = await describe({ prompt: sent, provider: REFERENCE_NAMES[id], model: id, via: 'reference', shapeName: SHAPES[s] ? s : 'portrait', refs: reference, attempts, ...detail })
        return blob ? { blob, provider: `${id} (from profile picture)`, demo: false, gen } : { url: out, provider: id, demo: false, gen }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        errors.push(`${id}: ${message}`)
        attempts.push({ provider: REFERENCE_NAMES[id] || id, model: id, status: 'fail', error: message, at: Date.now() })
      }
    }
  }
  const r = await makeImage(settings, fallbackPrompt ?? prompt, 0, { raw, shape: s, providerId, refs: reference, extraNegative: neg, ...detail })
  const skipped = refList(reference ?? []).length
  const note = skipped
    ? errors.length
      ? `The reference pictures couldn't be used (${errors.join(' · ').slice(0, 300)}), so it was made from the text alone.`
      : 'No service that takes reference pictures is set up, so it was made from the text alone.'
    : ''
  const merged = [...attempts, ...(r.gen?.attempts ?? [])]
  return { ...r, errors: [...errors, ...(r.errors ?? [])], gen: r.gen ? { ...r.gen, ...(note ? { note } : {}), ...(merged.length ? { attempts: merged } : {}) } : r.gen }
}

// Can any enabled provider take reference pictures?
export function canUseReference(settings) {
  return Object.keys(REFERENCE).some((id) => keyFor(settings, id) && settings.imageProviders?.find((p) => p.id === id)?.enabled !== false)
}

// Edits a picture with a reference-capable provider only (no text-to-image
// fallback): for blink frames and other edits that must keep the original.
// info.gen is filled in with what was sent.
export async function editWithReference(settings, prompt, reference, s = 'square', info = {}) {
  proxyBase = settings.proxyBase?.trim() ?? ''
  prompt = prepareImagePrompt(prompt)
  shape = SHAPES[s] ?? SHAPES.square
  const errors = []
  const attempts = []
  for (const id of Object.keys(REFERENCE)) {
    const key = keyFor(settings, id)
    if (!key || settings.imageProviders?.find((p) => p.id === id)?.enabled === false) continue
    try {
      const out = await REFERENCE[id](prompt, reference, key)
      const blob = await toBlob(out)
      attempts.push({ provider: REFERENCE_NAMES[id], model: id, status: 'ok', at: Date.now() })
      info.gen = await describe({ prompt, provider: REFERENCE_NAMES[id], model: id, via: 'edit', shapeName: SHAPES[s] ? s : 'square', refs: reference, attempts, source: info.source, pieces: info.pieces, character: info.character })
      return blob ?? out
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      errors.push(`${id}: ${message}`)
      attempts.push({ provider: REFERENCE_NAMES[id], model: id, status: 'fail', error: message, at: Date.now() })
    }
  }
  throw new Error(errors.length ? errors.join(' · ') : 'No image service that can edit pictures')
}

// Shrinks a picture to a small JPEG data URL.
export async function shrinkImage(src, max = 384, quality = 0.82) {
  const url = src instanceof Blob ? URL.createObjectURL(src) : src
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image()
      i.crossOrigin = 'anonymous'
      i.onload = () => resolve(i)
      i.onerror = reject
      i.src = url
    })
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * k)
    c.height = Math.round(img.naturalHeight * k)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', quality)
  } finally {
    if (src instanceof Blob) URL.revokeObjectURL(url)
  }
}
