// Their lives (Batch 7a): a private diary about their days with you, things
// that happen to them over the weeks, secrets that come out as you get closer,
// what they're listening to, the notes app on their phone, and what they're
// wearing today. useLives() runs inside the app store and gets its helpers as
// `core`. Real people get no invented life events, secrets or outfits; their
// diary and notes stay about the chat itself.
import { useRef } from 'react'
import { completeOnce, stripHiddenTags, makeId, hasUsableModel, clip, messageText, keepsNonSexual, isRealPerson } from './main.js'
import { inQuietHours } from './notify.js'
import { playEffect } from './effects.js'
import { buzz } from './haptics.js'

const DAY = 86400_000
export function dayKey(t = Date.now()) {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const niceDay = (day) => new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
const json = (out) => JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
const validJson = (test) => (v) => {
  try {
    return !!test(json(v))
  } catch {
    return false
  }
}
function hashOf(s) {
  let h = 0
  for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0
  return Math.abs(h)
}
// How close you need to be (closeness, or messages exchanged) for each secret.
export const SECRET_STEPS = [
  { closeness: 35, messages: 40 },
  { closeness: 55, messages: 120 },
  { closeness: 75, messages: 260 },
]
const DIARY_MIN = 6

export function useLives(core) {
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
  const user = (c) => {
    const conv = core.mainConvOf?.(c.id)
    return conv ? core.userNameFor(conv.id) : s().displayName || 'You'
  }
  // Every text between you and them, in any chat they're in.
  function talkWith(characterId) {
    const convs = new Set(core.conversationsRef.current.filter((cv) => cv.characterIds.includes(characterId)).map((cv) => cv.id))
    return core.messagesRef.current.filter((m) => convs.has(m.conversationId) && !m.unsent && (m.sender === 'user' || (m.sender === 'character' && m.characterId === characterId)))
  }
  const line = (c, m) => `${m.sender === 'user' ? user(c) : c.name}: ${clip(stripHiddenTags(messageText(m)), 260)}`
  const recentLines = (c, n = 24) => talkWith(c.id).slice(-n).map((m) => line(c, m)).join('\n')
  const knownAbout = (c) => {
    const conv = core.mainConvOf?.(c.id)
    const mem = conv ? core.memoryText(conv.id, c.id) : null
    return mem ? [...(mem.userAll ?? []), ...(mem.userChat ?? []), ...(mem.global ?? [])].slice(-20) : []
  }
  const nothingSexual = (c) => (keepsNonSexual(c) ? ' Nothing romantic or sexual.' : '')

  // ----- diary -----
  async function writeDiary(characterId, day = dayKey(), { force = false } = {}) {
    const c = core.findCharacter(characterId)
    if (!c || !hasUsableModel(s())) return null
    const msgs = talkWith(characterId).filter((m) => dayKey(m.createdAt) === day)
    if (!msgs.length || (!force && msgs.length < DIARY_MIN)) return null
    if (!force && (c.diary ?? []).some((e) => e.day === day)) return null
    return once(`diary:${characterId}`, async () => {
      const real = isRealPerson(c)
      const moods = msgs.map((m) => m.versions?.[m.versionIndex]?.mood).filter(Boolean)
      const mood = moods.sort((a, b) => moods.filter((x) => x === b).length - moods.filter((x) => x === a).length)[0] ?? ''
      try {
        const out = await completeOnce(
          s(),
          "You write a character's private diary. Reply with the entry only.",
          `Write ${c.name}'s private diary entry for ${niceDay(day)}, about the day's texts with ${user(c)}. First person, in ${c.name}'s own voice and habits, 90 to 180 words. What they really thought and felt: what they didn't say, what made them smile, what bothered them, what they hope for. Never addressed to ${user(c)}; nobody is meant to read it.${nothingSexual(c)}${real ? ` ${c.name} is a real person: write only about this conversation; invent nothing about their real life.` : ''}

Who ${c.name} is: ${clip(c.description ?? '', 600)}

The day's texts:
${msgs.slice(-40).map((m) => line(c, m)).join('\n')}`,
          600,
          { temperature: 0.9, maxAttempts: 3 },
        )
        const text = clip(stripHiddenTags(out).replace(/^["“]|["”]$/g, '').trim(), 1800)
        if (!text) return null
        const entry = { id: makeId('dy'), day, text, mood, at: Date.now(), count: msgs.length }
        const cur = core.findCharacter(characterId)
        await core.patchCharacter(characterId, { diary: [...(cur?.diary ?? []).filter((e) => e.day !== day), entry].sort((a, b) => a.day.localeCompare(b.day)).slice(-120) })
        return entry
      } catch (err) {
        if (force) core.fail(err)
        return null
      }
    })
  }

  // ----- their life moves on -----
  async function lifeEvent(characterId, { force = false, tell = true } = {}) {
    const c = core.findCharacter(characterId)
    if (!c || c.blocked || isRealPerson(c) || !hasUsableModel(s())) return null
    if (!force && s().lifeEvents === false) return null
    const conv = core.mainConvOf?.(characterId)
    return once(`event:${characterId}`, async () => {
      try {
        const out = await completeOnce(
          s(),
          "You invent believable things that happen in a character's life. Reply with JSON only.",
          `Something new happens in ${c.name}'s life this week. Invent one believable event that fits who they are and what came before: a new job or a promotion, a move, a pet, a trip, a new hobby, an injury, family news, a friend's wedding, a small win or a setback. It isn't about ${user(c)}, and it doesn't undo anything that came before.${nothingSexual(c)}

Who ${c.name} is: ${clip(c.description ?? '', 600)}
${c.lifeEvents?.length ? `Their life so far:\n${c.lifeEvents.slice(-8).map((e) => `- ${e.title}: ${e.detail}`).join('\n')}\n` : ''}
Recent texts with ${user(c)}:
${recentLines(c, 16) || '(none yet)'}

Return {"emoji":"one emoji","title":"a few words","detail":"one or two sentences"}`,
          300,
          { temperature: 1, maxAttempts: 3, validate: validJson((j) => j.title && j.detail) },
        )
        const j = json(out)
        const event = { id: makeId('ev'), at: Date.now(), emoji: String(j.emoji ?? '✨').slice(0, 4), title: clip(String(j.title), 60), detail: clip(String(j.detail), 240) }
        const cur = core.findCharacter(characterId)
        await core.patchCharacter(characterId, { lifeEvents: [...(cur?.lifeEvents ?? []), event].slice(-30), lastLifeEventAt: event.at })
        if (tell && conv && !conv.unsubscribed) {
          const msg = await core.generateFor(conv.id, characterId, {
            mode: 'spontaneous',
            direction: `Something just happened in your life: ${event.title}. ${event.detail} Text ${user(c)} about it the way you'd tell a friend (excited, upset or casual), in character.`,
            keep: true,
            noBanter: true,
          })
          if (msg) {
            await core.patchCharacter(characterId, { lifeEvents: (core.findCharacter(characterId)?.lifeEvents ?? []).map((e) => (e.id === event.id ? { ...e, told: true } : e)) })
            core.announce?.(conv.id, characterId, msg)
          }
        }
        return event
      } catch (err) {
        if (force) core.fail(err)
        return null
      }
    })
  }

  // ----- secrets -----
  function secretState(characterId) {
    const c = core.findCharacter(characterId)
    if (!c || isRealPerson(c)) return { secrets: [], ready: null }
    const conv = core.mainConvOf?.(characterId)
    const bond = conv ? core.bondOf?.(conv.id, characterId) : null
    const count = talkWith(characterId).length
    const secrets = c.secrets ?? []
    const ready = secrets.find((x, i) => !x.unlocked && secrets.slice(0, i).every((y) => y.unlocked) && ((bond?.closeness ?? 0) >= SECRET_STEPS[i].closeness || count >= SECRET_STEPS[i].messages)) ?? null
    return { secrets, ready, count, closeness: bond?.closeness ?? 0 }
  }
  async function makeSecrets(characterId) {
    const c = core.findCharacter(characterId)
    if (!c || isRealPerson(c) || c.secrets?.length || !hasUsableModel(s())) return null
    return once(`secrets:${characterId}`, async () => {
      try {
        const out = await completeOnce(
          s(),
          'You write the secrets a fictional character keeps. Reply with JSON only.',
          `Write three secrets ${c.name} has never told anyone, from small to big: one a bit embarrassing, one that shows a soft or hidden side, one that really matters to who they are. They fit everything known about ${c.name} and contradict none of it. One sentence each, first person.${nothingSexual(c)}

Who ${c.name} is: ${clip(c.description ?? '', 700)}
${c.lifeEvents?.length ? `What's happened lately: ${c.lifeEvents.slice(-5).map((e) => e.title).join('; ')}\n` : ''}
Return {"secrets":["…","…","…"]}`,
          400,
          { temperature: 1, maxAttempts: 3, validate: validJson((j) => Array.isArray(j.secrets) && j.secrets.length >= 3) },
        )
        const secrets = json(out)
          .secrets.slice(0, 3)
          .map((t) => ({ id: makeId('sc'), text: clip(String(t).trim(), 220), unlocked: false }))
        await core.patchCharacter(characterId, { secrets })
        return secrets
      } catch {
        return null
      }
    })
  }
  // [[SECRET]] in a reply: they just told you.
  async function unlockSecret(convId, characterId) {
    const { ready } = secretState(characterId)
    if (!ready) return
    const c = core.findCharacter(characterId)
    await core.patchCharacter(characterId, { secrets: (c.secrets ?? []).map((x) => (x.id === ready.id ? { ...x, unlocked: true, unlockedAt: Date.now(), convId } : x)) })
    const at = Date.now() + 1
    await core.putMessage({ id: makeId('m'), conversationId: convId, sender: 'system', versions: [{ text: `🔓 ${first(c)} told you a secret`, createdAt: at }], versionIndex: 0, createdAt: at, secretLine: true }, false)
    core.noteEvent?.('secret')
    buzz('success')
    if (core.currentChatId?.() === convId && document.visibilityState === 'visible' && s().screenEffects !== false) playEffect('sparkles')
  }

  // ----- what they're listening to -----
  async function noteSong(characterId, song, mood = '') {
    if (!song?.title) return
    const c = core.findCharacter(characterId)
    if (!c) return
    const item = { artist: song.artist ?? '', title: song.title, mood, at: Date.now() }
    const playlist = [...(c.playlist ?? []).filter((x) => !(x.title.toLowerCase() === item.title.toLowerCase() && x.artist.toLowerCase() === item.artist.toLowerCase())), item].slice(-25)
    await core.patchCharacter(characterId, { nowPlaying: item, playlist })
  }
  async function askNowPlaying(characterId) {
    const c = core.findCharacter(characterId)
    if (!c || !hasUsableModel(s())) return null
    const mood = talkWith(characterId).filter((m) => m.sender === 'character').at(-1)?.versions?.at(-1)?.mood ?? ''
    try {
      const out = await completeOnce(
        s(),
        'You pick music for a character. Reply with JSON only.',
        `What is ${c.name} listening to right now? Pick one real, existing song that fits their taste and their mood${mood ? ` (lately: ${mood})` : ''}, and isn't one of these: ${(c.playlist ?? []).map((x) => x.title).join(', ') || 'none'}.
Who ${c.name} is: ${clip(c.description ?? '', 500)}
Return {"artist":"…","title":"…"}`,
        120,
        { temperature: 1, maxAttempts: 3, tier: 'fast', validate: validJson((j) => j.title) },
      )
      const j = json(out)
      await noteSong(characterId, { artist: clip(String(j.artist ?? ''), 60), title: clip(String(j.title), 80) }, mood)
      return core.findCharacter(characterId)?.nowPlaying ?? null
    } catch (err) {
      core.fail(err)
      return null
    }
  }

  // ----- their notes app -----
  async function peekNotes(characterId, { force = false } = {}) {
    const c = core.findCharacter(characterId)
    if (!c) return null
    if (!force && c.notesApp && Date.now() - c.notesApp.at < 2 * DAY) return c.notesApp
    if (!hasUsableModel(s())) return c.notesApp ?? null
    return once(`notes:${characterId}`, async () => {
      const real = isRealPerson(c)
      const about = knownAbout(c)
      try {
        const out = await completeOnce(
          s(),
          "You write what's in a character's phone notes app. Reply with JSON only.",
          `Write what's in ${c.name}'s phone notes app right now: 3 or 4 short notes, written the way ${c.name} would really jot things down (fragments, their own spelling habits; mark crossed-out lines with ~~like this~~). Include gift ideas for ${user(c)} and things to tell ${user(c)}, and one or two more that fit what's going on: a half-written apology, a list of worries, a plan, lyrics, a to-do list.${real ? ` ${c.name} is a real person: only about things from your chats; invent nothing about their real life.` : ''}${nothingSexual(c)}

Who ${c.name} is: ${clip(c.description ?? '', 500)}
${about.length ? `What ${c.name} knows about ${user(c)}:\n${about.map((n) => `- ${n}`).join('\n')}\n` : ''}
Recent texts:
${recentLines(c, 24) || '(none yet)'}

Return {"notes":[{"emoji":"🎁","title":"…","lines":["…","…"]}]}`,
          800,
          { temperature: 1, maxAttempts: 3, validate: validJson((j) => Array.isArray(j.notes) && j.notes.length >= 2) },
        )
        const notes = json(out)
          .notes.slice(0, 4)
          .map((n) => ({ emoji: String(n.emoji ?? '🗒️').slice(0, 4), title: clip(String(n.title ?? ''), 50), lines: (n.lines ?? []).map((l) => clip(String(l), 160)).filter(Boolean).slice(0, 8) }))
          .filter((n) => n.title || n.lines.length)
        const notesApp = { at: Date.now(), notes }
        await core.patchCharacter(characterId, { notesApp })
        return notesApp
      } catch (err) {
        core.fail(err)
        return null
      }
    })
  }

  // ----- today's outfit -----
  async function outfitToday(characterId, { force = false, choose = false } = {}) {
    const c = core.findCharacter(characterId)
    if (!c || isRealPerson(c)) return null
    const today = dayKey()
    if (!force && c.outfit?.day === today) return c.outfit
    if (!hasUsableModel(s())) return null
    return once(`outfit:${characterId}`, async () => {
      try {
        const when = new Date().toLocaleDateString([], { weekday: 'long', month: 'long' })
        const out = await completeOnce(
          s(),
          'You decide what a character wears. Reply with JSON only.',
          `What is ${c.name} wearing today (${when})? It fits who they are, the season, and what they're up to.${choose ? ' They are torn between two different outfits: give both.' : ''}${nothingSexual(c)}
Who ${c.name} is: ${clip(c.description ?? '', 500)}
${c.place?.label ? `They live in ${c.place.label}.\n` : ''}Recent texts:
${recentLines(c, 10) || '(none)'}

Return {"emoji":"one emoji","outfit":"one line: the pieces, colours, fabrics"${choose ? ',"options":["outfit A in one line","outfit B in one line"]' : ''}}`,
          300,
          { temperature: 1, maxAttempts: 3, tier: 'fast', validate: validJson((j) => j.outfit && (!choose || (Array.isArray(j.options) && j.options.length >= 2))) },
        )
        const j = json(out)
        const outfit = {
          day: today,
          emoji: String(j.emoji ?? '👕').slice(0, 4),
          text: clip(String(choose ? j.options[0] : j.outfit), 160),
          at: Date.now(),
          ...(choose ? { options: j.options.slice(0, 2).map((o) => clip(String(o), 160)) } : {}),
        }
        await core.patchCharacter(characterId, { outfit })
        return outfit
      } catch (err) {
        if (force) core.fail(err)
        return null
      }
    })
  }
  // They can't decide: a text with two outfits to pick from.
  async function askOutfit(characterId) {
    const c = core.findCharacter(characterId)
    const conv = core.mainConvOf?.(characterId)
    if (!c || !conv || isRealPerson(c)) return null
    const outfit = await outfitToday(characterId, { force: true, choose: true })
    if (!outfit?.options) return null
    await core.patchCharacter(characterId, { outfitAskedDay: outfit.day })
    const msg = await core.generateFor(conv.id, characterId, {
      mode: 'spontaneous',
      direction: `You can't decide what to wear today: "${outfit.options[0]}" or "${outfit.options[1]}". Ask ${user(c)} to pick one, short and playful. Don't list them in full, they'll see both.`,
      keep: true,
      noBanter: true,
    })
    if (!msg) return null
    await core.updateMessage(msg.id, (m) => ({ ...m, outfitPick: { characterId, options: outfit.options, day: outfit.day } }), true)
    core.announce?.(conv.id, characterId, msg)
    return msg
  }
  async function pickOutfit(messageId, i) {
    const m = core.findMessage(messageId)
    const pick = m?.outfitPick
    if (!pick || pick.picked != null) return
    const c = core.findCharacter(pick.characterId)
    await core.updateMessage(messageId, (x) => ({ ...x, outfitPick: { ...x.outfitPick, picked: i } }), true)
    if (c && pick.day === dayKey()) await core.patchCharacter(c.id, { outfit: { ...(c.outfit ?? {}), day: pick.day, text: pick.options[i], options: undefined, picked: true, at: Date.now() } })
    await core.send(m.conversationId, `${i === 0 ? 'The first one' : 'The second one'}! ${['😍', '🔥', '✨', '👌'][hashOf(messageId) % 4]}`)
  }
  async function setOutfit(characterId, text) {
    const c = core.findCharacter(characterId)
    if (!c || isRealPerson(c) || !text) return
    await core.patchCharacter(characterId, { outfit: { ...(c.outfit ?? {}), day: dayKey(), text: clip(text, 160), options: undefined, at: Date.now() } })
  }
  // For selfies: what they're wearing today, if decided.
  function outfitLine(characterId) {
    const c = core.findCharacter(characterId)
    return c && !isRealPerson(c) && c.outfit?.day === dayKey() ? c.outfit.text : ''
  }

  // ----- what the character knows -----
  function livesExtras(convId, characterId) {
    const c = characterId ? core.findCharacter(characterId) : null
    if (!c) return []
    const out = []
    const u = core.userNameFor(convId)
    const outfit = outfitLine(characterId)
    if (outfit && s().outfits !== false) out.push(`Today you're wearing: ${outfit}. Keep it consistent (in selfies too). If you change, add [[OUTFIT: what you're wearing now]].`)
    const events = (c.lifeEvents ?? []).slice(-5)
    if (events.length && !isRealPerson(c))
      out.push(
        `Things that have happened in your life lately (they're real to you; bring them up when it fits):\n${events.map((e) => `- ${Math.max(0, Math.round((Date.now() - e.at) / DAY)) || 'today'}${e.at < Date.now() - DAY ? ' days ago' : ''}: ${e.title}. ${e.detail}${e.told ? '' : ` (you haven't told ${u} yet)`}`).join('\n')}`,
      )
    if (s().secrets !== false) {
      const { ready } = secretState(characterId)
      if (ready) out.push(`You're close enough to ${u} now to tell them something you've never told anyone: "${ready.text}". Find a natural moment soon (not in the middle of a crisis) to confide it, in your own words. When you do, add [[SECRET]].`)
    }
    if (c.nowPlaying && Date.now() - c.nowPlaying.at < 12 * 3600_000) out.push(`You've had "${c.nowPlaying.title}"${c.nowPlaying.artist ? ` by ${c.nowPlaying.artist}` : ''} on repeat lately.`)
    return out
  }

  // ----- the clock -----
  // The first background job waits until the app has been open a little while,
  // so your own replies always come first. A job that fails backs off for hours.
  const lastTick = useRef(Date.now() + 30_000)
  const tried = useRef({})
  const fresh = (key) => Date.now() - (tried.current[key] ?? 0) > 6 * 3600_000
  const attempt = async (key, fn) => {
    tried.current[key] = Date.now()
    const out = await fn()
    if (out) delete tried.current[key]
    return out
  }
  async function livesTick() {
    const now = Date.now()
    if (now - lastTick.current < 60_000 || !hasUsableModel(s()) || document.visibilityState !== 'visible') return
    lastTick.current = now
    const st = s()
    const quiet = inQuietHours(st)
    const chars = core.charactersRef.current.filter((c) => !c.blocked)
    // One thing per tick, so the app never fires a burst of requests.
    if (st.diaries !== false) {
      for (const c of chars) {
        for (let back = 1; back <= 3; back++) {
          const day = dayKey(now - back * DAY)
          if ((c.diary ?? []).some((e) => e.day === day)) break
          if (fresh(`diary:${c.id}:${day}`) && talkWith(c.id).filter((m) => dayKey(m.createdAt) === day).length >= DIARY_MIN) {
            const e = await attempt(`diary:${c.id}:${day}`, () => writeDiary(c.id, day))
            if (e && core.currentChatId?.() == null) core.showToast(`📔 ${first(c)} wrote in their diary`)
            return
          }
        }
      }
    }
    if (st.secrets !== false) {
      for (const c of chars) {
        if (isRealPerson(c) || c.secrets?.length || !fresh(`secrets:${c.id}`)) continue
        const conv = core.mainConvOf?.(c.id)
        // Only for chats you're in now; anyone else gets theirs when you open their card.
        if (!conv || now - (conv.updatedAt ?? 0) > 3 * DAY) continue
        const close = core.bondOf?.(conv.id, c.id)?.closeness ?? 0
        if (close >= 28 || talkWith(c.id).length >= 30) {
          await attempt(`secrets:${c.id}`, () => makeSecrets(c.id))
          return
        }
      }
    }
    if (quiet) return
    if (st.lifeEvents !== false) {
      for (const c of chars) {
        if (isRealPerson(c)) continue
        const conv = core.mainConvOf?.(c.id)
        if (!conv || now - (conv.updatedAt ?? 0) > 14 * DAY) continue
        if (!c.lastLifeEventAt) {
          await core.patchCharacter(c.id, { lastLifeEventAt: now })
          continue
        }
        const every = (6 + (hashOf(c.id) % 4)) * DAY
        if (now - c.lastLifeEventAt > every && fresh(`life:${c.id}`)) {
          await attempt(`life:${c.id}`, () => lifeEvent(c.id))
          return
        }
      }
    }
    if (st.outfits !== false) {
      const hour = new Date().getHours()
      if (hour >= 7 && hour < 11) {
        for (const c of chars) {
          if (isRealPerson(c) || c.outfitAskedDay === dayKey()) continue
          const conv = core.mainConvOf?.(c.id)
          if (!conv || now - (conv.updatedAt ?? 0) > 2 * DAY) continue
          await core.patchCharacter(c.id, { outfitAskedDay: dayKey() })
          if (hashOf(`${c.id}${dayKey()}`) % 5 === 0) {
            await askOutfit(c.id)
            return
          }
        }
      }
    }
  }

  return {
    writeDiary,
    lifeEvent,
    secretState,
    makeSecrets,
    unlockSecret,
    noteSong,
    askNowPlaying,
    peekNotes,
    outfitToday,
    askOutfit,
    pickOutfit,
    setOutfit,
    outfitLine,
    livesExtras,
    livesTick,
  }
}
