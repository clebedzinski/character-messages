// Private mode: a small AI model that runs on this phone or computer (WebGPU),
// so chats never leave the device. It uses WebLLM. The model downloads once
// (from Hugging Face), the browser keeps it, and after that it works offline.
import { diag } from './diagnostics.js'

export const LOCAL_MODELS = [
  { id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', name: 'Llama 3.2 · 3B', gb: 2.3, note: 'Best all-rounder for chats', best: true },
  { id: 'Hermes-3-Llama-3.2-3B-q4f16_1-MLC', name: 'Hermes 3 · 3B', gb: 2.3, note: 'Tuned for roleplay and characters' },
  { id: 'Qwen2.5-3B-Instruct-q4f16_1-MLC', name: 'Qwen 2.5 · 3B', gb: 2.5, note: 'Good with other languages' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', name: 'Qwen 2.5 · 1.5B', gb: 1.6, note: 'Smaller and quicker' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', name: 'Llama 3.2 · 1B', gb: 0.9, note: 'Tiny and fast, simpler replies' },
  { id: 'Phi-3.5-mini-instruct-q4f16_1-MLC', name: 'Phi 3.5 mini', gb: 3.7, note: 'Largest, for laptops with a good GPU' },
]
export const localName = (id) => LOCAL_MODELS.find((m) => m.id === id)?.name ?? id
export const LOCAL_PREFIX = 'local:'

let lib = null
function webllm() {
  // Tests swap in a fake engine; nothing is downloaded then.
  if (globalThis.__webllmMock) return Promise.resolve(globalThis.__webllmMock)
  lib ??= import('@mlc-ai/web-llm')
  return lib
}

export function hasWebGPU() {
  return !!globalThis.__webllmMock || (typeof navigator !== 'undefined' && !!navigator.gpu)
}

// Can this device run it? { ok, why, gpu }
export async function checkDevice() {
  if (globalThis.__webllmMock) return { ok: true, gpu: 'Test GPU' }
  if (!window.isSecureContext) return { ok: false, why: 'The app has to be opened over https.' }
  if (!navigator.gpu) return { ok: false, why: "This browser doesn't support WebGPU. Try Chrome or Edge (Android, Windows, Mac), or Safari 26 on iPhone." }
  try {
    const a = await navigator.gpu.requestAdapter()
    if (!a) return { ok: false, why: 'WebGPU is there but found no usable graphics chip.' }
    const info = a.info ?? {}
    const gpu = [info.vendor, info.architecture || info.description].filter(Boolean).join(' ') || 'GPU'
    const f16 = a.features?.has?.('shader-f16')
    return { ok: true, gpu, f16, maxBuffer: a.limits?.maxBufferSize }
  } catch (err) {
    return { ok: false, why: err instanceof Error ? err.message : String(err) }
  }
}

// ---------- state everyone can watch ----------
export const localState = { status: 'idle', modelId: null, progress: 0, text: '', error: '' }
const listeners = new Set()
function set(patch) {
  Object.assign(localState, patch)
  listeners.forEach((f) => {
    try {
      f({ ...localState })
    } catch {
      /* ignore */
    }
  })
}
export function subscribeLocal(f) {
  listeners.add(f)
  return () => listeners.delete(f)
}

// ---------- loading ----------
let engine = null
let loading = null
let ctx = 4096
// Bigger window when the device copes; a story's prompt is long.
const WANT_CTX = 8192

// download: false refuses to start a big download (replies never do that
// behind your back; only Settings does).
export async function loadLocal(modelId, { download = true } = {}) {
  if (engine && localState.modelId === modelId && localState.status === 'ready') return engine
  if (loading && localState.modelId === modelId) return loading
  if (!download && !(await isDownloaded(modelId))) throw new Error(`${localName(modelId)} isn't downloaded on this device yet (Settings → Private mode).`)
  await unloadLocal()
  set({ status: 'loading', modelId, progress: 0, text: 'Starting…', error: '' })
  const started = Date.now()
  loading = (async () => {
    const w = await webllm()
    const report = (p) => set({ progress: Math.max(0, Math.min(1, p.progress ?? 0)), text: tidy(p.text ?? '') })
    let e
    try {
      e = await w.CreateMLCEngine(modelId, { initProgressCallback: report }, { context_window_size: WANT_CTX })
      ctx = WANT_CTX
    } catch (err) {
      // Not enough graphics memory for the big window: try the model's own.
      if (!/memory|OOM|allocate|buffer|device lost/i.test(String(err?.message ?? err))) throw err
      set({ text: 'Not enough graphics memory, trying a smaller window…' })
      e = await w.CreateMLCEngine(modelId, { initProgressCallback: report })
      ctx = 4096
    }
    engine = e
    set({ status: 'ready', progress: 1, text: 'Ready', error: '' })
    diag('ok', `On-device model ready: ${localName(modelId)}`, { kind: 'local', ms: Date.now() - started, ctx })
    return e
  })()
  try {
    return await loading
  } catch (err) {
    const msg = friendly(err)
    set({ status: 'error', error: msg, text: '' })
    diag('error', `On-device model failed to load: ${localName(modelId)}`, { kind: 'local', error: msg })
    throw err
  } finally {
    loading = null
  }
}

function tidy(t) {
  // "Fetching param cache[12/41]: 512MB fetched. 30% completed, 20 secs elapsed…"
  const m = t.match(/(\d+)MB fetched/)
  if (/Loading model from cache/i.test(t)) return 'Loading from this device…'
  if (m) return `Downloading… ${m[1]} MB`
  if (/shader|compil/i.test(t)) return 'Getting the GPU ready…'
  return t.split('.')[0].slice(0, 80)
}

function friendly(err) {
  const s = String(err?.message ?? err)
  if (/quota|storage|QuotaExceeded/i.test(s)) return 'Not enough free storage on this device for the model.'
  if (/network|fetch|Failed to fetch/i.test(s)) return 'The download was interrupted. Check the connection and try again; it picks up where it stopped.'
  if (/memory|OOM|allocate|device lost/i.test(s)) return 'This device ran out of graphics memory. Try a smaller model.'
  if (/f16|shader-f16/i.test(s)) return "This GPU can't run this model. Try another one."
  return s.slice(0, 200)
}

export async function unloadLocal() {
  const e = engine
  engine = null
  ctx = 4096
  if (e) {
    try {
      await e.unload()
    } catch {
      /* ignore */
    }
  }
  if (localState.status === 'ready') set({ status: 'idle', progress: 0, text: '' })
}

export async function isDownloaded(modelId) {
  try {
    const w = await webllm()
    return !!(await w.hasModelInCache(modelId))
  } catch {
    return false
  }
}

export async function deleteLocal(modelId) {
  if (localState.modelId === modelId) {
    await unloadLocal()
    set({ status: 'idle', modelId: null, progress: 0, text: '', error: '' })
  }
  const w = await webllm()
  await w.deleteModelAllInfoInCache(modelId)
  diag('info', `On-device model removed: ${localName(modelId)}`, { kind: 'local' })
}

// ---------- chatting ----------
// One reply at a time on the GPU. Replies to the user jump ahead of background
// extras (titles, suggestions…) that are still waiting.
const queue = []
let running = false
function enqueue(job, priority) {
  return new Promise((resolve, reject) => {
    const item = { job, resolve, reject, low: priority === 'low' }
    const at = item.low ? queue.length : queue.findIndex((q) => q.low)
    queue.splice(at < 0 ? queue.length : at, 0, item)
    pump()
  })
}
async function pump() {
  if (running) return
  const item = queue.shift()
  if (!item) return
  running = true
  try {
    item.resolve(await item.job())
  } catch (err) {
    item.reject(err)
  } finally {
    running = false
    pump()
  }
}
export function localBusy() {
  return running || queue.length > 0
}

const est = (s) => Math.ceil((s?.length ?? 0) / 3.4)

// Fits the system prompt and the latest messages into the model's window.
export function fitPrompt(system, messages, window, maxTokens) {
  const budget = window - maxTokens - 96
  const msgs = []
  let used = 0
  const minSystem = Math.min(est(system), Math.floor(budget * 0.45))
  // Newest first, until the window is full (always keep the last few).
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const cost = est(messages[i].content) + 6
    if (msgs.length >= 4 && used + cost > budget - minSystem) break
    msgs.unshift(messages[i])
    used += cost
  }
  let sys = system
  const room = Math.max(200, budget - used)
  if (est(sys) > room) {
    // Keep the start (who they are) and the end (what to do now).
    const chars = Math.floor(room * 3.4)
    const head = Math.floor(chars * 0.6)
    sys = `${sys.slice(0, head)}\n…\n${sys.slice(sys.length - (chars - head))}`
  }
  return { system: sys, messages: msgs }
}

