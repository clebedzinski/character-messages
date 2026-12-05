// Story tools from Batch 7b: choice moments ("what now?" cards above the
// message box), story goals with a progress ring, and shared lists the two of
// you keep together. useStory() runs inside the app store and gets its helpers
// as `core`.
import { useRef } from 'react'
import { completeOnce, stripHiddenTags, makeId, hasUsableModel, clip, messageText, keepsNonSexual } from './main.js'
import { playEffect } from './effects.js'
import { buzz } from './haptics.js'

const json = (out) => JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
const validJson = (test) => (v) => {
  try {
    return test(json(v))
  } catch {
    return false
  }
}
export const LIST_EMOJI = [
  [/grocer|shop|food|market|supermarket/i, '🛒'],
  [/movie|film|watch|show|series/i, '🎬'],
  [/book|read/i, '📚'],
  [/pack|trip|travel|vacation|holiday/i, '🧳'],
  [/bucket|someday|dream|life/i, '🌠'],
  [/gift|present|christmas|birthday/i, '🎁'],
  [/song|music|playlist/i, '🎵'],
  [/todo|to do|to-do|chores|errand/i, '✅'],
  [/restaurant|eat|date/i, '🍝'],
  [/wedding|party|plan/i, '🎉'],
]
export const listEmoji = (name) => LIST_EMOJI.find(([re]) => re.test(name))?.[1] ?? '📝'
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
const GOAL_EVERY = 6

