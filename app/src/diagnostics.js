// Diagnostics: a running log of every request to an AI service (keys are
// never stored), app crashes and failed replies, plus plain-words hints for
// the usual suspects. The Diagnostics screen shows it and runs checks.
const STORE = 'messages-diag-v1'
const MAX = 400
const AI_HOSTS =
  /generativelanguage\.googleapis\.com|api\.openai\.com|api\.anthropic\.com|openrouter\.ai|api\.groq\.com|api\.together\.xyz|api\.deepseek\.com|api\.x\.ai|api\.mistral\.ai|api\.elevenlabs\.io|fal\.run|api\.replicate\.com|pollinations\.ai|workers\.dev/

let entries = []
try {
  entries = JSON.parse(localStorage.getItem(STORE) || '[]')
  if (!Array.isArray(entries)) entries = []
} catch {
  entries = []
}
const listeners = new Set()
// Requests sent and still waiting for an answer, and the app's request queue.
const inflight = new Map()
let queueProbe = () => null
export function setQueueProbe(fn) {
  queueProbe = fn
}
export function queueState() {
  try {
    return queueProbe()
  } catch {
    return null
  }
}
export function inflightNow() {
  const now = Date.now()
  return [...inflight.values()].map((x) => ({ label: x.label, seconds: Math.round((now - x.at) / 1000) })).sort((a, b) => b.seconds - a.seconds)
}
let seq = 0
let saveTimer = 0

function settingsNow() {
  try {
    return JSON.parse(localStorage.getItem('messages-settings-v1') || '{}')
  } catch {
    return {}
  }
}
export function verbose() {
  return !!settingsNow().diagVerbose
}

// ---------- hiding keys ----------
function secrets() {
  const s = settingsNow()
  return Object.values(s.keys ?? {})
    .map((k) => String(k ?? '').trim())
    .filter((k) => k.length >= 8)
}
export function redact(text) {
  let out = String(text ?? '')
  for (const k of secrets()) out = out.split(k).join('[key]')
  return out
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[key]')
    .replace(/\b(sk|pk|xai|gsk|sk-ant|sk-or|r8)[-_][A-Za-z0-9_-]{12,}/g, '[key]')
    .replace(/([?&](?:key|api_key|apikey|token)=)[^&\s"']+/gi, '$1[key]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/g, '$1[key]')
    .replace(/(openai-insecure-api-key\.)[^\s,'"]+/g, '$1[key]')
}
function clean(v, depth = 0) {
  if (v == null || depth > 4) return v
  if (typeof v === 'string') return redact(v).slice(0, 6000)
  if (Array.isArray(v)) return v.slice(0, 40).map((x) => clean(x, depth + 1))
  if (typeof v === 'object') {
    const o = {}
    for (const [k, x] of Object.entries(v)) if (!/^(key|apiKey|authorization|x-goog-api-key|x-api-key|xi-api-key)$/i.test(k)) o[k] = clean(x, depth + 1)
    return o
  }
  return v
}

// ---------- the log ----------
function save() {
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(entries.slice(-MAX)))
    } catch {
      entries = entries.slice(-80)
      try {
        localStorage.setItem(STORE, JSON.stringify(entries))
      } catch {
        /* storage is full: keep the log in memory only */
      }
    }
  }, 500)
}
// Listeners hear about new entries a moment later, never in the middle of a render.
let notifyTimer = 0
function notify() {
  if (notifyTimer) return
  notifyTimer = window.setTimeout(() => {
    notifyTimer = 0
    listeners.forEach((f) => {
      try {
        f()
      } catch {
        /* ignore */
      }
    })
  }, 50)
}
// level: 'ok' | 'info' | 'warn' | 'error'
export function diag(level, title, detail = {}) {
  const e = { id: `${Date.now().toString(36)}${(++seq).toString(36)}`, t: Date.now(), level, title: redact(title).slice(0, 300), ...clean(detail) }
  // A new array each time, so screens showing the log notice the change.
  entries = [...entries.slice(-(MAX - 1)), e]
  save()
  notify()
  return e
}
export function diagEntries() {
  return entries
}
export function subscribeDiag(f) {
  listeners.add(f)
  return () => listeners.delete(f)
}
export function clearDiag() {
  entries = []
  save()
  notify()
}

