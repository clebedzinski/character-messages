// Characters' lives and the story around them: relationship meter and labels,
// how characters change over time, personas in prompts, scene cards, the
// narrator, "Previously on…", chapters, scenarios, dates and the story map.
// useLife() runs inside the app store and gets the store's helpers as `core`.
import { useRef } from 'react'
import { completeOnce, stripHiddenTags, messageText, clip, makeId, hasUsableModel, getDb, isRealPerson, keepsNonSexual } from './main.js'
import { makeImage, imageRecordSrc, genWith } from './images.js'
import { useSocial } from './social.js'
import { useTableGames, tableGameStart, TABLE_IDS, OPENERS as TABLE_OPENERS } from './tablegames.js'
import { CHAT_GAMES, gameTitle, gamePrompt, tttResult, tttMove, loadChess, chessMove, triviaPrompt, parseTrivia, quizPrompt, truthsPrompt, parseTruths, mysteryPrompt, parseMystery, pickWord, pictionaryMatch } from './chatgames.js'

// ---------- relationship meter ----------
export const DEFAULT_BOND = { closeness: 30, trust: 35, tension: 10 }
const LEVELS = [
  [0, 'Strangers'],
  [20, 'Acquaintances'],
  [40, 'Friends'],
  [60, 'Close'],
  [80, 'Inseparable'],
]
export function bondLevel(b) {
  const c = b?.closeness ?? DEFAULT_BOND.closeness
  return [...LEVELS].reverse().find(([min]) => c >= min)?.[1] ?? 'Strangers'
}
// What a deeper (or rockier) bond changes about how they act.
export function bondUnlocks(b) {
  const v = { ...DEFAULT_BOND, ...(b ?? {}) }
  return [
    [v.closeness >= 40, '💬', 'Texts you first more often'],
    [v.closeness >= 60, '🫶', 'Pet names and inside jokes'],
    [v.closeness >= 80, '💌', 'Says what they really feel'],
    [v.trust >= 60, '🔐', 'Opens up about their past and fears'],
    [v.tension >= 60, '⚡', 'On edge until you talk it out'],
  ].map(([on, icon, label]) => ({ on, icon, label }))
}

export const LABELS = [
  ['', 'No label'],
  ['friend', 'Friend'],
  ['best', 'Best friend'],
  ['crush', 'Crush'],
  ['partner', 'Partner'],
  ['married', 'Married'],
  ['rival', 'Rival'],
  ['ex', 'Ex'],
  ['family', 'Family'],
  ['coworker', 'Coworker'],
]
const LABEL_PROMPTS = {
  friend: (u) => `${u} is your friend.`,
  best: (u) => `${u} is your best friend: you tell each other everything.`,
  crush: (u) => `There is a crush between you and ${u}: flirting, nerves, feelings not fully said out loud.`,
  partner: (u) => `You and ${u} are together as a couple.`,
  married: (u) => `You and ${u} are married.`,
  rival: (u) => `${u} is your rival: competitive, teasing, secretly respectful.`,
  ex: (u) => `${u} is your ex: shared history, unresolved feelings, careful boundaries.`,
  family: (u) => `${u} is family to you.`,
  coworker: (u) => `${u} is your coworker.`,
}

// Romantic labels a real person who hasn't agreed to romance doesn't act on.
const ROMANTIC = new Set(['crush', 'partner', 'married', 'ex'])
export function labelLine(label, userName, platonic) {
  if (!label || !LABEL_PROMPTS[label]) return null
  if (platonic && ROMANTIC.has(label)) return `${userName} is someone you care about; keep things friendly and platonic.`
  return LABEL_PROMPTS[label](userName)
}
function bondPrompt(b, label, userName, platonic) {
  const v = { ...DEFAULT_BOND, ...(b ?? {}) }
  const lines = [
    `Your relationship with ${userName} right now: ${bondLevel(v).toLowerCase()} (closeness ${Math.round(v.closeness)}/100, trust ${Math.round(v.trust)}/100, tension ${Math.round(v.tension)}/100).`,
  ]
  const l = labelLine(label, userName, platonic)
  if (l) lines.push(l)
  if (v.closeness < 20) lines.push('You are still a little guarded and polite with them.')
  else if (v.closeness >= 80) lines.push(platonic ? 'You are a devoted friend and say what you really think.' : 'You are deeply attached and say what you really feel.')
  else if (v.closeness >= 60) lines.push(platonic ? 'You are close friends: inside jokes come naturally.' : 'You are affectionate: inside jokes and pet names come naturally.')
  else if (v.closeness >= 40) lines.push('You are warm and familiar with them.')
  if (v.trust >= 60) lines.push('You trust them enough to open up about your past and fears.')
  else if (v.trust < 25) lines.push('You hold things back; trust has to be earned.')
  if (v.tension >= 60) lines.push('Something is unresolved between you: you are prickly or distant until it is talked out.')
  else if (v.tension >= 35) lines.push('There is a bit of friction between you lately.')
  lines.push('Let this show naturally; never mention numbers.')
  return lines.join(' ')
}

// ---------- scene tags ----------
export function extractStoryTags(raw) {
  let scene = null
  const text = String(raw ?? '').replace(/\[\[\s*SCENE\s*:\s*([^\]]*?)\s*\]\]/gi, (_, v) => {
    const [place, time, desc] = String(v).split('|').map((s) => s.trim())
    if (place && !scene) scene = { place, time: time ?? '', desc: desc ?? '' }
    return ''
  })
  return { text, scene }
}

// ---------- scenarios ----------
export const SCENARIOS = [
  { id: 'elevator', icon: '🛗', title: 'Stuck in an elevator', where: 'in_person', place: 'A stalled office elevator', time: 'Late evening', scene: 'Flickering light, the hum of a dead motor, two strangers too close together.', setup: 'You are both stuck in an elevator between floors. Help is at least an hour away.' },
  { id: 'blind-date', icon: '🕯️', title: 'Blind date', where: 'in_person', place: 'A candlelit wine bar', time: '8 PM', scene: 'Low jazz, a corner table for two, one empty chair about to be filled.', setup: 'A friend set you two up on a blind date. Neither of you has seen the other before.' },
  { id: 'heist', icon: '💎', title: 'The heist', where: 'in_person', place: 'A van outside a museum gala', time: 'Midnight', scene: 'Blueprints on a laptop, earpieces, a diamond on the third floor.', setup: 'You are partners in a heist tonight. The plan is good. The plan is about to go wrong.' },
  { id: 'road-trip', icon: '🚗', title: 'Road trip', where: 'in_person', place: 'A highway through the desert', time: 'Golden hour', scene: 'Windows down, a bad playlist, a gas station on the horizon.', setup: 'You are on a road trip together with no real plan and a full tank.' },
  { id: 'haunted', icon: '🏚️', title: 'Haunted house', where: 'in_person', place: 'An abandoned manor', time: '3 AM', scene: 'Dust, moonlight through broken shutters, a door that just closed on its own.', setup: 'You dared each other to spend the night in the local haunted house.' },
  { id: 'snowed-in', icon: '❄️', title: 'Snowed in', where: 'in_person', place: 'A mountain cabin', time: 'Night', scene: 'A crackling fire, one blanket, snow piled against the windows.', setup: 'A blizzard has snowed you in together for the weekend.' },
  { id: 'fake-dating', icon: '💍', title: 'Fake dating', where: 'texting', place: '', time: '', scene: '', setup: 'You agreed to pretend to be a couple at a family wedding next weekend. The rules are being negotiated over text.' },
  { id: 'enemies', icon: '⚔️', title: 'Forced to team up', where: 'in_person', place: 'A locked escape room', time: 'Saturday afternoon', scene: 'Puzzles on every wall, a countdown clock, zero patience.', setup: 'You cannot stand each other, and now you have to work together to get out.' },
  { id: 'masquerade', icon: '🎭', title: 'Masquerade ball', where: 'in_person', place: 'A grand ballroom', time: 'Midnight', scene: 'Chandeliers, a string quartet, masks hiding every face.', setup: 'Two masked strangers meet at a masquerade ball. No names allowed.' },
  { id: 'time-loop', icon: '🔁', title: 'Time loop', where: 'texting', place: '', time: '', scene: '', setup: 'One of you is living the same day over and over. Today is loop number 47.' },
  { id: 'shipwrecked', icon: '🏝️', title: 'Shipwrecked', where: 'in_person', place: 'A tiny island', time: 'Sunrise', scene: 'White sand, wreckage on the shore, one coconut between two people.', setup: 'Your boat went down. You washed up on the same tiny island.' },
  { id: 'blackout', icon: '🔦', title: 'Power outage', where: 'texting', place: '', time: '', scene: '', setup: 'The whole city just lost power. Phones are at 14% battery.' },
  { id: 'meet-cute', icon: '☕', title: 'Coffee shop meet-cute', where: 'in_person', place: 'A busy corner café', time: 'Morning rush', scene: 'Steam, chalkboard menus, two cups with the wrong names on them.', setup: "The barista mixed up your orders. You have each other's coffee." },
  { id: 'murder-mystery', icon: '🔍', title: 'Dinner party mystery', where: 'in_person', place: 'A country house dining room', time: '9 PM', scene: 'Candles, eight guests, one empty chair where the host should be.', setup: 'The host of a dinner party has vanished. Everyone is a suspect, including you two.' },
  { id: 'space', icon: '🚀', title: 'Space station', where: 'in_person', place: 'An orbital research station', time: 'Ship night', scene: 'Earth through the window, warning lights blinking amber.', setup: 'You are the last two crew members awake on a space station when the alarms start.' },
  { id: 'plus-one', icon: '💒', title: 'Wedding plus-one', where: 'in_person', place: 'A vineyard wedding reception', time: 'Sunset', scene: 'Fairy lights, an open bar, a table of nosy relatives.', setup: "You are each other's plus-one at a wedding where you don't know anyone else." },
]

