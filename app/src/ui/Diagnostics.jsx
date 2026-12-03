// Diagnostics: what the app is sending, what comes back, and checks that
// pin down why replies stop. Keys never appear here or in the report.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useApp } from '../store.js'
import { isDownloaded, localName } from '../local.js'
import { IconBack, callModel, withProxy, PROVIDER_LABELS, ProviderError, conversationTitle } from '../main.js'
import { diag, diagEntries, subscribeDiag, clearDiag, reportText, hintFor, redact, buildId, queueState, inflightNow } from '../diagnostics.js'
import { saveBlob } from '../backup.js'

const BASES = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  together: 'https://api.together.xyz/v1',
  deepseek: 'https://api.deepseek.com',
  xai: 'https://api.x.ai/v1',
  mistral: 'https://api.mistral.ai/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
}
const looksLikeSicRelay = (p) => /workers\.dev|relay/i.test(p ?? '')

async function listModels(provider, key, proxy) {
  const base = BASES[provider]
  if (!base) return null
  const url = provider === 'gemini' ? `${base}/models?pageSize=1000` : `${base}/models`
  const headers =
    provider === 'gemini'
      ? { 'x-goog-api-key': key }
      : provider === 'anthropic'
        ? { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
        : { Authorization: `Bearer ${key}` }
  const res = await fetch(withProxy(url, proxy ?? ''), { headers, signal: AbortSignal.timeout(20000) })
  const text = await res.text()
  if (!res.ok) return { ok: false, status: res.status, body: text.slice(0, 400) }
  let json = {}
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, status: res.status, body: `Not JSON: ${text.slice(0, 200)}` }
  }
  const ids = provider === 'gemini' ? (json.models ?? []).filter((m) => (m.supportedGenerationMethods ?? ['generateContent']).includes('generateContent')).map((m) => m.name.replace(/^models\//, '')) : (json.data ?? []).map((m) => m.id)
  return { ok: true, ids }
}

function useLog() {
  return useSyncExternalStore(subscribeDiag, () => diagEntries())
}

const ICON = { ok: '✓', info: 'ℹ', warn: '⚠', error: '✕', fail: '✕', running: '…' }

export function DiagnosticsScreen() {
  const app = useApp()
  const s = app.settings
  const log = useLog()
  const [checks, setChecks] = useState([])
  const [running, setRunning] = useState(false)
  const [filter, setFilter] = useState('problems')
  const [open, setOpen] = useState(null)
  const [convId, setConvId] = useState(() => [...app.conversations].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.id ?? '')
  const [quota, setQuota] = useState(null)
  const [, tick] = useState(0)
  useEffect(() => {
    navigator.storage?.estimate?.().then((q) => setQuota(q)).catch(() => {})
    const t = window.setInterval(() => tick((x) => x + 1), 1000)
    return () => window.clearInterval(t)
  }, [])
  const queue = queueState()
  const flying = inflightNow()
  const extras = [s.autoMemory !== false && 'auto memory', s.replySuggestions !== false && 'reply ideas', s.dailyMoments !== false && 'daily moments', s.preloadSwipes && 'preloaded swipes', s.stories !== false && 'stories', s.feed !== false && 'feed'].filter(Boolean)

  const keyed = Object.entries(s.keys ?? {}).filter(([, k]) => String(k ?? '').trim())
  const enabled = s.models.filter((m) => m.enabled && s.keys[m.provider]?.trim())
  const autoOff = s.models.filter((m) => m.failed && !m.enabled && s.keys[m.provider]?.trim())
  const proxy = String(s.proxyBase ?? '').trim()
  const problems = log.filter((e) => e.level === 'error' || e.level === 'warn')

  function put(name, patch) {
    setChecks((list) => {
      const i = list.findIndex((c) => c.name === name)
      const next = { ...(i >= 0 ? list[i] : { name }), ...patch }
      return i >= 0 ? list.map((c, k) => (k === i ? next : c)) : [...list, next]
    })
  }

  async function runChecks() {
    setRunning(true)
    setChecks([])
    diag('info', 'Checks started')
    try {
      put('Internet', navigator.onLine ? { status: 'ok', text: 'The device says it is online.' } : { status: 'fail', text: 'The device says it is offline.' })
      if (s.localModel) {
        const ready = await isDownloaded(s.localModel)
        put('On-device model', ready ? { status: 'ok', text: `${localName(s.localModel)}${s.localOnly ? ' · private mode on: only this model replies' : ' · steps in when offline or every online model is busy'}` } : { status: 'fail', text: `${localName(s.localModel)} is chosen but isn't downloaded on this device. Download it again in Settings → Private mode.` })
      }
      if (!keyed.length) put('API keys', s.localModel ? { status: 'ok', text: 'None saved; the on-device model replies.' } : { status: 'fail', text: 'No API keys saved. Add one in Settings → API keys.' })
      else put('API keys', { status: 'ok', text: keyed.map(([p]) => PROVIDER_LABELS[p] ?? p).join(', ') })
      if (!enabled.length && s.localModel) put('Models', { status: 'ok', text: 'Only the on-device model.' })
      else if (!enabled.length) put('Models', { status: 'fail', text: 'No model is checked for a provider that has a key, so nothing can reply.', fix: 'enable' })
      else put('Models', { status: 'ok', text: `${enabled.length} checked: ${enabled.slice(0, 4).map((m) => m.id).join(', ')}${enabled.length > 4 ? '…' : ''}${autoOff.length ? ` · ${autoOff.length} were switched off after errors` : ''}`, ...(autoOff.length ? { fix: 'enable' } : {}) })

      const delay = s.minDelayMs ?? 0
      put('Min delay', {
        status: delay > 3000 ? 'warn' : 'ok',
        text:
          delay > 3000
            ? `${(delay / 1000).toFixed(1)} s between AI requests. Replies now go ahead of background extras (${extras.join(', ') || 'none on'}), but each one still waits for the last request. Free Gemini keys allow about 10 requests a minute, so 6 s is the most that's ever needed; less is fine on a paid key.`
            : `${delay} ms between AI requests.`,
        ...(delay > 3000 ? { fix: 'delay' } : {}),
      })

      if (proxy) {
        if (looksLikeSicRelay(proxy))
          put('Proxy prefix', { status: 'warn', text: `Set to ${redact(proxy)}. That looks like a Cloudflare relay. The SIC relay only answers the SIC app (it refuses other apps with "Not a SIC request"), so this app cannot use it as a prefix.`, fix: 'proxy' })
        else put('Proxy prefix', { status: 'running', text: redact(proxy) })
        try {
          const gkey = s.keys.gemini?.trim()
          const url = withProxy(`${BASES.gemini}/models?pageSize=1`, proxy)
          const res = await fetch(url, { headers: gkey ? { 'x-goog-api-key': gkey } : {}, signal: AbortSignal.timeout(20000) })
          const body = await res.text()
          const st = res.ok ? 'ok' : 'fail'
          put('Proxy prefix', { status: looksLikeSicRelay(proxy) && st === 'ok' ? 'warn' : st, text: `${redact(proxy)} → ${res.status}${res.ok ? '' : `: ${redact(body).slice(0, 200)}`}`, hint: res.ok ? '' : hintFor({ status: res.status, body, url }), fix: 'proxy' })
        } catch (e) {
          put('Proxy prefix', { status: 'fail', text: `${redact(proxy)} → no answer (${e.message})`, hint: hintFor({ error: e.message, url: proxy }), fix: 'proxy' })
        }
      }

      for (const [provider, key] of keyed) {
        const name = `${PROVIDER_LABELS[provider] ?? provider} key`
        if (!BASES[provider]) continue
        put(name, { status: 'running', text: 'Checking…' })
        try {
          const r = await listModels(provider, key.trim(), proxy)
          if (!r) continue
          if (!r.ok) {
            put(name, { status: 'fail', text: `${r.status}: ${redact(r.body).slice(0, 240)}`, hint: hintFor({ status: r.status, body: r.body }) })
            continue
          }
          const mine = s.models.filter((m) => m.provider === provider && m.enabled)
          const missing = r.ids.length ? mine.filter((m) => !r.ids.includes(m.id)) : []
          const have = mine.filter((m) => r.ids.includes(m.id))
          put(name, {
            status: missing.length && !have.length ? 'fail' : missing.length ? 'warn' : 'ok',
            text: `Key works. ${r.ids.length} models offered.${have.length ? ` Checked and available: ${have.slice(0, 5).map((m) => m.id).join(', ')}${have.length > 5 ? '…' : ''}.` : ''}${missing.length ? ` Checked but NOT offered to this key: ${missing.map((m) => m.id).join(', ')}.` : ''}`,
            ...(missing.length ? { fix: 'missing', missing: missing.map((m) => `${m.provider}::${m.id}`), offered: provider === 'gemini' ? r.ids.filter((id) => /gemini/.test(id) && !/image|tts|audio|live|embed|aqa|veo|imagen/.test(id)).slice(0, 12) : [] } : {}),
          })
        } catch (e) {
          put(name, { status: 'fail', text: `No answer: ${e.message}`, hint: hintFor({ error: e.message }) })
        }
      }

      for (const m of enabled.slice(0, 4)) {
        const name = `Test reply · ${m.id}`
        put(name, { status: 'running', text: 'Asking…' })
        const t0 = performance.now()
        try {
          const text = await callModel(s, m, { system: 'You are a connection test. Reply with just: OK', messages: [{ role: 'user', content: 'Say OK' }], maxTokens: 200, temperature: 0.9, skipQueue: true, timeoutMs: 40000 })
          put(name, { status: text.trim() ? 'ok' : 'warn', text: `${Math.round(performance.now() - t0)} ms · "${text.slice(0, 80)}"` })
        } catch (e) {
          const kind = e instanceof ProviderError ? e.kind : 'network'
          put(name, { status: 'fail', text: `${kind}${e.status ? ` ${e.status}` : ''}: ${redact(e.message).slice(0, 240)}`, hint: hintFor({ status: e.status, body: e.message, error: kind === 'network' ? e.message : '' }) })
        }
      }

      if (convId && enabled.length) {
        const conv = app.conversations.find((c) => c.id === convId)
        const name = `Real reply · ${conv ? conversationTitle(conv.title ?? '', conv.characterIds.map((id) => app.characters.find((c) => c.id === id)?.name ?? '?')) : 'chat'}`
        put(name, { status: 'running', text: 'Building the full prompt and asking (nothing is saved)…' })
        try {
          const r = await app.dryRunReply(convId)
          put(name, { status: 'ok', text: `${r.name} would say (${r.modelId}, attempt ${r.attempts}, ${(r.ms / 1000).toFixed(1)} s): "${r.text.slice(0, 160)}${r.text.length > 160 ? '…' : ''}"` })
        } catch (e) {
          put(name, { status: 'fail', text: redact(String(e.message ?? e)).slice(0, 300), hint: hintFor({ status: e.status, body: e.message }) })
          diag('error', 'Real reply check failed', { error: String(e.message ?? e), stack: String(e.stack ?? '').slice(0, 1200) })
        }
      }
    } finally {
      setRunning(false)
      diag('info', 'Checks finished')
    }
  }

  function applyFix(c) {
    if (c.fix === 'enable') {
      const keyedNow = (m) => !!s.keys[m.provider]?.trim()
      app.updateSettings({
        models: autoOff.length
          ? s.models.map((m) => (m.failed && keyedNow(m) ? { ...m, enabled: true, failed: false } : m))
          : s.models.map((m) => (keyedNow(m) ? { ...m, enabled: true, failed: false } : m)),
      })
      app.showToast('Models switched back on')
    } else if (c.fix === 'delay') {
      app.updateSettings({ minDelayMs: 1000 })
      app.showToast('Min delay set to 1 s')
    } else if (c.fix === 'proxy') {
      app.updateSettings({ proxyBase: '' })
      app.showToast('Proxy prefix cleared')
    } else if (c.fix === 'missing') {
      const gone = new Set(c.missing)
      app.updateSettings({ models: s.models.map((m) => (gone.has(`${m.provider}::${m.id}`) ? { ...m, enabled: false } : m)) })
      app.showToast('Unavailable models unchecked')
    }
    put(c.name, { fixed: true })
  }

  const report = () => reportText(checks.length ? `Checks:\n${checks.map((c) => `  ${ICON[c.status] ?? '-'} ${c.name}: ${c.text}${c.hint ? `\n      → ${c.hint}` : ''}`).join('\n')}` : '')
  async function copyReport() {
    const text = report()
    try {
      await navigator.clipboard.writeText(text)
      app.showToast('Report copied. Paste it to Claude.')
    } catch {
      saveBlob(new Blob([text], { type: 'text/plain' }), `messages-diagnostics-${Date.now()}.txt`)
    }
  }
  const shown = useMemo(() => {
    const list = filter === 'problems' ? problems : filter === 'requests' ? log.filter((e) => e.model || e.host) : log
    return [...list].reverse().slice(0, 200)
  }, [log, filter])

  return (
    <div className="screen settings diag-screen" data-testid="diagnostics">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">Diagnostics</h1>
      </header>
      <div className="diag-body">
        <section className="diag-card" data-testid="diag-summary">
          <div className="diag-row">
            <span>Build</span>
            <b>{buildId()}</b>
          </div>
          <div className="diag-row">
            <span>Service worker</span>
            <b>{navigator.serviceWorker?.controller?.scriptURL?.split('/').pop() ?? 'none'}</b>
          </div>
          <div className="diag-row">
            <span>Network</span>
            <b className={navigator.onLine ? '' : 'bad'}>{navigator.onLine ? 'online' : 'offline'}</b>
          </div>
          <div className="diag-row">
            <span>Keys</span>
            <b className={keyed.length ? '' : 'bad'}>{keyed.map(([p]) => PROVIDER_LABELS[p] ?? p).join(', ') || 'none'}</b>
          </div>
          <div className="diag-row">
            <span>Models checked</span>
            <b className={enabled.length ? '' : 'bad'}>
              {enabled.length}
              {autoOff.length ? ` · ${autoOff.length} switched off by errors` : ''}
            </b>
          </div>
          <div className="diag-row">
            <span>Proxy prefix</span>
            <b className={proxy && looksLikeSicRelay(proxy) ? 'bad' : ''}>{proxy ? redact(proxy) : 'none'}</b>
          </div>
          {quota && (
            <div className="diag-row">
              <span>Storage</span>
              <b>
                {(quota.usage / 1048576).toFixed(1)} MB of {(quota.quota / 1048576).toFixed(0)} MB
              </b>
            </div>
          )}
          {queue && (
            <div className="diag-row" data-testid="diag-queue">
              <span>Request queue</span>
              <b className={queue.replies + queue.background > 3 ? 'bad' : ''}>
                {queue.replies} replies · {queue.background} background waiting · min delay {((queue.delayMs || s.minDelayMs || 0) / 1000).toFixed(1)} s
              </b>
            </div>
          )}
          <div className="diag-row" data-testid="diag-inflight">
            <span>Waiting for answer</span>
            <b className={flying.some((f) => f.seconds > 30) ? 'bad' : ''}>{flying.length ? flying.slice(0, 3).map((f) => `${f.label} · ${f.seconds} s`).join(', ') : 'nothing'}</b>
          </div>
          <div className="diag-row">
            <span>Problems logged</span>
            <b className={problems.length ? 'bad' : ''}>{problems.length}</b>
          </div>
        </section>

        <section className="diag-card">
          <label className="field">
            Test a real reply from
            <select value={convId} onChange={(e) => setConvId(e.target.value)} data-testid="diag-chat">
              <option value="">(skip)</option>
              {[...app.conversations]
                .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
                .slice(0, 30)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {conversationTitle(c.title ?? '', c.characterIds.map((id) => app.characters.find((x) => x.id === id)?.name ?? '?'))}
                  </option>
                ))}
            </select>
          </label>
          <div className="diag-actions">
            <button type="button" className="btn primary" disabled={running} onClick={runChecks} data-testid="diag-run">
              {running ? 'Checking…' : 'Run checks'}
            </button>
            <button type="button" className="btn" onClick={copyReport} data-testid="diag-copy">
              Copy report
            </button>
            <button type="button" className="btn" onClick={() => saveBlob(new Blob([report()], { type: 'text/plain' }), `messages-diagnostics-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`)} data-testid="diag-save">
              Save
            </button>
          </div>
          {checks.length > 0 && (
            <ul className="diag-checks" data-testid="diag-checks">
              {checks.map((c) => (
                <li key={c.name} className={`diag-check ${c.status}`} data-testid="diag-check" data-status={c.status}>
                  <span className="diag-icon">{ICON[c.status]}</span>
                  <div>
                    <b>{c.name}</b>
                    <p>{c.text}</p>
                    {c.hint && <p className="diag-hint">→ {c.hint}</p>}
                    {c.offered?.length > 0 && <p className="diag-hint">Gemini models this key offers: {c.offered.join(', ')}</p>}
                    {c.fix && !c.fixed && c.status !== 'ok' && c.status !== 'running' && (
                      <button type="button" className="text-action" onClick={() => applyFix(c)} data-testid="diag-fix">
                        {c.fix === 'enable' ? 'Switch those models back on' : c.fix === 'proxy' ? 'Clear the proxy prefix' : c.fix === 'delay' ? 'Set min delay to 1 s' : 'Uncheck the unavailable models'}
                      </button>
                    )}
                    {c.fix === 'enable' && c.status === 'ok' && !c.fixed && (
                      <button type="button" className="text-action" onClick={() => applyFix(c)} data-testid="diag-fix">
                        Switch those models back on
                      </button>
                    )}
                    {c.fixed && <p className="diag-hint">Done. Run checks again.</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="hint">Copy report gives a text you can paste to Claude. API keys are never included.</p>
        </section>

        <section className="diag-card">
          <div className="diag-log-head">
            <h2>Log</h2>
            <div className="diag-chips">
              {[
                ['problems', `Problems ${problems.length}`],
                ['requests', 'Requests'],
                ['all', 'All'],
              ].map(([k, l]) => (
                <button key={k} type="button" className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)} data-testid={`diag-filter-${k}`}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <label className="toggle-row">
            <span className="toggle-copy">
              <span>Include message text</span>
              <small className="hint">Also log the prompt and reply text, to debug what the AI was sent. Stays on this device.</small>
            </span>
            <input type="checkbox" className="switch" checked={!!s.diagVerbose} onChange={(e) => app.updateSettings({ diagVerbose: e.target.checked })} />
          </label>
          {shown.length === 0 && <p className="hint">{filter === 'problems' ? 'No problems logged.' : 'Nothing logged yet.'}</p>}
          <ul className="diag-log" data-testid="diag-log">
            {shown.map((e) => {
              const { id, t, level, title, ...rest } = e
              return (
                <li key={id} className={`diag-entry ${level}`} data-testid="diag-entry" onClick={() => setOpen(open === id ? null : id)}>
                  <div className="diag-entry-head">
                    <span className="diag-icon">{ICON[level] ?? '·'}</span>
                    <span className="diag-title">{title}</span>
                    <time>{new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
                  </div>
                  {rest.hint && <p className="diag-hint">→ {rest.hint}</p>}
                  {open === id && <pre className="diag-detail">{JSON.stringify(rest, null, 1)}</pre>}
                </li>
              )
            })}
          </ul>
          <button
            type="button"
            className="text-action danger-text"
            onClick={() => {
              clearDiag()
              setOpen(null)
            }}
            data-testid="diag-clear"
          >
            Clear log
          </button>
        </section>
      </div>
    </div>
  )
}