// ---------- plain-words hints ----------
export function hintFor({ status, body = '', error = '', finish = '', thoughts = 0, text = 1, url = '' }) {
  const b = `${body} ${error}`.toLowerCase()
  if (/not a sic request/.test(b)) return 'This address is your SIC relay. It only answers the SIC app, so it cannot be used as this app\'s proxy prefix. Clear Settings → Advanced → Optional proxy prefix.'
  if (/failed to fetch|load failed|networkerror|network request failed/.test(b))
    return url && !AI_HOSTS.test(url)
      ? "The browser couldn't reach the proxy. Check the proxy prefix in Settings → Advanced, or clear it."
      : "The browser couldn't reach the service at all: offline, an ad-blocker / private DNS / VPN filter, or a proxy that doesn't allow this site."
  if (/api_key_invalid|api key not valid|invalid api key|incorrect api key|invalid x-api-key|authentication/.test(b)) return 'The service says the API key is not valid. Paste it again in Settings → API keys.'
  if (/api_key_service_blocked|has not been used in project|is disabled|permission_denied|referer|referrer/.test(b))
    return "The key works but is restricted: in Google AI Studio / Cloud Console, check the key's API restrictions and website (referrer) restrictions allow this site."
  if (/user location is not supported|location is not supported/.test(b)) return "Google doesn't offer this model where the request comes from (region). A VPN or proxy in another region changes that."
  if (status === 429 || /resource_exhausted|quota|rate limit|too many/.test(b)) return 'Rate or quota limit. Free Gemini keys allow only a few requests a minute and a limited number a day per model. Wait a minute, turn off background extras (auto memory, daily moments, reply suggestions, stories, feed), or use a paid key.'
  if (status === 404 || /not found|is not supported for generatecontent|unknown model|does not exist/.test(b)) return 'That model is not offered to this key (retired, renamed or not available on your plan). Pick another in Settings → Models.'
  if (/thinking/.test(b) && status === 400) return "The model didn't accept the thinking setting. The app retries without it."
  if (finish === 'MAX_TOKENS' && !text) return `The model used its whole length limit ${thoughts ? `thinking (${thoughts} thinking tokens)` : ''} and wrote nothing. The app now leaves room for thinking.`
  if (/safety|prohibited|blocklist|block_reason|blocked/.test(b) || /SAFETY|PROHIBITED|BLOCKLIST/.test(finish)) return 'The service blocked this reply for its content rules. Another model may answer.'
  if (status === 401 || status === 403) return 'The service refused the key (401/403).'
  if (status >= 500) return 'The service is busy or down right now. Usually passes in a minute.'
  return ''
}

// ---------- watching requests ----------
function purposeOf(system = '') {
  const s = system.slice(0, 400)
  const known = [
    [/sensory layer/i, 'sensory note'],
    [/track the relationship|keep track of how/i, 'relationship'],
    [/memory|remember/i, 'memory'],
    [/short, evocative title/i, 'chat title'],
    [/narrator/i, 'narrator'],
    [/suggest what/i, 'reply ideas'],
    [/prompt for an? (image|photo)|turn a moment .* into a prompt/i, 'photo prompt'],
    [/Previously on/i, 'recap'],
    [/daily|schedule/i, 'schedule'],
    [/social media/i, 'social'],
    [/test\b.*connection|Reply with just/i, 'check'],
  ]
  for (const [re, label] of known) if (re.test(s)) return label
  return 'reply'
}
function describe(url, init) {
  const d = { url: redact(url.split('?')[0]).slice(0, 200) }
  try {
    const u = new URL(url)
    d.host = u.host
  } catch {
    /* relative */
  }
  const gm = /\/models\/([^:/?]+):(\w+)/.exec(url)
  if (gm) {
    d.model = decodeURIComponent(gm[1])
    d.op = gm[2]
  }
  const body = typeof init?.body === 'string' && init.body.length < 3_000_000 ? init.body : null
  d.bytes = typeof init?.body === 'string' ? init.body.length : init?.body?.size ?? undefined
  if (body)
    try {
      const j = JSON.parse(body)
      if (j.model && !d.model) d.model = j.model
      const g = j.generationConfig
      if (g) {
        d.maxTokens = g.maxOutputTokens
        if (g.thinkingConfig) d.thinking = g.thinkingConfig
        if (g.responseModalities) d.modalities = g.responseModalities
        if (g.temperature != null) d.temperature = g.temperature
      }
      if (j.max_tokens) d.maxTokens = j.max_tokens
      const sys = j.systemInstruction?.parts?.[0]?.text ?? (typeof j.system === 'string' ? j.system : j.messages?.find?.((m) => m.role === 'system')?.content) ?? ''
      d.purpose = d.modalities?.includes('IMAGE') ? 'image' : d.modalities?.includes('AUDIO') ? 'voice' : sys ? purposeOf(String(sys)) : undefined
      d.promptChars = body.length
      if (verbose()) {
        d.system = String(sys).slice(0, 3000)
        const msgs = j.contents ?? j.messages ?? []
        d.lastMessage = JSON.stringify(msgs.at?.(-1) ?? '').slice(0, 1500)
      }
    } catch {
      /* not JSON */
    }
  return d
}
function summarize(json) {
  const out = {}
  const c = json?.candidates?.[0]
  if (json?.candidates || json?.promptFeedback) {
    out.finish = c?.finishReason ?? json?.promptFeedback?.blockReason ?? ''
    const parts = c?.content?.parts ?? []
    const text = parts.map((p) => p.text ?? '').join('')
    out.textChars = text.length
    if (parts.some((p) => p.inlineData || p.inline_data)) out.media = true
    const u = json.usageMetadata
    if (u) out.tokens = { prompt: u.promptTokenCount, reply: u.candidatesTokenCount, thinking: u.thoughtsTokenCount }
    if (verbose() && text) out.reply = text.slice(0, 1500)
  } else if (json?.choices) {
    const m = json.choices[0]
    out.finish = m?.finish_reason ?? ''
    const text = typeof m?.message?.content === 'string' ? m.message.content : ''
    out.textChars = text.length
    if (json.usage) out.tokens = { prompt: json.usage.prompt_tokens, reply: json.usage.completion_tokens }
    if (verbose() && text) out.reply = text.slice(0, 1500)
  } else if (json?.content && json?.stop_reason) {
    out.finish = json.stop_reason
    const text = json.content.map((x) => x.text ?? '').join('')
    out.textChars = text.length
    if (verbose() && text) out.reply = text.slice(0, 1500)
  }
  return out
}