export const DATE_PLACES = [
  ['🍸', 'A rooftop bar'],
  ['🧺', 'A picnic in the park'],
  ['🕹️', 'The arcade'],
  ['🖼️', 'An art museum'],
  ['🌅', 'The beach at sunset'],
  ['🍝', 'A tiny Italian restaurant'],
  ['🎳', 'Bowling'],
  ['🌌', 'Stargazing out of town'],
  ['🎬', 'The movies'],
  ['🍜', 'A night market'],
  ['⛸️', 'Ice skating'],
  ['🎤', 'Karaoke'],
]

// ---------- story map ----------
const key = (m) => `${m.createdAt}|${m.sender}|${m.versions?.[0]?.text ?? ''}`
function sameMembers(a, b) {
  return a.length === b.length && a.every((x) => b.includes(x))
}
// Every saved history with the same people, arranged as a tree: a branch's
// parent is the older history it shares the longest beginning with.
export function familyTree(conv, conversations, messages) {
  const fam = conversations.filter((c) => sameMembers(c.characterIds, conv.characterIds))
  const byConv = new Map(fam.map((c) => [c.id, messages.filter((m) => m.conversationId === c.id).sort((a, b) => a.createdAt - b.createdAt)]))
  const nodes = fam
    .map((c) => ({ conv: c, msgs: byConv.get(c.id), started: c.createdAt ?? byConv.get(c.id)[0]?.createdAt ?? c.updatedAt, children: [], parent: null, forkAt: 0 }))
    .sort((a, b) => a.started - b.started)
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    let best = null
    let len = 0
    for (let j = 0; j < nodes.length; j++) {
      if (j === i || nodes[j].started > n.started) continue
      const o = nodes[j]
      let k = 0
      while (k < n.msgs.length && k < o.msgs.length && key(n.msgs[k]) === key(o.msgs[k])) k++
      if (k > len || (k === len && k > 0 && o.started < (best?.started ?? Infinity))) {
        best = o
        len = k
      }
    }
    if (best && len > 0) {
      n.parent = best
      n.forkAt = len
      best.children.push(n)
    }
  }
  return nodes.filter((n) => !n.parent)
}

