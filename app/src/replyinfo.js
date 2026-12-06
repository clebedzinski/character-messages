// What went into each AI reply: the full instructions, the conversation it was
// shown, the memories it had, the model and how long it took. Kept on this
// device only (not in backups or Drive sync), for the most recent replies.
// Hold one of their texts a little longer than a long-press to see it
// (ui/ReplyInfo.jsx).
import { getDb } from './main.js'

const KEEP = 200
const pending = new Map()
const known = new Set()
let loaded = null

// Which replies have a record, so a hold knows without waiting on the database.
export function loadReplyIndex() {
  loaded ||= (async () => {
    try {
      const db = await getDb()
      if (!db.objectStoreNames.contains('replyInfo')) return
      for (const k of await db.getAllKeys('replyInfo')) known.add(k)
    } catch {
      /* no records yet */
    }
  })()
  return loaded
}
export const hasReplyInfo = (messageId, vi) => known.has(`${messageId}:${vi}`)

function part(p) {
  if (typeof p === 'string') return p
  if (p?.type === 'text' || typeof p?.text === 'string') return p.text
  if (p?.type === 'image_url' || p?.image_url || p?.inline_data || p?.inlineData || p?.type === 'image') return '[a photo]'
  return ''
}
// The conversation as it was sent, without pictures (they'd be megabytes).
export function plainMessages(messages = []) {
  return messages.map((m) => ({
    role: m.role,
    content: (Array.isArray(m.content) ? m.content.map(part).filter(Boolean).join('\n') : String(m.content ?? '')).slice(0, 4000),
  }))
}

// Build a record from what generateReply returned and the prompt context.
export function replyRecord(result, ctx = {}, extra = {}) {
  return {
    at: Date.now(),
    model: result.modelId ?? '',
    attempts: result.attempts ?? 1,
    tier: result.tier ?? '',
    fellBack: (result.fellBack ?? []).map((x) => `${x.id} (${x.why})`),
    ms: result.ms ?? null,
    system: String(result.system ?? ''),
    messages: plainMessages(result.messages).slice(-60),
    raw: String(result.text ?? ''),
    memory: ctx.memory ?? null,
    pinned: (ctx.pinned ?? []).map?.((p) => (typeof p === 'string' ? p : p?.text ?? '')).filter(Boolean) ?? [],
    extras: (ctx.extras ?? []).length,
    ...extra,
  }
}

export async function saveReplyInfo(messageId, vi, record) {
  if (!messageId || vi == null || !record) return
  const id = `${messageId}:${vi}`
  known.add(id)
  try {
    const db = await getDb()
    await db.put('replyInfo', { id, messageId, vi, ...record })
    if (known.size > KEEP + 20) {
      const all = await db.getAll('replyInfo')
      all.sort((a, b) => a.at - b.at)
      for (const old of all.slice(0, all.length - KEEP)) {
        await db.delete('replyInfo', old.id)
        known.delete(old.id)
      }
    }
  } catch {
    /* only a nice-to-have */
  }
}
export async function getReplyInfo(messageId, vi) {
  try {
    return (await (await getDb()).get('replyInfo', `${messageId}:${vi}`)) ?? null
  } catch {
    return null
  }
}
// A preloaded swipe keeps its record here until it is shown.
export function holdPending(messageId, record) {
  pending.set(messageId, record)
}
export function takePending(messageId) {
  const r = pending.get(messageId)
  pending.delete(messageId)
  return r ?? null
}
export async function patchReplyInfo(messageId, vi, patch) {
  const cur = await getReplyInfo(messageId, vi)
  if (cur) await saveReplyInfo(messageId, vi, { ...cur, ...patch })
}