export function installDiagnostics() {
  if (typeof window === 'undefined' || window.__diagInstalled) return
  window.__diagInstalled = true
  const orig = window.fetch.bind(window)
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url ?? String(input)
    const proxy = String(settingsNow().proxyBase ?? '').trim()
    if (!AI_HOSTS.test(url) && !(proxy && url.startsWith(proxy.replace(/\{url\}.*/, '')))) return orig(input, init)
    const t0 = performance.now()
    const d = describe(url, init)
    const label = `${d.purpose ? `${d.purpose} · ` : ''}${d.model ?? d.host ?? 'request'}`
    const flightId = `${Date.now()}-${Math.random()}`
    inflight.set(flightId, { label, at: Date.now() })
    notify()
    let res
    try {
      res = await orig(input, init)
    } catch (err) {
      inflight.delete(flightId)
      notify()
      if (err?.name === 'TimeoutError') {
        diag('error', `${label}: no answer in ${Math.round((performance.now() - t0) / 1000)} s`, { ...d, ms: Math.round(performance.now() - t0), hint: 'The service took too long. The app moves on to the next model. If this keeps happening with one model, uncheck it in Settings → Models.' })
        throw err
      }
      if (err?.name === 'AbortError' && !/timeout/i.test(String(err?.message))) {
        diag('info', `${label}: cancelled`, { ...d, ms: Math.round(performance.now() - t0) })
        throw err
      }
      const error = String(err?.message ?? err)
      diag('error', `${label}: no answer`, { ...d, ms: Math.round(performance.now() - t0), error, hint: hintFor({ error, url }) })
      throw err
    }
    inflight.delete(flightId)
    notify()
    const ms = Math.round(performance.now() - t0)
    const type = res.headers.get('content-type') ?? ''
    const size = Number(res.headers.get('content-length') ?? 0)
    const relay = res.headers.get('x-sic-relay')
    if (!/json|text/.test(type) || size > 2_500_000 || d.modalities?.includes('IMAGE')) {
      diag(res.ok ? 'ok' : 'error', `${label}: ${res.status}`, { ...d, status: res.status, ms, type, size: size || undefined, ...(relay ? { relay } : {}) })
      return res
    }
    res
      .clone()
      .text()
      .then((text) => {
        let json = null
        try {
          json = JSON.parse(text)
        } catch {
          /* plain text */
        }
        const sum = json ? summarize(json) : {}
        const empty = res.ok && sum.textChars === 0 && !sum.media
        const body = res.ok ? '' : text.slice(0, 900)
        const hint = res.ok ? (empty ? hintFor({ finish: sum.finish, thoughts: sum.tokens?.thinking, text: 0 }) : '') : hintFor({ status: res.status, body, url })
        diag(!res.ok ? 'error' : empty ? 'warn' : 'ok', `${label}: ${res.status}${empty ? ' · empty reply' : ''}`, {
          ...d,
          status: res.status,
          ms,
          ...sum,
          ...(body ? { body } : {}),
          ...(hint ? { hint } : {}),
          ...(relay ? { relay } : {}),
        })
      })
      .catch(() => diag(res.ok ? 'ok' : 'error', `${label}: ${res.status}`, { ...d, status: res.status, ms }))
    return res
  }

  window.addEventListener('error', (e) => {
    if (!e.message || /ResizeObserver loop/.test(e.message)) return
    diag('error', `App error: ${e.message}`, { where: `${(e.filename ?? '').split('/').pop()}:${e.lineno}`, stack: String(e.error?.stack ?? '').slice(0, 1500) })
  })
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason
    const msg = String(r?.message ?? r ?? 'unknown')
    if (/AbortError|aborted/i.test(`${r?.name} ${msg}`)) return
    diag('error', `Unhandled: ${msg}`, { stack: String(r?.stack ?? '').slice(0, 1500) })
  })
  const ce = console.error.bind(console)
  let inside = false
  console.error = (...args) => {
    if (inside) return ce(...args)
    inside = true
    try {
      const text = args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')
      if (!/Warning: |validateDOMNesting|act\(/.test(text)) diag('error', `Console: ${text.slice(0, 200)}`, { stack: text.slice(0, 1500) })
    } catch {
      /* ignore */
    } finally {
      inside = false
    }
    ce(...args)
  }
  diag('info', 'App started', { build: buildId(), online: navigator.onLine, sw: navigator.serviceWorker?.controller?.scriptURL?.split('/').pop() ?? 'none' })
}