export function useStory(core) {
  const busy = useRef(new Set())
  const s = () => core.settingsRef.current
  async function once(key, fn) {
    if (busy.current.has(key)) return null
    busy.current.add(key)
    try {
      return await fn()
    } finally {
      busy.current.delete(key)
    }
  }
  async function systemLine(convId, text, extra = {}) {
    const at = Date.now()
    const m = { id: makeId('m'), conversationId: convId, sender: 'system', versions: [{ text, createdAt: at }], versionIndex: 0, createdAt: at, ...extra }
    await core.putMessage(m, false)
    return m
  }
  const recent = (convId, n = 30) =>
    core
      .conversationMessages(convId)
      .filter((m) => m.sender !== 'sensory')
      .slice(-n)
      .map((m) => `${m.sender === 'user' ? core.userNameFor(convId) : m.sender === 'system' ? 'Story' : core.findCharacter(m.characterId)?.name ?? 'Someone'}: ${clip(stripHiddenTags(messageText(m)), 280)}`)
      .join('\n')
  const lastSaid = (convId) => core.conversationMessages(convId).filter((m) => m.sender !== 'sensory').at(-1)

  // ----- choice moments -----
  // conv.choices = { afterId, items, from: 'them' | 'ask', at }; shown while
  // the message they follow is still the last one.
  async function offerChoices(convId, afterId, items) {
    if (!items?.length || s().storyChoices === false) return
    await core.patchConversation(convId, { choices: { afterId, items: items.slice(0, 4), from: 'them', at: Date.now() } })
  }
  async function askChoices(convId) {
    const conv = core.findConversation(convId)
    const last = lastSaid(convId)
    if (!conv || !last) return null
    if (!hasUsableModel(s())) {
      core.showToast('Add an AI key in Settings first')
      return null
    }
    return once(`choices:${convId}`, async () => {
      await core.patchConversation(convId, { choices: { afterId: last.id, items: [], from: 'ask', loading: true, at: Date.now() } })
      const user = core.userNameFor(convId)
      const people = conv.characterIds.map((id) => core.findCharacter(id)).filter(Boolean)
      const platonic = people.some((c) => keepsNonSexual(c))
      try {
        const out = await completeOnce(
          s(),
          'You suggest where a story could go next. Reply with JSON only.',
          `${user} is texting ${people.map((c) => c.name).join(' and ')}. Suggest 3 different things ${user} could do or say next to move the story: one safe, one bold, one surprising. Each is a short line in ${user}'s own voice (under 12 words), something they would actually text or do.${platonic ? ' Nothing romantic or sexual.' : ''}\n\nRecent chat:\n${recent(convId, 24)}\n\nReturn {"choices":["…","…","…"]}`,
          300,
          { temperature: 1, maxAttempts: 3, tier: 'fast', validate: validJson((j) => Array.isArray(j.choices) && j.choices.length >= 2) },
        )
        const items = json(out)
          .choices.map((x) => clip(String(x).trim().replace(/^["“]|["”]$/g, ''), 90))
          .filter(Boolean)
          .slice(0, 3)
        await core.patchConversation(convId, { choices: { afterId: last.id, items, from: 'ask', at: Date.now() } })
        return items
      } catch (err) {
        await core.patchConversation(convId, { choices: undefined })
        core.fail(err)
        return null
      }
    })
  }
  async function pickChoice(convId, text) {
    await core.patchConversation(convId, { choices: undefined })
    buzz('tap')
    await core.send(convId, text)
  }
  async function dismissChoices(convId) {
    await core.patchConversation(convId, { choices: undefined })
  }

  // ----- story goals -----
  // conv.goal = { id, text, progress, note, setAt, checkedAt, seen, history, done, doneAt }
  async function setGoal(convId, text) {
    const t = clip(String(text ?? '').trim(), 140)
    if (!t) return
    const seen = core.conversationMessages(convId).filter((m) => m.sender === 'user' || m.sender === 'character').length
    await core.patchConversation(convId, { goal: { id: makeId('goal'), text: t, progress: 0, note: '', setAt: Date.now(), checkedAt: 0, seen, history: [] } })
    await systemLine(convId, `🎯 New goal: ${t}`, { goalLine: true })
  }
  async function clearGoal(convId) {
    await core.patchConversation(convId, { goal: undefined })
  }
  async function suggestGoals(convId) {
    const conv = core.findConversation(convId)
    if (!conv || !hasUsableModel(s())) return []
    const people = conv.characterIds.map((id) => core.findCharacter(id)).filter(Boolean)
    const user = core.userNameFor(convId)
    const platonic = people.some((c) => keepsNonSexual(c))
    try {
      const out = await completeOnce(
        s(),
        'You suggest goals for an interactive story. Reply with JSON only.',
        `${user} is in a story by text with ${people.map((c) => `${c.name} (${clip(c.description ?? '', 160)})`).join(', ')}. Suggest 4 goals ${user} could set for the story: specific, fun, achievable in a few dozen messages, and the kind of thing you can tell when it has happened (e.g. "Get ${people[0]?.name.split(' ')[0] ?? 'them'} to admit they were wrong"). Under 12 words each.${platonic ? ' Nothing romantic or sexual.' : ''}\n\nRecent chat:\n${recent(convId, 16) || '(nothing yet)'}\n\nReturn {"goals":["…"]}`,
        300,
        { temperature: 1, maxAttempts: 3, tier: 'fast', validate: validJson((j) => Array.isArray(j.goals) && j.goals.length >= 2) },
      )
      return json(out)
        .goals.map((g) => clip(String(g).trim(), 120))
        .filter(Boolean)
        .slice(0, 4)
    } catch {
      return []
    }
  }
  // Every few messages, see how close the story has come.
  async function maybeCheckGoal(convId, { force = false } = {}) {
    const conv = core.findConversation(convId)
    const goal = conv?.goal
    if (!goal || goal.done || !hasUsableModel(s())) return null
    const said = core.conversationMessages(convId).filter((m) => m.sender === 'user' || m.sender === 'character')
    if (!force && said.length - (goal.seen ?? 0) < GOAL_EVERY) return null
    return once(`goal:${convId}`, async () => {
      const user = core.userNameFor(convId)
      try {
        const out = await completeOnce(
          s(),
          'You judge how close a story has come to a goal. Reply with JSON only.',
          `Goal ${user} set for the story: "${goal.text}"\nProgress so far: ${goal.progress}%${goal.note ? ` (${goal.note})` : ''}\n\nRecent chat:\n${recent(convId, 30)}\n\nHow close is the story to the goal now, from 0 to 100? 100 means it has clearly happened. Progress can go down if things went the other way. Give one short line on what moved it, or what's still missing, written to ${user}.\nReturn {"progress": number, "note": "…"}`,
          200,
          { temperature: 0.2, maxAttempts: 3, tier: 'fast', validate: validJson((j) => Number.isFinite(Number(j.progress))) },
        )
        const j = json(out)
        const progress = Math.max(0, Math.min(100, Math.round(Number(j.progress))))
        const note = clip(String(j.note ?? '').trim(), 160)
        const cur = core.findConversation(convId)?.goal
        if (!cur || cur.id !== goal.id) return null
        const done = progress >= 100
        await core.patchConversation(convId, {
          goal: { ...cur, progress, note, checkedAt: Date.now(), seen: said.length, history: [...(cur.history ?? []), { at: Date.now(), progress, note }].slice(-20), ...(done ? { done: true, doneAt: Date.now() } : {}) },
        })
        if (done) {
          await systemLine(convId, `🎯 Goal reached: ${cur.text}`, { goalLine: true, goalDone: true })
          core.noteEvent?.('goal-reached')
          buzz('success')
          if (core.currentChatId?.() === convId && document.visibilityState === 'visible' && s().screenEffects !== false) playEffect('confetti')
          core.showToast(`🎯 Goal reached!`)
        } else if (progress - (cur.progress ?? 0) >= 20) core.showToast(`🎯 ${progress}%: ${note || 'getting closer'}`)
        return { progress, note, done }
      } catch (err) {
        if (force) core.fail(err)
        return null
      }
    })
  }

  // ----- shared lists -----
  // conv.lists = [{ id, name, emoji, items: [{ id, text, done, by, at, doneAt }] }]
  function listsOf(convId) {
    return core.findConversation(convId)?.lists ?? []
  }
  async function saveLists(convId, lists) {
    await core.patchConversation(convId, { lists })
  }
  function withItem(lists, listName, text, by) {
    const name = clip(listName.trim(), 40)
    let list = lists.find((l) => same(l.name, name))
    if (!list) {
      list = { id: makeId('list'), name, emoji: listEmoji(name), items: [], at: Date.now() }
      lists = [...lists, list]
    }
    if (list.items.some((i) => same(i.text, text) && !i.done)) return [lists, false]
    const item = { id: makeId('li'), text: clip(text.trim(), 80), done: false, by, at: Date.now() }
    return [lists.map((l) => (l.id === list.id ? { ...l, items: [...l.items, item] } : l)), true]
  }
  async function addList(convId, name) {
    const n = clip(String(name ?? '').trim(), 40)
    if (!n) return null
    const lists = listsOf(convId)
    const found = lists.find((l) => same(l.name, n))
    if (found) return found
    const list = { id: makeId('list'), name: n, emoji: listEmoji(n), items: [], at: Date.now() }
    await saveLists(convId, [...lists, list])
    return list
  }
  async function addListItem(convId, listId, text) {
    const t = String(text ?? '').trim()
    const list = listsOf(convId).find((l) => l.id === listId)
    if (!t || !list) return
    const [lists] = withItem(listsOf(convId), list.name, t, 'you')
    await saveLists(convId, lists)
  }
  async function toggleListItem(convId, listId, itemId) {
    await saveLists(
      convId,
      listsOf(convId).map((l) => (l.id === listId ? { ...l, items: l.items.map((i) => (i.id === itemId ? { ...i, done: !i.done, doneAt: i.done ? undefined : Date.now(), doneBy: i.done ? undefined : 'you' } : i)) } : l)),
    )
  }
  async function removeListItem(convId, listId, itemId) {
    await saveLists(
      convId,
      listsOf(convId).map((l) => (l.id === listId ? { ...l, items: l.items.filter((i) => i.id !== itemId) } : l)),
    )
  }
  async function deleteList(convId, listId) {
    await saveLists(
      convId,
      listsOf(convId).filter((l) => l.id !== listId),
    )
  }
  // [[LIST_ADD]] and [[LIST_DONE]] from a reply.
  async function applyListTags(convId, characterId, ops = []) {
    let lists = listsOf(convId)
    const applied = []
    for (const op of ops) {
      if (op.op === 'add') {
        const [next, added] = withItem(lists, op.list, op.item, characterId)
        lists = next
        if (added) applied.push(op)
      } else {
        const list = lists.find((l) => same(l.name, op.list))
        const item = list?.items.find((i) => !i.done && (same(i.text, op.item) || i.text.toLowerCase().includes(op.item.toLowerCase())))
        if (!item) continue
        lists = lists.map((l) => (l.id === list.id ? { ...l, items: l.items.map((i) => (i.id === item.id ? { ...i, done: true, doneAt: Date.now(), doneBy: characterId } : i)) } : l))
        applied.push(op)
      }
    }
    if (applied.length) await saveLists(convId, lists)
    return applied
  }

  // What the character knows: the lists you share (they can see them).
  function promptExtras(convId) {
    const lists = listsOf(convId).filter((l) => l.items.length)
    if (!lists.length) return []
    const user = core.userNameFor(convId)
    return [
      `Lists you share with ${user} (you both see them; ✓ = done):\n${lists
        .map((l) => `${l.name}: ${l.items.slice(-25).map((i) => `${i.done ? '✓ ' : ''}${i.text}${i.by === 'you' ? ` (added by ${user})` : ''}`).join('; ')}`)
        .join('\n')}`,
    ]
  }

  function afterReply(convId) {
    maybeCheckGoal(convId).catch(() => null)
  }

  return {
    offerChoices,
    askChoices,
    pickChoice,
    dismissChoices,
    setGoal,
    clearGoal,
    suggestGoals,
    maybeCheckGoal,
    listsOf,
    addList,
    addListItem,
    toggleListItem,
    removeListItem,
    deleteList,
    applyListTags,
    storyExtras: promptExtras,
    storyAfterReply: afterReply,
  }
}