// ---------- the hook ----------
export function useLife(core) {
  const busy = useRef(new Set())
  const s = () => core.settingsRef.current
  const once = async (key, fn) => {
    if (busy.current.has(key)) return null
    busy.current.add(key)
    try {
      return await fn()
    } finally {
      busy.current.delete(key)
    }
  }
  const chatContext = (convId, n = 30) => {
    const user = core.userNameFor(convId)
    return core
      .conversationMessages(convId)
      .filter((m) => m.sender !== 'sensory')
      .slice(-n)
      .map((m) => {
        const who = m.sender === 'user' ? user : m.sender === 'system' ? 'Story' : core.findCharacter(m.characterId)?.name ?? 'Someone'
        return `${who}: ${clip(stripHiddenTags(messageText(m)), 400)}`
      })
      .join('\n')
  }
  const json = (out) => JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
  const jsonWith = (keys) => (v) => {
    try {
      const j = json(v)
      return keys.every((k) => j[k] !== undefined && j[k] !== '')
    } catch {
      return false
    }
  }
  async function systemLine(convId, text, extra = {}, at = Date.now()) {
    const m = { id: makeId('m'), conversationId: convId, sender: 'system', versions: [{ text, createdAt: at }], versionIndex: 0, createdAt: at, ...extra }
    await core.putMessage(m, false)
    return m
  }
  async function saveImage(record) {
    await (await getDb()).put('images', record)
    core.setImages([...core.imagesRef.current, { ...record, src: imageRecordSrc(record) }])
    core.rememberGenerated?.(record)?.catch?.(() => null)
    return record
  }

  const social = useSocial(core, { saveImage, bumpBond, s, once, json })

  // ----- bonds -----
  function bondOf(convId, characterId) {
    return { ...DEFAULT_BOND, ...(core.findConversation(convId)?.bonds?.[characterId] ?? {}) }
  }
  // The main one-to-one chat with someone, for their contact card.
  function mainConvOf(characterId) {
    return core.conversationsRef.current
      .filter((c) => c.characterIds.length === 1 && c.characterIds[0] === characterId)
      .sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || b.updatedAt - a.updatedAt)[0]
  }
  async function bumpBond(convId, characterId, d, why) {
    const conv = core.findConversation(convId)
    if (!conv) return
    const cur = bondOf(convId, characterId)
    const clamp = (x) => Math.max(0, Math.min(100, x))
    const next = {
      closeness: clamp(cur.closeness + (d.closeness ?? 0)),
      trust: clamp(cur.trust + (d.trust ?? 0)),
      tension: clamp(cur.tension + (d.tension ?? 0)),
      log: [...(cur.log ?? []), { at: Date.now(), d, why }].slice(-30),
    }
    const before = bondLevel(cur)
    await core.putConversation({ ...core.findConversation(convId), bonds: { ...(conv.bonds ?? {}), [characterId]: next } })
    const after = bondLevel(next)
    if (after !== before && LEVELS.findIndex(([, n]) => n === after) > LEVELS.findIndex(([, n]) => n === before)) {
      const c = core.findCharacter(characterId)
      core.showToast(`💞 You and ${c?.name.split(' ')[0] ?? 'them'} are now ${after.toLowerCase()}`, 4000)
    }
  }
  async function maybeBond(convId, characterId) {
    if (s().relationships === false || !hasUsableModel(s())) return
    const conv = core.findConversation(convId)
    const c = core.findCharacter(characterId)
    if (!conv || !c) return
    const n = core.conversationMessages(convId).length
    if (n - (conv.bondAt?.[characterId] ?? 0) < 6) return
    await once(`bond:${convId}:${characterId}`, async () => {
      await core.patchConversation(convId, { bondAt: { ...(conv.bondAt ?? {}), [characterId]: n } })
      const user = core.userNameFor(convId)
      const cur = bondOf(convId, characterId)
      try {
        const out = await completeOnce(
          s(),
          `You track the relationship between ${c.name} and ${user} in an ongoing roleplay. Reply with JSON only.`,
          `Current: closeness ${Math.round(cur.closeness)}, trust ${Math.round(cur.trust)}, tension ${Math.round(cur.tension)} (each 0 to 100).\n\nRecent conversation:\n${chatContext(convId, 14)}\n\nHow did these last messages change things, from ${c.name}'s side? Return {"closeness":-5..5,"trust":-5..5,"tension":-5..5,"why":"under 10 words"}. Small numbers for ordinary chat, bigger only for real moments. 0 when nothing changed.`,
          160,
          { temperature: 0.2, validate: jsonWith(['closeness']), maxAttempts: 3, priority: 'low' },
        )
        const j = json(out)
        const num = (x) => Math.max(-6, Math.min(6, Number(x) || 0))
        const d = { closeness: num(j.closeness), trust: num(j.trust), tension: num(j.tension) }
        if (d.closeness || d.trust || d.tension) await bumpBond(convId, characterId, d, String(j.why ?? '').slice(0, 80))
      } catch {
        /* the meter is a nicety */
      }
    })
  }
  async function setLabel(characterId, label) {
    await core.patchCharacter(characterId, { label })
  }

  // ----- characters who change -----
  function messagesWith(characterId) {
    return core.messagesRef.current.filter((m) => m.characterId === characterId).length
  }
  async function maybeGrow(convId, characterId, { force = false } = {}) {
    const c = core.findCharacter(characterId)
    if (!c || c.grows === false || !hasUsableModel(s())) return
    const n = messagesWith(characterId)
    if (!force && n - (c.growthAt ?? 0) < (s().growthEvery ?? 50)) return
    await once(`grow:${characterId}`, async () => {
      await core.patchCharacter(characterId, { growthAt: n })
      const user = core.userNameFor(convId)
      try {
        const out = await completeOnce(
          s(),
          `You keep track of how ${c.name}, a character in an ongoing roleplay with ${user}, changes over time because of what happens between them. Reply with the notes only.`,
          [
            `${c.name}'s original persona:\n${clip(c.persona ?? c.description ?? '', 1500)}`,
            c.growth ? `How they have changed so far:\n${c.growth}` : `They have not changed yet.`,
            `Recent conversation:\n${chatContext(convId, 40)}`,
            `Write updated notes, 3 to 6 short sentences, on how ${c.name} has changed: their feelings toward ${user}, things they learned, new habits, how they talk now, anything that shifted. Keep their core identity. If nothing meaningful changed, reply only UNCHANGED.`,
          ].join('\n\n'),
          400,
          { temperature: 0.5, maxAttempts: 3, priority: 'low' },
        )
        const text = stripHiddenTags(out).trim()
        if (!text || /^UNCHANGED\b/i.test(text)) return
        const fresh = core.findCharacter(characterId)
        await core.patchCharacter(characterId, {
          growth: text,
          growthHistory: [...(fresh.growthHistory ?? []), { id: makeId('g'), at: Date.now(), text }].slice(-20),
        })
        if (!force) core.showToast(`🌱 ${c.name.split(' ')[0]} has grown a little`, 3500)
      } catch (err) {
        if (force) core.fail(err)
      }
    })
  }
  async function rollbackGrowth(characterId, historyId) {
    const c = core.findCharacter(characterId)
    if (!c) return
    if (!historyId) {
      await core.patchCharacter(characterId, { growth: '', growthHistory: [...(c.growthHistory ?? []), { id: makeId('g'), at: Date.now(), text: '', rollback: true }] })
      core.showToast(`${c.name.split(' ')[0]} is back to their original self`)
      return
    }
    const h = c.growthHistory?.find((x) => x.id === historyId)
    if (!h) return
    await core.patchCharacter(characterId, { growth: h.text, growthHistory: [...c.growthHistory, { id: makeId('g'), at: Date.now(), text: h.text, rollback: true }] })
    core.showToast('Rolled back')
  }

  // ----- what goes into every reply prompt -----
  function promptExtras(convId, characterId) {
    const out = []
    const conv = core.findConversation(convId)
    const c = characterId ? core.findCharacter(characterId) : null
    const user = core.userNameFor(convId)
    const persona = core.personaFor(convId)
    if (persona?.about?.trim()) out.push(`About ${user}, the human you are talking to: ${persona.about.trim()}`)
    if (conv?.scenario?.setup) out.push(`The setup of this story: ${conv.scenario.setup}`)
    const platonic = c ? keepsNonSexual(c) : false
    if (c && s().relationships !== false && conv?.characterIds.length === 1) out.push(bondPrompt(conv.bonds?.[c.id], c.label, user, platonic))
    else if (c?.label) {
      const l = labelLine(c.label, user, platonic)
      if (l) out.push(l)
    }
    if (c?.growth && c.grows !== false) out.push(`How you have changed through your time with ${user} (this is who you are now, build on it):\n${c.growth}`)
    if (conv?.activeDate && c)
      out.push(
        `You are on a date with ${user} at ${conv.activeDate.place} right now, in person. Make it feel real: the setting, small gestures, food or drinks, little moments between you. Once in a while you may share a photo of the moment (the view, the food, something you noticed).`,
      )
    const game = conv?.chatGame
    if (game && (game.status !== 'over' || (game.kind === 'mystery' && Date.now() - (game.endedAt ?? 0) < 180000)) && c) {
      if (game.characterId === c.id) {
        const g = gamePrompt(game, user, c.name, platonic)
        if (g) out.push(g)
      } else out.push(`${user} is playing ${gameTitle(game.kind).toLowerCase()} with ${core.findCharacter(game.characterId)?.name ?? 'someone'} right now.`)
    }
    if (s().sceneCards !== false)
      out.push(`When the story moves to a new place, or time jumps ahead, start your message with [[SCENE: place | time of day | one vivid line about how it looks]]. Only for real changes of scene, never while just texting from the same spot.`)
    return out
  }

  // ----- scene cards -----
  async function paintScene(messageId) {
    const m = core.findMessage(messageId)
    const sc = m?.scene
    if (!sc) return
    await core.updateMessage(messageId, (x) => ({ ...x, scene: { ...x.scene, status: 'painting' } }))
    try {
      const prompt = `Photorealistic cinematic wide establishing shot of ${sc.place}${sc.time ? `, ${sc.time}` : ''}. ${sc.desc ?? ''} A real camera photograph, atmospheric natural light, rich detail, film still. No people, no text.`
      const r = await makeImage(s(), prompt, 0, { shape: 'landscape' })
      if (r.demo) throw new Error('No image service answered')
      const rec = await saveImage({
        id: makeId('img'),
        conversationId: m.conversationId,
        messageId,
        kind: 'scene',
        prompt,
        blob: r.blob,
        dataUrl: r.blob ? undefined : r.url,
        createdAt: Date.now(),
        provider: `🎬 ${r.provider}`,
        gen: genWith(r, { brief: 'A scene card for a change of place or time.', from: `Built by the app from the scene the story moved to:\nPlace: ${sc.place}\nTime: ${sc.time || '(not given)'}\nHow it looks: ${sc.desc || '(not given)'}` }),
      })
      await core.updateMessage(messageId, (x) => ({ ...x, scene: { ...x.scene, status: 'ready', imageId: rec.id } }))
    } catch {
      await core.updateMessage(messageId, (x) => ({ ...x, scene: { ...x.scene, status: 'failed' } }))
    }
  }
  async function addScene(convId, scene, at = Date.now()) {
    const m = await systemLine(convId, `Scene: ${scene.place}${scene.time ? `, ${scene.time}` : ''}. ${scene.desc ?? ''}`.trim(), { scene: { ...scene, status: s().scenePictures === false ? 'off' : 'painting' } }, at)
    if (s().scenePictures !== false) paintScene(m.id)
    return m
  }

  // ----- narrator -----
  async function narrate(convId) {
    const conv = core.findConversation(convId)
    if (!conv?.narrator || !hasUsableModel(s())) return
    await once(`narrate:${convId}`, async () => {
      const user = core.userNameFor(convId)
      try {
        const out = await completeOnce(
          s(),
          `You are the narrator of an interactive story told through messages between ${user} and ${conv.characterIds.map((id) => core.findCharacter(id)?.name).filter(Boolean).join(', ')}. Reply with the narration only.`,
          `Story so far:\n${chatContext(convId, 12)}\n\nIn one or two sentences of vivid third-person present tense, narrate what is happening right now: the setting, body language, the atmosphere between them. Never decide ${user}'s actions or words, and never quote dialogue.`,
          160,
          { temperature: 0.8, maxAttempts: 3, priority: 'low' },
        )
        const text = stripHiddenTags(out).replace(/^narrator:\s*/i, '').trim()
        if (text) await systemLine(convId, text, { narration: true })
      } catch {
        /* narration is optional */
      }
    })
  }
  async function toggleNarrator(convId) {
    const conv = core.findConversation(convId)
    if (!conv) return
    await core.patchConversation(convId, { narrator: !conv.narrator })
    core.showToast(conv.narrator ? 'Narrator off' : 'Narrator on: the scene is described between texts')
  }

  // ----- Previously on… -----
  async function recapFor(convId) {
    const conv = core.findConversation(convId)
    const msgs = core.conversationMessages(convId).filter((m) => m.sender !== 'system' && m.sender !== 'sensory')
    const last = msgs.at(-1)
    if (!conv || !last || msgs.length < 8 || !hasUsableModel(s())) return null
    if (conv.recap?.forId === last.id) return conv.recap
    return once(`recap:${convId}`, async () => {
      const user = core.userNameFor(convId)
      const chapters = (conv.chapters ?? []).map((ch) => `Chapter ${ch.n}, ${ch.title}: ${ch.summary}`).join('\n')
      const out = await completeOnce(
        s(),
        'You write "Previously on…" recaps for an ongoing story told in text messages. Reply with the recap only.',
        `${chapters ? `Earlier chapters:\n${chapters}\n\n` : ''}Most recent messages:\n${chatContext(convId, 30)}\n\nWrite a recap in 2 or 3 short sentences, present tense, addressing ${user} as "you", like the opening of a TV episode. End on exactly where things were left.`,
        220,
        { temperature: 0.6, maxAttempts: 3, priority: 'low' },
      )
      const recap = { forId: last.id, text: stripHiddenTags(out).replace(/^previously on[^:]*:\s*/i, '').trim(), at: Date.now() }
      await core.patchConversation(convId, { recap })
      return recap
    })
  }
  async function dismissRecap(convId) {
    const conv = core.findConversation(convId)
    if (conv?.recap) await core.patchConversation(convId, { recap: { ...conv.recap, dismissed: true } })
  }

  // ----- chapters -----
  async function makeChapter(convId, slice) {
    const conv = core.findConversation(convId)
    if (!conv || !slice.length) return
    const n = (conv.chapters?.length ?? 0) + 1
    const user = core.userNameFor(convId)
    const who = (m) => (m.sender === 'user' ? user : core.findCharacter(m.characterId)?.name ?? 'Someone')
    const out = await completeOnce(
      s(),
      'You turn a stretch of a story told in text messages into a book chapter. Reply with JSON only.',
      `Chapter ${n} covers these messages:\n${slice.map((m) => `${who(m)}: ${clip(stripHiddenTags(messageText(m)), 300)}`).join('\n')}\n\nReturn {"title":"2 to 5 evocative words","summary":"2 or 3 sentences, past tense","cover":"a visual description of the chapter's defining moment or place for an illustrator, no names"}`,
      400,
      { temperature: 0.6, validate: jsonWith(['title', 'summary']), maxAttempts: 3, priority: 'low' },
    )
    const j = json(out)
    const chapter = {
      id: makeId('ch'),
      n,
      startId: slice[0].id,
      endId: slice.at(-1).id,
      title: String(j.title ?? `Chapter ${n}`).replace(/^["']|["']$/g, '').slice(0, 60),
      summary: String(j.summary ?? '').slice(0, 600),
      cover: String(j.cover ?? '').slice(0, 400),
      status: 'painting',
      at: Date.now(),
    }
    await core.patchConversation(convId, { chapters: [...(core.findConversation(convId).chapters ?? []), chapter] })
    core.noteEvent?.('chapter')
    paintChapter(convId, chapter.id)
    return chapter
  }
  async function paintChapter(convId, chapterId) {
    const ch = core.findConversation(convId)?.chapters?.find((x) => x.id === chapterId)
    if (!ch) return
    const set = async (patch) => {
      const conv = core.findConversation(convId)
      await core.patchConversation(convId, { chapters: conv.chapters.map((x) => (x.id === chapterId ? { ...x, ...patch } : x)) })
    }
    await set({ status: 'painting' })
    try {
      const prompt = `Book chapter cover photo: ${ch.cover || ch.title}. A photorealistic cinematic photograph, real camera, natural light, rich color, no text. Not an illustration or painting.`
      const r = await makeImage(s(), prompt, 0, { shape: 'landscape' })
      if (r.demo) throw new Error('No image service answered')
      const rec = await saveImage({
        id: makeId('img'),
        conversationId: convId,
        kind: 'chapter',
        prompt,
        blob: r.blob,
        dataUrl: r.blob ? undefined : r.url,
        createdAt: Date.now(),
        provider: `📖 ${r.provider}`,
        gen: genWith(r, { brief: `The illustration for the chapter "${ch.title}".`, from: `Built by the app from the chapter's ${ch.cover ? 'cover idea' : 'title'}: ${ch.cover || ch.title}` }),
      })
      await set({ status: 'ready', imageId: rec.id })
    } catch {
      await set({ status: 'failed' })
    }
  }
  function unchaptered(convId) {
    const conv = core.findConversation(convId)
    const msgs = core.conversationMessages(convId).filter((m) => m.sender !== 'system' && m.sender !== 'sensory')
    const lastEnd = conv?.chapters?.at(-1)?.endId
    const fromId = lastEnd ?? conv?.chapterFrom
    const from = fromId ? msgs.findIndex((m) => m.id === fromId) + (lastEnd ? 1 : 0) : 0
    return msgs.slice(Math.max(0, from))
  }
  async function maybeChapter(convId) {
    if (s().chapters === false || !hasUsableModel(s())) return
    const size = s().chapterSize ?? 40
    const conv = core.findConversation(convId)
    let rest = unchaptered(convId)
    // A long chat from before chapters existed: chapters start from here on,
    // instead of one catch-up chapter (and cover) after every reply.
    if (!conv?.chapters?.length && !conv?.chapterFrom && rest.length > size * 2) {
      await core.patchConversation(convId, { chapterFrom: rest.at(-1).id })
      return
    }
    if (rest.length < size) return
    await once(`chapter:${convId}`, () => makeChapter(convId, rest.slice(0, size)).catch(() => null))
  }
  async function chapterNow(convId) {
    // At most the last 200 messages, so the request stays a sensible size.
    const rest = unchaptered(convId).slice(-200)
    if (rest.length < 4) return core.showToast('Not enough new messages for a chapter yet')
    await once(`chapter:${convId}`, async () => {
      try {
        const ch = await makeChapter(convId, rest)
        if (ch) core.showToast(`📖 Chapter ${ch.n}: ${ch.title}`)
      } catch (err) {
        core.fail(err)
      }
    })
  }

  // ----- after every character reply -----
  function afterReply(convId, characterId) {
    const g = core.findConversation(convId)?.chatGame
    if (g?.kind === 'twenty' && g.status === 'playing' && g.thinker === 'you' && g.characterId === characterId) {
      const last = core.conversationMessages(convId).filter((m) => m.characterId === characterId).at(-1)
      if (last && stripHiddenTags(messageText(last)).includes('?')) setGame(convId, { asked: (g.asked ?? 0) + 1 })
    }
    if (g?.kind === 'pictionary' && g.status === 'playing' && g.drawer === 'you' && g.phase === 'guessing' && g.characterId === characterId) pictionaryHeard(convId)
    maybeBond(convId, characterId)
    maybeGrow(convId, characterId)
    maybeChapter(convId)
    if (core.findConversation(convId)?.narrator) narrate(convId)
  }
  // Your gifts warm things up right away.
  async function onUserSend(convId, extra, body = '') {
    const conv = core.findConversation(convId)
    const g = conv?.chatGame
    if (g?.kind === 'twenty' && g.status === 'playing' && g.thinker === 'them' && body.includes('?')) setGame(convId, { asked: (g.asked ?? 0) + 1 })
    // Pictionary: your texts are guesses while they're the one drawing.
    if (g?.kind === 'pictionary' && g.status === 'playing' && g.drawer === 'them' && g.phase === 'guessing' && body && !extra?.doodle) {
      if (pictionaryMatch(body, g.word)) await pictionaryPoint(convId, 'you')
      else await setGame(convId, { tries: (g.tries ?? 0) + 1 })
    }
    if (!conv || conv.characterIds.length !== 1) return
    if (extra?.gift) bumpBond(convId, conv.characterIds[0], { closeness: 3, trust: 1 }, `You gave them ${extra.gift.name.toLowerCase()}`)
  }

  // ----- scenarios -----
  async function startScenario(baseConvId, scenario) {
    const base = core.findConversation(baseConvId)
    if (!base) return
    let sc = scenario
    if (scenario.custom) {
      try {
        const out = await completeOnce(
          s(),
          'You set up roleplay scenarios. Reply with JSON only.',
          `Scenario idea: ${scenario.setup}\n\nReturn {"title":"2 to 4 words","where":"in_person or texting","place":"where it starts (empty if texting)","time":"time of day (empty if texting)","scene":"one vivid visual line (empty if texting)"}`,
          250,
          { temperature: 0.5, validate: jsonWith(['title']), maxAttempts: 3 },
        )
        sc = { ...json(out), setup: scenario.setup, icon: '✨', id: 'custom' }
      } catch {
        sc = { id: 'custom', icon: '✨', title: 'A new story', where: 'in_person', place: '', time: '', scene: '', setup: scenario.setup }
      }
    }
    const now = Date.now()
    const conv = {
      id: makeId('c'),
      title: sc.title,
      characterIds: [...base.characterIds],
      createdAt: now,
      updatedAt: now,
      unread: 0,
      preview: '',
      theme: base.theme,
      personaId: base.personaId,
      scenario: { id: sc.id, title: sc.title, setup: sc.setup, icon: sc.icon },
      situation: Object.fromEntries(base.characterIds.map((id) => [id, sc.where === 'texting' ? 'texting' : 'in_person'])),
      bonds: base.bonds,
    }
    await core.putConversation(conv)
    await systemLine(conv.id, `${sc.icon ?? '🎬'} ${sc.title}: ${sc.setup}`, { scenarioCard: true }, now)
    if (sc.place) await addScene(conv.id, { place: sc.place, time: sc.time, desc: sc.scene }, now + 1)
    core.go({ name: 'chat', id: conv.id, tab: 'chat' })
    core.noteEvent?.('scenario')
    const first = base.characterIds.find((id) => !core.findCharacter(id)?.blocked)
    if (first)
      await core.generateFor(conv.id, first, {
        mode: 'spontaneous',
        direction: `This is the very start of the scenario. Open the scene in character: react to the situation, set the mood, and give ${core.userNameFor(conv.id)} something to answer.`,
        keep: true,
        noBanter: true,
      })
  }

  // ----- dates -----
  async function planDate(convId, characterId, { place, at }) {
    const conv = core.findConversation(convId)
    if (!conv) return
    const date = { id: makeId('date'), characterId, place, at }
    const when = new Date(at)
    if (at <= Date.now() + 60_000) return startDate(convId, date)
    await core.patchConversation(convId, { dates: [...(conv.dates ?? []), date] })
    const label = when.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
    await systemLine(convId, `📅 Date planned: ${place} · ${label}`, { datePlan: date.id })
    const user = core.userNameFor(convId)
    await core.generateFor(convId, characterId, {
      mode: 'reply',
      direction: `${user} just asked you on a date: ${place}, ${label}. React in character: say yes in your own way (or tease first), maybe what you'll wear or look forward to. The date itself has not started yet.`,
      keep: true,
    })
  }
  async function cancelDate(convId, dateId) {
    const conv = core.findConversation(convId)
    if (conv) await core.patchConversation(convId, { dates: (conv.dates ?? []).filter((d) => d.id !== dateId) })
  }
  async function startDate(convId, date) {
    const conv = core.findConversation(convId)
    const c = core.findCharacter(date.characterId)
    if (!conv || !c) return
    const now = Date.now()
    await core.patchConversation(convId, { dates: (conv.dates ?? []).filter((d) => d.id !== date.id), activeDate: { id: date.id, place: date.place, characterId: c.id, startedAt: now } })
    await core.setSituation(convId, c.id, 'in_person')
    const time = new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    await addScene(convId, { place: date.place.replace(/^(a|an|the)\s+/i, (w) => w[0].toUpperCase() + w.slice(1)), time, desc: `A date with ${c.name.split(' ')[0]}.` }, now)
    await systemLine(convId, `💘 Your date with ${c.name.split(' ')[0]} begins`, { dateStart: true }, now + 1)
    const msg = await core.generateFor(convId, c.id, {
      mode: 'spontaneous',
      direction: `Your date with ${core.userNameFor(convId)} at ${date.place} is starting right now, in person. Arrive and open the scene: what you notice, how you feel seeing them, the first thing you say.`,
      keep: true,
      noBanter: true,
    })
    if (msg && core.currentChatId() !== convId) await core.announce(convId, c.id, msg)
  }
  async function endDate(convId) {
    const conv = core.findConversation(convId)
    const d = conv?.activeDate
    if (!d) return
    const c = core.findCharacter(d.characterId)
    await core.patchConversation(convId, { activeDate: undefined })
    await systemLine(convId, `💘 The date at ${d.place} is over`, { dateEnd: true })
    await bumpBond(convId, d.characterId, { closeness: 6, trust: 2, tension: -3 }, `A date at ${d.place.toLowerCase()}`)
    core.noteEvent?.('first-date')
    if (c)
      await core.generateFor(convId, c.id, {
        mode: 'reply',
        direction: `The date at ${d.place} is ending. Say goodnight in character: how it went for you, what you'll remember, a hint about next time.`,
        keep: true,
      })
  }

  // ----- games in the chat -----
  const sleep = (ms) => new Promise((r) => window.setTimeout(r, ms))
  async function setGame(convId, patch) {
    const conv = core.findConversation(convId)
    if (!conv?.chatGame) return
    await core.patchConversation(convId, { chatGame: { ...conv.chatGame, ...patch } })
  }
  async function gameTalk(convId, characterId, direction) {
    if (busy.current.has(`talk:${convId}`)) return
    await once(`talk:${convId}`, () => core.generateFor(convId, characterId, { mode: 'spontaneous', direction, keep: true, noBanter: true }))
  }
  const OPENERS = {
    truth: (u) => `You and ${u} just started a game of truth or dare. Open it in character, a little daring, and ask ${u}: truth or dare?`,
    twentyThem: (u, g) => `You just picked your secret thing for 20 questions ("${g.secret}"). Tell ${u} you've got something in mind and they can start asking. Do NOT reveal or hint at it.`,
    twentyYou: (u) => `${u} is thinking of something for 20 questions. Say you're ready and ask your first yes-or-no question.`,
    trivia: (u) => `You're about to play trivia against ${u}. One short text of playful trash talk.`,
    ttt: (u) => `You're about to play tic-tac-toe with ${u} (they're X and go first). One short playful text.`,
    chess: (u) => `You're about to play chess with ${u} (they have white, you have black). One short confident text.`,
    quiz: (u, g) => (g.about === 'you' ? `${u} is about to quiz you on how well you know them. One short text: confident or nervous, in character.` : `${u} is about to take a quiz on how well they know you. One short teasing text.`),
    pictionary: (u) => `You and ${u} just started pictionary: four rounds, taking turns drawing a secret word. ${u} draws first. One short, playful text while they draw (don't guess yet).`,
    never: (u) => `You and ${u} just started never have I ever, five fingers each. Say one short line to kick it off, then your first "Never have I ever…". If you've done it yourself, say so and add [[FINGER]].`,
  }
  async function startChatGame(convId, kind, characterId, opts = {}) {
    const conv = core.findConversation(convId)
    const c = core.findCharacter(characterId)
    if (!conv || !c) return
    const user = core.userNameFor(convId)
    let game = { id: makeId('game'), kind, characterId, status: 'playing', startedAt: Date.now() }
    if (kind === 'ttt') game = { ...game, board: Array(9).fill(null), turn: 'X', round: 1, you: 0, them: 0 }
    if (kind === 'chess') game = { ...game, fen: new (await loadChess())().fen(), moves: [] }
    if (kind === 'trivia') game = { ...game, status: 'loading', topic: opts.topic ?? '', questions: [], i: 0, you: 0, them: 0 }
    if (kind === 'quiz') game = { ...game, status: 'loading', about: opts.about === 'you' ? 'you' : 'them', questions: [], i: 0, score: 0 }
    if (kind === 'never') game = { ...game, fingers: 5, theirs: 5 }
    if (kind === 'truths') game = { ...game, status: 'loading', turn: 'them', round: 1, you: 0, them: 0 }
    if (kind === 'mystery') game = { ...game, status: 'loading', flavor: opts.flavor ?? 'cozy', clues: [], guesses: [] }
    if (TABLE_IDS.includes(kind)) game = { ...game, ...tableGameStart(kind) }
    if (kind === 'pictionary') {
      const word = pickWord()
      game = { ...game, round: 1, rounds: 4, drawer: 'you', word, used: [word], phase: 'drawing', tries: 0, you: 0, them: 0 }
    }
    if (kind === 'twenty') {
      game = { ...game, thinker: opts.thinker === 'you' ? 'you' : 'them', asked: 0 }
      if (game.thinker === 'them') {
        const fallback = ['a lighthouse', 'a penguin', 'pizza', 'the Eiffel Tower', 'a guitar', 'an umbrella', 'a volcano', 'a rubber duck']
        try {
          const out = await completeOnce(s(), 'You pick secret answers for a game of 20 questions. Reply with the thing only.', `Pick one thing ${c.name} might think of for 20 questions: a well-known object, animal, food, place or famous fictional character. Something fun but guessable. Reply with just the thing, 1 to 4 words.`, 30, { temperature: 1, maxAttempts: 2 })
          game.secret = stripHiddenTags(out).replace(/["'.]/g, '').trim().slice(0, 40) || fallback[Math.floor(Math.random() * fallback.length)]
        } catch {
          game.secret = fallback[Math.floor(Math.random() * fallback.length)]
        }
      }
    }
    await core.patchConversation(convId, { chatGame: game })
    const g = CHAT_GAMES.find((x) => x.id === kind)
    const startLine = kind === 'quiz' ? (game.about === 'you' ? `💯 Quiz time: how well does ${c.name.split(' ')[0]} know you?` : `💯 Quiz time: how well do you know ${c.name.split(' ')[0]}?`) : `${g?.icon ?? '🎲'} You started ${gameTitle(kind).toLowerCase()} with ${c.name.split(' ')[0]}`
    await systemLine(convId, startLine, { gameLine: true })
    core.noteEvent?.('chat-game')
    if (kind === 'trivia') loadTrivia(convId)
    if (kind === 'quiz') loadQuiz(convId)
    if (kind === 'truths') loadTruths(convId)
    if (kind === 'mystery') loadMystery(convId)
    if (TABLE_IDS.includes(kind)) table.tableAfterStart(convId, kind)
    const open = kind === 'twenty' ? OPENERS[game.thinker === 'them' ? 'twentyThem' : 'twentyYou'] : OPENERS[kind] ?? TABLE_OPENERS[kind]
    if (open) gameTalk(convId, characterId, open(user, game))
  }
  async function loadTrivia(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'trivia') return
    await setGame(convId, { status: 'loading' })
    try {
      const out = await completeOnce(s(), 'You write trivia questions. Reply with JSON only.', triviaPrompt(g.topic), 900, {
        temperature: 0.8,
        validate: (v) => {
          try {
            return parseTrivia(v).length >= 3
          } catch {
            return false
          }
        },
        maxAttempts: 4,
      })
      await setGame(convId, { status: 'playing', questions: parseTrivia(out), i: 0, picked: null })
    } catch (err) {
      await setGame(convId, { status: 'failed' })
      core.fail(err)
    }
  }
  async function triviaAnswer(convId, pick) {
    const g = core.findConversation(convId)?.chatGame
    const q = g?.questions?.[g.i]
    if (!q || g.picked || g.status !== 'playing') return
    const wrong = q.options.map((_, i) => i).filter((i) => i !== q.answer)
    const theirs = Math.random() < 0.6 ? q.answer : wrong[Math.floor(Math.random() * wrong.length)]
    const you = (g.you ?? 0) + Number(pick === q.answer)
    const them = (g.them ?? 0) + Number(theirs === q.answer)
    await setGame(convId, { picked: { you: pick, them: theirs }, you, them })
    const user = core.userNameFor(convId)
    const last = g.i >= g.questions.length - 1
    if (!last && (pick === q.answer) !== (theirs === q.answer))
      gameTalk(
        convId,
        g.characterId,
        pick === q.answer
          ? `Trivia: ${user} got "${q.q}" right (${q.options[q.answer]}) and you didn't (you said ${q.options[theirs]}). React in one short text: impressed or salty.`
          : `Trivia: you got "${q.q}" right (${q.options[q.answer]}) and ${user} didn't. One short text of playful trash talk.`,
      )
  }
  async function triviaNext(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'trivia') return
    if (g.i + 1 < g.questions.length) return setGame(convId, { i: g.i + 1, picked: null })
    await finishGame(convId, g.you > g.them ? 'you' : g.them > g.you ? 'them' : 'draw', `${g.you}–${g.them}`)
  }
  // ----- how well do you know me -----
  function notesFor(convId, c, aboutThem) {
    const mem = core.memoryText?.(convId, c.id) ?? {}
    if (!aboutThem) return [...(mem.userAll ?? []), ...(mem.userChat ?? []), ...(mem.global ?? [])].slice(-40)
    return [...(mem.selfAll ?? []), ...(mem.selfChat ?? []), ...(mem.selfLooks ?? []), ...(keepsNonSexual(c) ? [] : mem.selfBody ?? [])].slice(-40)
  }
  async function loadQuiz(convId) {
    const g = core.findConversation(convId)?.chatGame
    const c = g && core.findCharacter(g.characterId)
    if (!g || g.kind !== 'quiz' || !c) return
    await setGame(convId, { status: 'loading', why: '' })
    const aboutThem = g.about !== 'you'
    const user = core.userNameFor(convId)
    const notes = notesFor(convId, c, aboutThem)
    const prompt = quizPrompt({
      aboutThem,
      name: c.name,
      user,
      description: aboutThem ? clip(c.description ?? '', 900) : '',
      notes,
      chat: clip(chatContext(convId, 40), 6000),
      invent: aboutThem && !isRealPerson(c),
      platonic: keepsNonSexual(c),
    })
    try {
      const out = await completeOnce(s(), 'You write quiz questions. Reply with JSON only.', prompt, 900, {
        temperature: 0.7,
        maxAttempts: 4,
        validate: (v) => {
          try {
            return parseTrivia(v).length >= 2
          } catch {
            return false
          }
        },
      })
      await setGame(convId, { status: 'playing', questions: parseTrivia(out).slice(0, 5), i: 0, picked: null, score: 0 })
    } catch (err) {
      await setGame(convId, { status: 'failed', why: notes.length < 2 ? (aboutThem ? `There isn't much known about ${c.name.split(' ')[0]} yet. Chat a little more first.` : `${c.name.split(' ')[0]} doesn't know much about you yet. Chat a little more first.`) : '' })
      if (notes.length >= 2) core.fail(err)
    }
  }
  // You answer (quiz about them), or reveal what they answered (quiz about you).
  async function quizAnswer(convId, pick) {
    const g = core.findConversation(convId)?.chatGame
    const q = g?.questions?.[g.i]
    if (!q || g.picked || g.status !== 'playing' || g.kind !== 'quiz') return
    let chosen = pick
    if (g.about === 'you') {
      const bond = bondOf(convId, g.characterId)
      const p = Math.min(0.92, 0.45 + (bond?.closeness ?? 30) / 200)
      const wrong = q.options.map((_, i) => i).filter((i) => i !== q.answer)
      chosen = Math.random() < p ? q.answer : wrong[Math.floor(Math.random() * wrong.length)]
    }
    const right = chosen === q.answer
    await setGame(convId, { picked: { at: chosen }, score: (g.score ?? 0) + Number(right) })
    const user = core.userNameFor(convId)
    const last = g.i >= g.questions.length - 1
    if (!last && Math.random() < 0.5)
      gameTalk(
        convId,
        g.characterId,
        g.about === 'you'
          ? right
            ? `Quiz about ${user}: you knew "${q.q}" (${q.options[q.answer]}). One short smug text.`
            : `Quiz about ${user}: you got "${q.q}" wrong; you said ${q.options[chosen]}, it's ${q.options[q.answer]}. One short text: embarrassed, defensive or curious.`
          : right
            ? `${user} knew "${q.q}" about you (${q.options[q.answer]}). One short text.`
            : `${user} got "${q.q}" about you wrong (they said ${q.options[chosen]}, it's ${q.options[q.answer]}). One short teasing or mock-offended text.`,
      )
  }
  async function quizNext(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'quiz') return
    if (g.i + 1 < g.questions.length) return setGame(convId, { i: g.i + 1, picked: null })
    const c = core.findCharacter(g.characterId)
    const first = c?.name.split(' ')[0] ?? 'They'
    const user = core.userNameFor(convId)
    const of = g.questions.length
    const score = g.score ?? 0
    await setGame(convId, { status: 'over', result: score / of >= 0.6 ? 'you' : 'them', detail: `${score}/${of}` })
    const conv = core.findConversation(convId)
    const entry = { about: g.about, score, of, at: Date.now(), characterId: g.characterId }
    await core.patchConversation(convId, { quizScores: [...(conv?.quizScores ?? []), entry].slice(-20) })
    await systemLine(convId, g.about === 'you' ? `💯 ${first} got ${score}/${of} about you` : `💯 You got ${score}/${of} about ${first}`, { gameLine: true })
    if (conv?.characterIds.length === 1) bumpBond(convId, g.characterId, { closeness: score / of >= 0.6 ? 3 : 1 }, 'Took a quiz about each other')
    gameTalk(
      convId,
      g.characterId,
      g.about === 'you'
        ? `You scored ${score} out of ${of} on ${user}'s "how well do you know me" quiz. React in character${score / of >= 0.8 ? ', proud' : score / of < 0.5 ? ', a little embarrassed, and ask them to tell you more about themselves' : ''}.`
        : `${user} scored ${score} out of ${of} on your "how well do you know me" quiz. React in character${score / of >= 0.8 ? ': touched they know you so well' : score / of < 0.5 ? ': tease them for it, then tell them one thing they missed' : ''}.`,
    )
  }

  // ----- never have I ever -----
  async function neverAnswer(convId, have) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'never' || g.status !== 'playing') return
    const fingers = Math.max(0, (g.fingers ?? 5) - Number(have))
    await setGame(convId, { fingers })
    await core.send(convId, have ? `🙋 I have${fingers ? '' : '… and that was my last finger'}` : '😇 Never!')
    if (!fingers) await finishGame(convId, 'them', 'you ran out of fingers', { quiet: true })
  }
  async function neverFinger(convId, characterId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'never' || g.status !== 'playing' || g.characterId !== characterId) return
    const theirs = Math.max(0, (g.theirs ?? 5) - 1)
    await setGame(convId, { theirs })
    if (!theirs) await finishGame(convId, 'you', `${core.findCharacter(characterId)?.name.split(' ')[0] ?? 'they'} ran out of fingers`, { quiet: true })
  }

  // ----- two truths and a lie -----
  async function loadTruths(convId) {
    const g = core.findConversation(convId)?.chatGame
    const c = g && core.findCharacter(g.characterId)
    if (!g || g.kind !== 'truths' || !c) return
    await setGame(convId, { status: 'loading', turn: 'them', statements: null, guess: null })
    const notes = notesFor(convId, c, true)
    const real = isRealPerson(c)
    try {
      const out = await completeOnce(s(), 'You write rounds of two truths and a lie. Reply with JSON only.', truthsPrompt({ name: c.name, description: clip(c.description ?? '', 900), notes, invent: !real, platonic: keepsNonSexual(c), used: (g.used ?? []).slice(-12) }), 400, {
        temperature: 0.9,
        maxAttempts: 4,
        validate: (v) => {
          try {
            return !!parseTruths(v)
          } catch {
            return false
          }
        },
      })
      const round = parseTruths(out)
      await setGame(convId, { status: 'playing', ...round, used: [...(g.used ?? []), ...round.statements].slice(-24) })
      const user = core.userNameFor(convId)
      gameTalk(
        convId,
        g.characterId,
        `Two truths and a lie with ${user}, your turn. Send your three statements in one text, numbered, exactly these and in this order: 1) ${round.statements[0]} 2) ${round.statements[1]} 3) ${round.statements[2]}. Add a short playful line, and ask which one is the lie. Don't hint.`,
      )
    } catch (err) {
      await setGame(convId, { status: 'failed', why: real && notes.length < 2 ? `There isn't much known about ${c.name.split(' ')[0]} yet. Chat a little more first.` : '' })
      if (!(real && notes.length < 2)) core.fail(err)
    }
  }
  async function truthsGuess(convId, i) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'truths' || g.turn !== 'them' || g.guess != null || g.status !== 'playing') return
    const right = i === g.lie
    await setGame(convId, { guess: i, you: (g.you ?? 0) + Number(right), them: (g.them ?? 0) + Number(!right) })
    // Their answer comes with the reply; the game prompt tells them how the guess went.
    await core.send(convId, `I think number ${i + 1} is the lie`)
  }
  async function truthsYourTurn(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'truths') return
    await setGame(convId, { turn: 'you', statements: null, guess: null, scored: false })
    window.dispatchEvent(new CustomEvent('composer-fill', { detail: { convId, text: 'My turn! Two truths and a lie:\n1) \n2) \n3) ' } }))
  }
  async function truthsScore(convId, fooled) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'truths' || g.turn !== 'you' || g.scored) return
    await setGame(convId, { scored: true, fooled, you: (g.you ?? 0) + Number(fooled), them: (g.them ?? 0) + Number(!fooled) })
    await core.send(convId, fooled ? 'Nope! Fooled you 😏' : 'Ugh, you got it 😤')
  }
  async function truthsNext(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'truths') return
    await setGame(convId, { round: (g.round ?? 1) + 1 })
    await loadTruths(convId)
  }

  // ----- mystery -----
  async function loadMystery(convId) {
    const g = core.findConversation(convId)?.chatGame
    const c = g && core.findCharacter(g.characterId)
    if (!g || g.kind !== 'mystery' || !c) return
    await setGame(convId, { status: 'loading', why: '' })
    const user = core.userNameFor(convId)
    try {
      const out = await completeOnce(
        s(),
        'You design small, fair mysteries for a texting game. Reply with JSON only.',
        mysteryPrompt({ name: c.name, user, description: clip(c.description ?? '', 700), flavor: g.flavor, real: isRealPerson(c), platonic: keepsNonSexual(c), place: c.place?.label }),
        900,
        {
          temperature: 1,
          maxAttempts: 4,
          validate: (v) => {
            try {
              return !!parseMystery(v)
            } catch {
              return false
            }
          },
        },
      )
      const m = parseMystery(out)
      await setGame(convId, { status: 'playing', ...m, clues: [], guesses: [] })
      gameTalk(
        convId,
        g.characterId,
        `You're starting a mystery game with ${user}, called "${m.title}". Text them the setup in your own voice: ${m.setup}${m.suspects.length ? ` Mention the suspects: ${m.suspects.join('; ')}.` : ''} Invite them to ask you anything. Don't give a clue yet, and never the answer.`,
      )
    } catch (err) {
      await setGame(convId, { status: 'failed' })
      core.fail(err)
    }
  }
  async function mysteryClue(convId, characterId, text) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'mystery' || g.status !== 'playing' || g.characterId !== characterId) return
    const clues = g.clues ?? []
    if (clues.some((x) => x.text.toLowerCase() === text.toLowerCase())) return
    const plan = (g.plan ?? []).find((p) => !clues.some((x) => x.plan === p)) ?? null
    await setGame(convId, { clues: [...clues, { text: clip(text, 160), at: Date.now(), plan }] })
  }
  async function endMystery(convId, result, detail) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'mystery' || g.status === 'over') return null
    await setGame(convId, { status: 'over', result, detail, endedAt: Date.now(), judging: false })
    await systemLine(convId, result === 'you' ? `🔎 You solved “${g.title}”${detail ? ` (${detail})` : ''}` : `🔎 The answer to “${g.title}”: ${g.solution}`, { gameLine: true })
    if (result === 'you') core.noteEvent?.('game-win')
    if (core.findConversation(convId)?.characterIds.length === 1) bumpBond(convId, g.characterId, { closeness: 2 }, 'Solved a mystery together')
    return g
  }
  async function mysteryGuess(convId, guess) {
    const g = core.findConversation(convId)?.chatGame
    const text = String(guess ?? '').trim()
    if (!g || g.kind !== 'mystery' || g.status !== 'playing' || g.judging || !text) return null
    await setGame(convId, { judging: true })
    const user = core.userNameFor(convId)
    let verdict = 'wrong'
    let why = ''
    try {
      const out = await completeOnce(
        s(),
        'You judge guesses in a mystery game. Reply with JSON only.',
        `The mystery: "${g.title}". ${g.setup}
The true answer: ${g.solution}
${user}'s guess: "${text}"
Is the guess right (it gets the key point: who or what, and roughly how or why), close (part of it), or wrong? Be fair, not picky about wording.
Return {"verdict":"right"|"close"|"wrong","why":"a few words"}`,
        200,
        {
          temperature: 0,
          maxAttempts: 3,
          tier: 'fast',
          validate: (v) => {
            try {
              return ['right', 'close', 'wrong'].includes(JSON.parse(v.slice(v.indexOf('{'), v.lastIndexOf('}') + 1)).verdict)
            } catch {
              return false
            }
          },
        },
      )
      const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
      verdict = j.verdict
      why = clip(String(j.why ?? ''), 140)
    } catch (err) {
      await setGame(convId, { judging: false })
      core.fail(err)
      return null
    }
    const guesses = [...(g.guesses ?? []), { text: clip(text, 200), verdict, why, at: Date.now() }]
    await setGame(convId, { guesses, judging: false })
    if (verdict === 'right') {
      const n = (g.clues ?? []).length
      await endMystery(convId, 'you', `${n} clue${n === 1 ? '' : 's'}, ${guesses.length} guess${guesses.length === 1 ? '' : 'es'}`)
      await core.send(convId, `🔎 My answer: ${text}`)
    } else await core.send(convId, `🔎 My guess: ${text}`)
    return verdict
  }
  async function mysteryGiveUp(convId) {
    const g = await endMystery(convId, 'them', 'you gave up')
    if (!g) return
    gameTalk(convId, g.characterId, `${core.userNameFor(convId)} gave up on your mystery "${g.title}". Reveal the answer (${g.solution}) in your own words and walk them through how the clues fit together.`)
  }

  async function tttPlay(convId, cell) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'ttt' || g.turn !== 'X' || g.board[cell] || g.roundOver || g.status !== 'playing') return
    const board = [...g.board]
    board[cell] = 'X'
    const r = tttResult(board)
    await setGame(convId, { board, turn: r ? 'X' : 'O' })
    if (r) return endTttRound(convId, r)
    await sleep(450 + Math.random() * 500)
    await tttTheirMove(convId)
  }
  async function tttTheirMove(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'ttt') return
    const board = [...g.board]
    const i = tttMove(board, 0.72)
    if (i < 0) return
    board[i] = 'O'
    const r = tttResult(board)
    await setGame(convId, { board, turn: 'X' })
    if (r) await endTttRound(convId, r)
  }
  async function endTttRound(convId, r) {
    const g = core.findConversation(convId)?.chatGame
    if (!g) return
    const you = (g.you ?? 0) + Number(r.who === 'X')
    const them = (g.them ?? 0) + Number(r.who === 'O')
    await setGame(convId, { roundOver: r, you, them })
    const user = core.userNameFor(convId)
    gameTalk(
      convId,
      g.characterId,
      r.who === 'X'
        ? `${user} just beat you at tic-tac-toe (rounds: ${user} ${you}, you ${them}). React in one short text: a sore loser, a rematch demand, or grudging respect.`
        : r.who === 'O'
          ? `You just beat ${user} at tic-tac-toe (rounds: ${user} ${you}, you ${them}). One short text of playful gloating.`
          : `Tic-tac-toe round with ${user} ended in a draw. One short text.`,
    )
  }
  async function tttNextRound(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'ttt') return
    const round = (g.round ?? 1) + 1
    const theyStart = round % 2 === 0
    await setGame(convId, { board: Array(9).fill(null), roundOver: null, round, turn: theyStart ? 'O' : 'X' })
    if (theyStart) {
      await sleep(500)
      await tttTheirMove(convId)
    }
  }
  const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' }
  async function chessPlay(convId, from, to) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'chess' || g.status !== 'playing' || g.thinking) return false
    const Chess = await loadChess()
    const chess = new Chess(g.fen)
    if (chess.turn() !== 'w') return false
    let mine
    try {
      mine = chess.move({ from, to, promotion: 'q' })
    } catch {
      return false
    }
    const moves = [...(g.moves ?? []), mine.san]
    await setGame(convId, { fen: chess.fen(), moves, last: { from, to }, thinking: !chess.isGameOver() })
    if (chess.isGameOver()) return endChess(convId, chess), true
    await sleep(350)
    const theirs = await chessMove(chess.fen(), 0.6)
    if (!core.findConversation(convId)?.chatGame || core.findConversation(convId).chatGame.id !== g.id) return true
    chess.move({ from: theirs.from, to: theirs.to, promotion: theirs.promotion })
    const all = [...moves, theirs.san]
    await setGame(convId, { fen: chess.fen(), moves: all, last: { from: theirs.from, to: theirs.to }, thinking: false })
    if (chess.isGameOver()) return endChess(convId, chess), true
    const user = core.userNameFor(convId)
    const big = (p) => p && p !== 'p'
    const say = big(mine.captured)
      ? `In your chess game, ${user} just took your ${PIECE_NAMES[mine.captured]} (${mine.san}). You answered ${theirs.san}. React in one short text, in character.`
      : big(theirs.captured)
        ? `In your chess game, you just took ${user}'s ${PIECE_NAMES[theirs.captured]} with ${theirs.san}. One short text of trash talk.`
        : chess.inCheck()
          ? `You just put ${user} in check with ${theirs.san}. One short smug text.`
          : all.length % 16 === 0
            ? `You're ${all.length / 2} moves into a chess game with ${user}. One short text about how it's going.`
            : null
    if (say) gameTalk(convId, g.characterId, say)
    return true
  }
  async function endChess(convId, chess) {
    const result = chess.isCheckmate() ? (chess.turn() === 'b' ? 'you' : 'them') : 'draw'
    await finishGame(convId, result, chess.isCheckmate() ? 'checkmate' : chess.isStalemate() ? 'stalemate' : 'draw')
  }
  async function finishGame(convId, result, detail = '', { quiet = false } = {}) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.status === 'over') return
    const c = core.findCharacter(g.characterId)
    const first = c?.name.split(' ')[0] ?? 'They'
    const user = core.userNameFor(convId)
    await setGame(convId, { status: 'over', result, detail, thinking: false })
    const title = gameTitle(g.kind).toLowerCase()
    await systemLine(convId, result === 'you' ? `🏆 You won ${title}${detail ? ` (${detail})` : ''}` : result === 'them' ? `🏁 ${first} won ${title}${detail ? ` (${detail})` : ''}` : `🤝 ${gameTitle(g.kind)} ended in a draw${detail && detail !== 'draw' ? ` (${detail})` : ''}`, { gameLine: true })
    if (result === 'you') core.noteEvent?.('game-win')
    if (core.findConversation(convId)?.characterIds.length === 1) bumpBond(convId, g.characterId, { closeness: 2, tension: -1 }, `Played ${title} together`)
    if (quiet) return
    gameTalk(
      convId,
      g.characterId,
      result === 'you'
        ? `${user} just won your game of ${title}${detail ? ` (${detail})` : ''}. React in character: a sore loser, a rematch demand, or real respect.`
        : result === 'them'
          ? `You just won your game of ${title} against ${user}${detail ? ` (${detail})` : ''}. Gloat a little, in character, and be a good sport.`
          : `Your game of ${title} with ${user} ended in a draw. One short text.`,
    )
  }
  const table = useTableGames({ core, s, setGame, gameTalk, finishGame, systemLine, sleep })
  // Quit (counts as a loss in chess) or close a finished game.
  async function endChatGame(convId, { resign = false } = {}) {
    const g = core.findConversation(convId)?.chatGame
    if (!g) return
    if (g.status === 'playing' && resign && (g.kind === 'chess' || g.kind === 'ttt' || g.kind === 'trivia')) return finishGame(convId, 'them', g.kind === 'chess' ? 'you resigned' : 'you quit')
    if (resign && g.status === 'playing' && g.kind === 'mystery') return mysteryGiveUp(convId)
    if (resign && g.status !== 'over' && TABLE_IDS.includes(g.kind)) return table.tableResign(convId, g)
    if (resign && g.status === 'playing' && g.kind === 'pictionary') return finishGame(convId, g.you > g.them ? 'you' : g.them > g.you ? 'them' : 'draw', `${g.you ?? 0}–${g.them ?? 0}`)
    if (resign && g.status !== 'over' && g.kind === 'truths' && (g.you || g.them)) return finishGame(convId, g.you > g.them ? 'you' : g.them > g.you ? 'them' : 'draw', `${g.you ?? 0}–${g.them ?? 0}`)
    if (resign && g.status === 'playing' && g.kind === 'never') {
      const d = (g.fingers ?? 5) - (g.theirs ?? 5)
      return finishGame(convId, d > 0 ? 'you' : d < 0 ? 'them' : 'draw', `fingers: you ${g.fingers ?? 5}, ${core.findCharacter(g.characterId)?.name.split(' ')[0] ?? 'them'} ${g.theirs ?? 5}`)
    }
    if (g.status === 'playing' && g.kind === 'twenty' && g.thinker === 'them') {
      await setGame(convId, { status: 'over', result: 'them', detail: 'gave up' })
      await systemLine(convId, `❓ It was ${g.secret}`, { gameLine: true })
    }
    await core.patchConversation(convId, { chatGame: undefined })
  }
  async function twentyGuessed(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (g?.kind === 'twenty') await finishGame(convId, g.thinker === 'you' ? 'them' : 'you', `${g.asked ?? 0} questions`)
  }

  // ----- pictionary -----
  // Odd rounds you draw (on the pad in the game panel) and they guess from
  // the picture; even rounds they doodle a secret word and you guess by text.
  const DRAW_LINES = ['Guess what this is 🎨', 'ok guess 👀', 'my masterpiece. go on, guess', 'what is it? 😏', 'drew this just for you. guess!']
  async function pictionaryRound(convId, round) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'pictionary' || g.status !== 'playing') return
    if (round > (g.rounds ?? 4)) return finishGame(convId, g.you > g.them ? 'you' : g.them > g.you ? 'them' : 'draw', `${g.you ?? 0}–${g.them ?? 0}`)
    const drawer = round % 2 === 1 ? 'you' : 'them'
    const word = pickWord(g.used ?? [])
    await setGame(convId, { round, drawer, word, used: [...(g.used ?? []), word], phase: drawer === 'you' ? 'drawing' : 'sketching', tries: 0, askedAt: undefined, drawingId: undefined })
    if (drawer === 'them') await theyDraw(convId)
  }
  async function theyDraw(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'pictionary') return
    const at = Date.now()
    const id = makeId('m')
    await core.putMessage({
      id,
      conversationId: convId,
      sender: 'character',
      characterId: g.characterId,
      versions: [{ text: DRAW_LINES[Math.floor(Math.random() * DRAW_LINES.length)], createdAt: at, doodle: { subject: g.word, status: 'drawing', secret: true } }],
      versionIndex: 0,
      createdAt: at,
    })
    await setGame(convId, { phase: 'guessing', drawingId: id, askedAt: at })
    await core.drawDoodle?.(id, 0)
  }
  // You finished your drawing: it goes into the chat and they guess.
  async function pictionarySend(convId, url) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'pictionary' || g.drawer !== 'you' || g.status !== 'playing') return
    await setGame(convId, { phase: 'guessing', askedAt: Date.now(), tries: 0 })
    await core.send(convId, '', url, undefined, { doodle: true })
  }
  async function pictionaryHeard(convId) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.phase !== 'guessing') return
    const said = core
      .conversationMessages(convId)
      .filter((m) => m.characterId === g.characterId && m.createdAt >= (g.askedAt ?? 0))
      .map((m) => messageText(m))
    if (!said.length) return
    if (said.some((t) => pictionaryMatch(t, g.word))) return pictionaryPoint(convId, 'them')
    await setGame(convId, { tries: (g.tries ?? 0) + 1, askedAt: Date.now() })
  }
  // by: who guessed it ('you', 'them'), or 'none' when it was given away.
  async function pictionaryPoint(convId, by) {
    const g = core.findConversation(convId)?.chatGame
    if (!g || g.kind !== 'pictionary' || g.status !== 'playing' || g.phase === 'between') return
    const first = core.findCharacter(g.characterId)?.name.split(' ')[0] ?? 'They'
    const patch = by === 'you' ? { you: (g.you ?? 0) + 1 } : by === 'them' ? { them: (g.them ?? 0) + 1 } : {}
    await setGame(convId, { ...patch, phase: 'between', last: { by, word: g.word, at: Date.now() } })
    await systemLine(convId, by === 'you' ? `🎯 You guessed it: ${g.word}` : by === 'them' ? `🎨 ${first} guessed it: ${g.word}` : `🎨 It was ${g.word}`, { gameLine: true })
    window.setTimeout(() => pictionaryRound(convId, (g.round ?? 1) + 1), by === 'you' ? 2500 : 1500)
  }

  // ----- swipes from the story map -----
  async function setVersion(messageId, index) {
    await core.updateMessage(messageId, (m) => (index >= 0 && index < m.versions.length ? { ...m, versionIndex: index } : null), true)
  }

  // Due dates start on their own; called from the store's clock.
  async function tick() {
    const now = Date.now()
    for (const conv of [...core.conversationsRef.current]) for (const d of (conv.dates ?? []).filter((x) => x.at <= now)) await startDate(conv.id, d)
    social.socialTick().catch(() => null)
  }

  return {
    ...social,
    bondOf,
    mainConvOf,
    bumpBond,
    maybeBond,
    setLabel,
    maybeGrow,
    rollbackGrowth,
    promptExtras,
    addScene,
    paintScene,
    narrate,
    toggleNarrator,
    recapFor,
    dismissRecap,
    maybeChapter,
    chapterNow,
    paintChapter,
    afterReply,
    onUserSend,
    startScenario,
    planDate,
    cancelDate,
    startDate,
    endDate,
    setVersion,
    tick,
    startChatGame,
    loadTrivia,
    triviaAnswer,
    triviaNext,
    loadQuiz,
    quizAnswer,
    quizNext,
    neverAnswer,
    neverFinger,
    loadTruths,
    truthsGuess,
    truthsYourTurn,
    truthsScore,
    truthsNext,
    loadMystery,
    mysteryClue,
    mysteryGuess,
    mysteryGiveUp,
    tttPlay,
    ...table,
    tttNextRound,
    chessPlay,
    finishChatGame: finishGame,
    endChatGame,
    twentyGuessed,
    pictionarySend,
    pictionaryPoint,
    pictionaryRound,
    isReal: isRealPerson,
  }
}