export function buildId() {
  const s = [...document.querySelectorAll('script[src]')].map((x) => x.src).find((x) => /index-[\w-]+\.js/.test(x))
  return s ? s.split('/').pop() : 'dev'
}

// ---------- the report ----------
export function reportText(extra = '') {
  const s = settingsNow()
  const keys = Object.entries(s.keys ?? {})
    .filter(([, k]) => String(k ?? '').trim())
    .map(([p, k]) => {
      const v = String(k).trim()
      return `${p} (${v.length} chars${s.keyStatus?.[p] ? `, marked ${s.keyStatus[p]}` : ''})`
    })
  const models = (s.models ?? []).filter((m) => m.enabled || m.failed).map((m) => `${m.enabled ? '☑' : '☐'} ${m.provider}/${m.id}${m.failed ? ' (auto-disabled)' : ''}`)
  const lines = [
    `Messages diagnostics · ${new Date().toISOString()}`,
    `Build ${buildId()} · service worker ${navigator.serviceWorker?.controller?.scriptURL?.split('/').pop() ?? 'none'} · ${navigator.onLine ? 'online' : 'OFFLINE'}`,
    `Browser: ${navigator.userAgent}`,
    `Keys: ${keys.join(', ') || 'none'}`,
    `Proxy prefix: ${s.proxyBase?.trim() ? redact(s.proxyBase.trim()) : '(none)'}`,
    `Models in use (top first):\n  ${models.slice(0, 25).join('\n  ') || '(none enabled)'}`,
    `Extras: simulated texting ${s.simulatedTexting ? 'on' : 'off'}, auto memory ${s.autoMemory !== false ? 'on' : 'off'}, reply ideas ${s.replySuggestions !== false ? 'on' : 'off'}, daily moments ${s.dailyMoments !== false ? 'on' : 'off'}, preload swipes ${s.preloadSwipes ? 'on' : 'off'}, min delay ${s.minDelayMs ?? 0} ms`,
  ]
  const q = queueState()
  if (q) lines.push(`Request queue: min delay ${q.delayMs} ms · ${q.replies} replies and ${q.background} background requests waiting · next slot in ${Math.round(q.nextInMs / 1000)} s`)
  const fl = inflightNow()
  lines.push(`Waiting for an answer: ${fl.length ? fl.map((x) => `${x.label} (${x.seconds} s)`).join(', ') : 'nothing'}`)
  if (extra) lines.push('', extra)
  lines.push('', `Log (newest first, ${entries.length} entries):`)
  for (const e of [...entries].reverse().slice(0, 150)) {
    const { id, t, level, title, ...rest } = e
    const bits = Object.entries(rest)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v).replace(/\s+/g, ' ')}`)
      .join(' | ')
    lines.push(`${new Date(t).toLocaleString()} [${level}] ${title}${bits ? `\n    ${bits.slice(0, 1600)}` : ''}`)
  }
  return redact(lines.join('\n'))
}
