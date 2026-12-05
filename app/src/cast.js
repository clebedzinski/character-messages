// The cast (Batch 8): the people in each character's life, characters who know
// each other (and the texts between them you can peek at), bringing someone
// into a chat for a scene, polls, inside jokes and colors in group chats, and
// the world book every character shares. useCast() runs inside the app store
// and gets its helpers as `core`.
import { useRef } from 'react'
import { completeOnce, stripHiddenTags, makeId, hasUsableModel, clip, messageText, keepsNonSexual, isRealPerson } from './main.js'

export const LINK_KINDS = [
  { id: 'friend', icon: '🤝', label: 'Friends', one: 'friend' },
  { id: 'best', icon: '💛', label: 'Best friends', one: 'best friend' },
  { id: 'sibling', icon: '👪', label: 'Siblings', one: 'sibling' },
  { id: 'family', icon: '🏠', label: 'Family', one: 'relative' },
  { id: 'coworker', icon: '💼', label: 'Coworkers', one: 'coworker' },
  { id: 'rival', icon: '⚔️', label: 'Rivals', one: 'rival' },
  { id: 'ex', icon: '💔', label: 'Exes', one: 'ex', romantic: true },
  { id: 'partner', icon: '💞', label: 'Together', one: 'partner', romantic: true },
]
export const linkKind = (id) => LINK_KINDS.find((k) => k.id === id) ?? LINK_KINDS[0]
// Romantic links need every real person in them to have agreed.
export const linkKindsFor = (a, b) => LINK_KINDS.filter((k) => !k.romantic || (!keepsNonSexual(a) && !keepsNonSexual(b)))
export const GROUP_COLORS = ['#1a73e8', '#d93078', '#188038', '#e37400', '#9334e6', '#00897b', '#c5221f', '#795548']
export const groupColor = (conv, characterId) => {
  const i = conv?.characterIds?.indexOf(characterId) ?? -1
  return i < 0 ? null : GROUP_COLORS[i % GROUP_COLORS.length]
}

const json = (out) => JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
const validJson = (test) => (v) => {
  try {
    return !!test(json(v))
  } catch {
    return false
  }
}
const DAY = 86400_000
const JOKES_EVERY = 30
const CAMEO_STAY = 12