function toChat(messages) {
  const out = []
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'assistant' : 'user'
    const content = m.image && !m.content ? '(sent a photo)' : m.content ?? ''
    const last = out[out.length - 1]
    if (last && last.role === role) last.content += `\n${content}`
    else out.push({ role, content })
  }
  // The chat has to start with the user.
  if (out[0]?.role === 'assistant') out.unshift({ role: 'user', content: '(the conversation so far)' })
  return out
}

// opts: { modelId, system, messages, maxTokens, temperature, priority, seed }
export function localChat(opts) {
  return enqueue(async () => {
    const e = await loadLocal(opts.modelId, { download: false })
    const maxTokens = Math.min(opts.maxTokens ?? 400, 1024)
    const fit = fitPrompt(opts.system ?? '', opts.messages ?? [], ctx, maxTokens)
    const started = Date.now()
    try {
      const r = await e.chat.completions.create({
        messages: [{ role: 'system', content: fit.system }, ...toChat(fit.messages)],
        max_tokens: maxTokens,
        temperature: Math.min(1.2, opts.temperature ?? 0.9),
        ...(opts.seed != null ? { seed: opts.seed } : {}),
      })
      const text = r?.choices?.[0]?.message?.content ?? ''
      diag('ok', `On-device reply · ${localName(opts.modelId)}`, {
        kind: 'local',
        ms: Date.now() - started,
        tokens: r?.usage?.completion_tokens,
        trimmed: fit.messages.length < (opts.messages?.length ?? 0) || fit.system !== opts.system ? 'yes' : 'no',
      })
      return text
    } catch (err) {
      const msg = friendly(err)
      diag('error', `On-device reply failed · ${localName(opts.modelId)}`, { kind: 'local', error: msg })
      // The GPU went away (tab in the background a long time, driver reset): load again next time.
      if (/device lost|disposed|not loaded/i.test(String(err?.message ?? err))) {
        engine = null
        set({ status: 'idle' })
      }
      throw err
    }
  }, opts.priority)
}