export function useCast(core) {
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
  const first = (c) => c?.name.split(' ')[0] ?? 'They'
  const userName = () => s().displayName || 'You'
  async function systemLine(convId, text, extra = {}) {
    const at = Date.now()
    await core.putMessage({ id: makeId('m'), conversationId: convId, sender: 'system', versions: [{ text, createdAt: at }], versionIndex: 0, createdAt: at, ...extra }, false)
  }
  const said = (convId, n) =>
    core
      .conversationMessages(convId)
      .filter((m) => m.sender === 'user' || m.sender === 'character')
      .slice(-n)
  const lines = (convId, n) =>
    said(convId, n)
      .map((m) => `${m.sender === 'user' ? core.userNameFor(convId) : core.findCharacter(m.characterId)?.name ?? 'Someone'}: ${clip(stripHiddenTags(messageText(m)), 240)}`)
      .join('\n')

  // ----- people in their life -----
  async function fillCast(characterId) {
    const c = core.findCharacter(characterId)
    if (!c || isRealPerson(c) || !hasUsableModel(s())) return null
    return once(`cast:${characterId}`, async () => {
      const conv = core.mainConvOf?.(characterId)
      const mem = conv ? core.memoryText(conv.id, characterId) : null
      try {
        const out = await completeOnce(
          s(),
          "You write the steady cast of people in a fictional character's life. Reply with JSON only.",
          `Who are the people in ${c.name}'s life? Give 4 to 6: family, a best friend, someone from work or school, maybe someone difficult (an awful boss, a nosy neighbour). Each has a name, their role to ${c.name}, and one detail. Keep anyone already known below, with the same name and role, and don't add a second person in the same role.${keepsNonSexual(c) ? ' Nothing romantic or sexual.' : ''}

Who ${c.name} is: ${clip(c.description ?? '', 700)}
${(c.cast ?? []).length ? `Already known:\n${c.cast.map((p) => `- ${p.name}, ${p.role}`).join('\n')}\n` : ''}${mem?.selfAll?.length ? `What's known about ${c.name}:\n${mem.selfAll.slice(-15).map((n) => `- ${n}`).join('\n')}\n` : ''}${conv ? `Recent texts:\n${lines(conv.id, 16)}\n` : ''}
Return {"people":[{"emoji":"👩","name":"…","role":"sister","note":"one short detail"}]}`,
          600,
          { temperature: 0.9, maxAttempts: 3, validate: validJson((j) => Array.isArray(j.people) && j.people.length >= 2) },
        )
        const known = c.cast ?? []
        const fresh = json(out)
          .people.filter((p) => p?.name && p?.role)
          .filter((p) => !known.some((k) => k.name.toLowerCase() === String(p.name).toLowerCase()))
          .map((p) => ({ id: makeId('p'), emoji: String(p.emoji ?? '🙂').slice(0, 4), name: clip(String(p.name), 40), role: clip(String(p.role), 40), note: clip(String(p.note ?? ''), 140) }))
        const cast = [...known, ...fresh].slice(0, 10)
        await core.patchCharacter(characterId, { cast })
        return cast
      } catch (err) {
        core.fail(err)
        return null
      }
    })
  }
  async function saveCast(characterId, cast) {
    await core.patchCharacter(characterId, { cast: cast.filter((p) => p.name?.trim()).map((p) => ({ ...p, id: p.id ?? makeId('p'), name: clip(p.name.trim(), 40), role: clip((p.role ?? '').trim(), 40) })) })
  }
  // [[PERSON: name | role]]: they mentioned someone new in their life.
  async function notePeople(characterId, people = []) {
    const c = core.findCharacter(characterId)
    if (!c || isRealPerson(c) || !people.length || s().castLife === false) return
    const cast = [...(c.cast ?? [])]
    for (const p of people) {
      if (cast.some((k) => k.name.toLowerCase() === p.name.toLowerCase())) continue
      cast.push({ id: makeId('p'), emoji: '🙂', name: clip(p.name, 40), role: clip(p.role, 40), note: '', at: Date.now() })
    }
    if (cast.length !== (c.cast ?? []).length) await core.patchCharacter(characterId, { cast: cast.slice(0, 12) })
  }
  // Now and then, news from someone in their life.
  async function castNews(characterId) {
    const c = core.findCharacter(characterId)
    const people = c?.cast ?? []
    if (!c || isRealPerson(c) || !people.length || !hasUsableModel(s())) return null
    const p = people[Math.floor(Math.random() * people.length)]
    try {
      const out = await completeOnce(
        s(),
        "You write small news about the people in a character's life. Reply with JSON only.",
        `What's new with ${p.name}, ${c.name}'s ${p.role}${p.note ? ` (${p.note})` : ''}? One small, believable piece of news ${c.name} would hear this week, that fits what came before${p.news ? ` (last time: ${p.news})` : ''}.${keepsNonSexual(c) ? ' Nothing romantic or sexual.' : ''}
Return {"news":"one sentence"}`,
        150,
        { temperature: 1, maxAttempts: 3, tier: 'fast', validate: validJson((j) => j.news) },
      )
      const news = clip(String(json(out).news), 160)
      await core.patchCharacter(characterId, { cast: (core.findCharacter(characterId)?.cast ?? []).map((x) => (x.id === p.id ? { ...x, news, newsAt: Date.now() } : x)), castNewsAt: Date.now() })
      return news
    } catch {
      return null
    }
  }

  // ----- characters who know each other -----
  async function linkCharacters(aId, bId, kind, note = '') {
    const a = core.findCharacter(aId)
    const b = core.findCharacter(bId)
    if (!a || !b || aId === bId) return
    const k = linkKindsFor(a, b).find((x) => x.id === kind) ? kind : 'friend'
    const put = (c, other) => [...(c.links ?? []).filter((l) => l.with !== other), { with: other, kind: k, note: clip(note, 140), at: Date.now() }]
    await core.patchCharacter(aId, { links: put(a, bId) })
    await core.patchCharacter(bId, { links: put(b, aId) })
  }
  async function unlinkCharacters(aId, bId) {
    const a = core.findCharacter(aId)
    const b = core.findCharacter(bId)
    if (a) await core.patchCharacter(aId, { links: (a.links ?? []).filter((l) => l.with !== bId) })
    if (b) await core.patchCharacter(bId, { links: (b.links ?? []).filter((l) => l.with !== aId) })
  }
  const linksOf = (characterId) => (core.findCharacter(characterId)?.links ?? []).filter((l) => core.findCharacter(l.with))

  // ----- peek at their chats -----
  const peekOf = (aId, bId) => core.findCharacter(aId)?.peeks?.[bId] ?? core.findCharacter(bId)?.peeks?.[aId] ?? null
  async function peekChat(aId, bId, { force = false } = {}) {
    const a = core.findCharacter(aId)
    const b = core.findCharacter(bId)
    if (!a || !b || isRealPerson(a) || isRealPerson(b)) return null
    const cur = peekOf(aId, bId)
    if (cur && !force && Date.now() - cur.at < DAY) return cur
    if (!hasUsableModel(s())) return cur
    return once(`peek:${[aId, bId].sort().join(':')}`, async () => {
      const link = (a.links ?? []).find((l) => l.with === bId)
      const user = userName()
      const ca = core.mainConvOf?.(aId)
      const cb = core.mainConvOf?.(bId)
      const platonic = keepsNonSexual(a) || keepsNonSexual(b)
      try {
        const out = await completeOnce(
          s(),
          'You write the private text thread between two fictional characters. Reply with JSON only.',
          `Write today's private text thread between ${a.name} and ${b.name} (${link ? linkKind(link.kind).label.toLowerCase() : 'they know each other'}${link?.note ? `: ${link.note}` : ''}). They talk about ${user} the way friends do behind someone's back: honest, funny, a little gossipy, fond or worried, whatever fits what's happened. 8 to 14 short texts, in each one's own voice and texting style. They don't know ${user} can see it.${platonic ? ' Nothing romantic or sexual.' : ''}

${a.name}: ${clip(a.description ?? '', 300)}
${b.name}: ${clip(b.description ?? '', 300)}
${ca ? `What ${first(a)} and ${user} have been texting about:\n${lines(ca.id, 10)}\n` : ''}${cb ? `What ${first(b)} and ${user} have been texting about:\n${lines(cb.id, 10)}\n` : ''}
Return {"messages":[{"from":"A","text":"…"},{"from":"B","text":"…"}]} where A is ${a.name} and B is ${b.name}.`,
          900,
          { temperature: 1, maxAttempts: 3, validate: validJson((j) => Array.isArray(j.messages) && j.messages.length >= 4) },
        )
        const msgs = json(out)
          .messages.filter((m) => m?.text)
          .slice(0, 16)
          .map((m) => ({ from: /^b/i.test(String(m.from)) || String(m.from) === b.name ? bId : aId, text: clip(stripHiddenTags(String(m.text)), 300) }))
        const peek = { at: Date.now(), messages: msgs }
        await core.patchCharacter(aId, { peeks: { ...(core.findCharacter(aId)?.peeks ?? {}), [bId]: peek } })
        core.noteEvent?.('peek')
        return peek
      } catch (err) {
        core.fail(err)
        return null
      }
    })
  }

  // ----- bring someone in -----
  async function bringIn(convId, characterId, scene = '') {
    const conv = core.findConversation(convId)
    const guest = core.findCharacter(characterId)
    if (!conv || !guest || conv.characterIds.includes(characterId) || conv.cameo) return
    const hosts = conv.characterIds.map((id) => core.findCharacter(id)).filter(Boolean)
    await core.patchConversation(convId, { characterIds: [...conv.characterIds, characterId], cameo: { id: characterId, at: Date.now(), scene: clip(scene, 200), start: said(convId, 9999).length } })
    await systemLine(convId, `🚪 ${guest.name} dropped in`, { cameoLine: true })
    const user = core.userNameFor(convId)
    await core.generateFor(convId, characterId, {
      mode: 'spontaneous',
      direction: `You just dropped into the conversation between ${hosts.map((h) => h.name).join(' and ')} and ${user}${scene ? ` (the scene: ${scene})` : ''}. Make an entrance in character: greet them and react to what's going on.`,
      keep: true,
      noBanter: true,
    })
    const host = hosts[0]
    if (host && core.findConversation(convId)?.cameo?.id === characterId)
      await core.generateFor(convId, host.id, { mode: 'spontaneous', direction: `${guest.name} just showed up in your chat with ${user}. React in character.`, keep: true, noBanter: true })
  }
  async function sendOff(convId, { quiet = false } = {}) {
    const conv = core.findConversation(convId)
    const id = conv?.cameo?.id
    const guest = id ? core.findCharacter(id) : null
    if (!conv || !id) return
    if (!quiet && guest && hasUsableModel(s()))
      await core.generateFor(convId, id, { mode: 'spontaneous', direction: `It's time for you to go. Say goodbye in character and leave the chat.`, keep: true, noBanter: true })
    await core.removeMember(convId, id, `👋 ${guest?.name ?? 'They'} left`)
    await core.patchConversation(convId, { cameo: undefined })
  }

  // ----- polls -----
  async function createPoll(convId, question, options, { by = 'you' } = {}) {
    const q = clip(String(question ?? '').trim(), 140)
    const opts = options.map((o) => clip(String(o ?? '').trim(), 60)).filter(Boolean).slice(0, 4)
    if (!q || opts.length < 2) return null
    const at = Date.now()
    const m = { id: makeId('m'), conversationId: convId, sender: 'user', versions: [{ text: `📊 Poll: ${q} (${opts.join(' / ')})`, createdAt: at }], versionIndex: 0, createdAt: at, poll: { question: q, options: opts, votes: {}, by } }
    await core.putMessage(m)
    core.noteEvent?.('poll')
    castVotes(convId, m.id)
    return m
  }
  async function votePoll(messageId, i) {
    await core.updateMessage(messageId, (m) => (m.poll ? { ...m, poll: { ...m.poll, votes: { ...m.poll.votes, you: m.poll.votes.you === i ? undefined : i } } } : m), true)
  }
  // Everyone in the chat votes in character, then one or two argue about it.
  async function castVotes(convId, messageId) {
    const m = core.findMessage(messageId)
    const conv = core.findConversation(convId)
    if (!m?.poll || !conv || !hasUsableModel(s())) return
    const voters = conv.characterIds.map((id) => core.findCharacter(id)).filter((c) => c && !c.blocked)
    if (!voters.length) return
    const user = core.userNameFor(convId)
    const p = m.poll
    try {
      const out = await completeOnce(
        s(),
        'You decide how characters vote in a poll. Reply with JSON only.',
        `${voters.map((c) => `${c.name}: ${clip(c.description ?? '', 200)}`).join('\n')}

They're in a chat with ${user}. ${p.by === 'you' ? user : core.findCharacter(p.by)?.name ?? 'Someone'} posted a poll: "${p.question}"
${p.options.map((o, i) => `${i + 1}) ${o}`).join('\n')}

Recent chat:
${lines(convId, 12)}

Each of them votes for one option, in character, with a reason in a few words. They don't all have to agree.
Return {"votes":[{"name":"…","option":1,"why":"…"}]}`,
        400,
        { temperature: 0.9, maxAttempts: 3, tier: 'fast', validate: validJson((j) => Array.isArray(j.votes)) },
      )
      const votes = json(out).votes
      const why = {}
      for (const v of votes) {
        const c = voters.find((x) => x.name.toLowerCase() === String(v.name ?? '').toLowerCase() || x.name.split(' ')[0].toLowerCase() === String(v.name ?? '').toLowerCase())
        const i = Number(v.option) - 1
        if (!c || !(i >= 0 && i < p.options.length)) continue
        why[c.id] = clip(String(v.why ?? ''), 80)
        await new Promise((r) => window.setTimeout(r, 500 + Math.random() * 700))
        await core.updateMessage(messageId, (x) => (x.poll ? { ...x, poll: { ...x.poll, votes: { ...x.poll.votes, [c.id]: i }, why: { ...(x.poll.why ?? {}), [c.id]: why[c.id] } } } : x), true)
      }
      const cur = core.findMessage(messageId)?.poll
      const talkers = voters.filter((c) => cur?.votes?.[c.id] != null).slice(0, voters.length > 1 ? 2 : 1)
      for (const c of talkers) {
        const summary = voters
          .filter((x) => cur.votes[x.id] != null && x.id !== c.id)
          .map((x) => `${x.name} voted "${p.options[cur.votes[x.id]]}"`)
          .join(', ')
        await core.generateFor(convId, c.id, {
          mode: 'spontaneous',
          direction: `About the poll "${p.question}": you voted for "${p.options[cur.votes[c.id]]}" (${why[c.id] || 'your reasons'}).${summary ? ` ${summary}.` : ''} Say it in character, and argue for it a little.`,
          keep: true,
          noBanter: true,
        })
      }
    } catch {
      /* a poll without their votes still works */
    }
  }

  // ----- inside jokes -----
  async function maybeInsideJokes(convId, { force = false } = {}) {
    const conv = core.findConversation(convId)
    if (!conv || conv.characterIds.length < 2 || !hasUsableModel(s())) return null
    const n = said(convId, 9999).length
    if (!force && n - (conv.jokesSeen ?? 0) < JOKES_EVERY) return null
    return once(`jokes:${convId}`, async () => {
      try {
        const out = await completeOnce(
          s(),
          'You spot running jokes in a group chat. Reply with JSON only.',
          `Here's a group chat. What running jokes, nicknames, callbacks or shared bits has this group built up? Keep the ones listed below that still apply, add any new ones. Short, specific, at most 8. If there are none, return an empty list.
${(conv.jokes ?? []).length ? `Known so far:\n${conv.jokes.map((j) => `- ${j.text}`).join('\n')}\n` : ''}
Chat:
${lines(convId, 60)}

Return {"jokes":["…"]}`,
          400,
          { temperature: 0.4, maxAttempts: 3, tier: 'fast', validate: validJson((j) => Array.isArray(j.jokes)) },
        )
        const jokes = json(out)
          .jokes.map((t) => clip(String(t).trim(), 140))
          .filter(Boolean)
          .slice(0, 8)
          .map((text) => conv.jokes?.find((j) => j.text === text) ?? { text, at: Date.now() })
        await core.patchConversation(convId, { jokes, jokesSeen: n })
        return jokes
      } catch {
        return null
      }
    })
  }
  async function removeJoke(convId, text) {
    const conv = core.findConversation(convId)
    if (conv) await core.patchConversation(convId, { jokes: (conv.jokes ?? []).filter((j) => j.text !== text) })
  }

  // ----- world book -----
  const worldBook = () => (s().worldBook ?? []).filter((e) => e.on !== false && (e.text ?? '').trim())
  function worldFor(convId) {
    const book = worldBook()
    if (!book.length) return []
    const conv = core.findConversation(convId)
    const hay = [
      lines(convId, 10),
      ...(conv?.characterIds ?? []).map((id) => {
        const c = core.findCharacter(id)
        return `${c?.name ?? ''} ${c?.description ?? ''}`
      }),
    ]
      .join('\n')
      .toLowerCase()
    const hit = (k) => {
      const key = k.trim().toLowerCase()
      return key.length > 1 && new RegExp(`(^|[^\\p{L}])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(hay)
    }
    const picked = book.filter((e) => e.always || (e.keys ?? []).some(hit))
    let budget = 3500
    const out = []
    for (const e of picked) {
      const t = `${e.title ? `${e.title}: ` : ''}${e.text.trim()}`
      if (t.length > budget) break
      budget -= t.length
      out.push(t)
    }
    return out
  }
  async function saveWorldBook(entries) {
    await core.updateSettings({ worldBook: entries.map((e) => ({ ...e, id: e.id ?? makeId('wb'), keys: (e.keys ?? []).map((k) => k.trim()).filter(Boolean) })) })
  }

  // ----- what the character knows -----
  function castExtras(convId, characterId) {
    const conv = core.findConversation(convId)
    const c = characterId ? core.findCharacter(characterId) : null
    if (!conv || !c) return []
    const out = []
    const user = core.userNameFor(convId)
    const real = isRealPerson(c)
    const life = s().castLife !== false
    if (life && (c.cast ?? []).length)
      out.push(
        `People in your life (keep their names and roles consistent; mention them the way a real person would):\n${c.cast
          .map((p) => `- ${p.name}, your ${p.role}${p.note ? `: ${p.note}` : ''}${p.news && Date.now() - (p.newsAt ?? 0) < 6 * DAY ? `. Latest: ${p.news}` : ''}`)
          .join('\n')}`,
      )
    if (life && !real) out.push(`If you mention someone in your life by name for the first time (family, a friend, a coworker), add [[PERSON: their name | who they are to you]] once.`)
    const links = linksOf(characterId).filter((l) => !conv.characterIds.includes(l.with) || conv.characterIds.length > 1)
    if (links.length)
      out.push(
        `People you know who also text ${user}:\n${links
          .map((l) => {
            const o = core.findCharacter(l.with)
            const oc = core.mainConvOf?.(o.id)
            const recent = oc ? said(oc.id, 4).filter((m) => Date.now() - m.createdAt < 3 * DAY) : []
            return `- ${o.name}, your ${linkKind(l.kind).one}${l.note ? ` (${l.note})` : ''}.${recent.length ? ` Lately ${o.name.split(' ')[0]} and ${user} talked about: ${recent.map((m) => `"${clip(stripHiddenTags(messageText(m)), 90)}"`).join(' / ')}` : ''}`
          })
          .join('\n')}\nMention them now and then, pass on news, and react as their ${links.length === 1 ? linkKind(links[0].kind).one : 'friend'} would if ${user} brings them up.`,
      )
    if (conv.characterIds.length > 1) {
      out.push(`This is a group chat. Talk to the others too, not only to ${user}: answer them by first name, tease them, take sides, have little side conversations. To ask everyone something, you can start a poll: [[POLL: question | option | option | option]]. Rarely.`)
      if (conv.jokes?.length) out.push(`Running jokes in this group (call back to them now and then; never explain them):\n${conv.jokes.map((j) => `- ${j.text}`).join('\n')}`)
    }
    if (conv.cameo && conv.characterIds.includes(conv.cameo.id)) {
      if (conv.cameo.id === characterId) out.push(`You only dropped into this chat for a scene${conv.cameo.scene ? ` (${conv.cameo.scene})` : ''}; you'll leave soon.`)
      else out.push(`${core.findCharacter(conv.cameo.id)?.name ?? 'Someone'} dropped into your chat with ${user} for a bit.`)
    }
    const world = worldFor(convId)
    if (world.length) out.push(`World book: shared facts everyone here knows. Use them when relevant; never recite them:\n${world.map((w) => `- ${w}`).join('\n')}`)
    return out
  }

  async function castAfterReply(convId) {
    const conv = core.findConversation(convId)
    if (!conv) return
    if (conv.cameo && !conv.characterIds.includes(conv.cameo.id)) await core.patchConversation(convId, { cameo: undefined })
    else if (conv.cameo && said(convId, 9999).length - (conv.cameo.start ?? 0) >= CAMEO_STAY) return sendOff(convId)
    maybeInsideJokes(convId).catch(() => null)
  }
  // Weekly news from someone in a fictional character's life.
  const lastTick = useRef(Date.now())
  async function castTick() {
    const now = Date.now()
    if (now - lastTick.current < 5 * 60_000 || s().castLife === false || !hasUsableModel(s()) || document.visibilityState !== 'visible') return
    lastTick.current = now
    for (const c of core.charactersRef.current) {
      if (c.blocked || isRealPerson(c) || !(c.cast ?? []).length) continue
      const conv = core.mainConvOf?.(c.id)
      if (!conv || now - (conv.updatedAt ?? 0) > 10 * DAY) continue
      if (!c.castNewsAt) {
        await core.patchCharacter(c.id, { castNewsAt: now })
        continue
      }
      if (now - c.castNewsAt > 5 * DAY) {
        // Success or not, the next try is days away.
        await core.patchCharacter(c.id, { castNewsAt: now })
        await castNews(c.id)
        return
      }
    }
  }

  return {
    fillCast,
    saveCast,
    notePeople,
    castNews,
    linkCharacters,
    unlinkCharacters,
    linksOf,
    peekOf,
    peekChat,
    bringIn,
    sendOff,
    createPoll,
    votePoll,
    castVotes,
    maybeInsideJokes,
    removeJoke,
    worldFor,
    saveWorldBook,
    castExtras,
    castAfterReply,
    castTick,
  }
}
