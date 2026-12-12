// Voice notes, phone and video calls, voicemail and "same photo, but…".
// Like life.js, this hook gets the store's helpers in `core` and returns
// actions that are spread into the app value.
import { useEffect, useRef, useState } from 'react'
import { getDb, makeId, messageText, stripHiddenTags, extractMood, completeOnce, generateReply, buildSystemPrompt, clip, isRealPerson } from './main.js'
import { synthesize, speakableText, toneOf, playBlob } from './voice.js'
import { audioPeaks, saveAudio, loadAudio, formatSeconds } from './voicenotes.js'
import { transcribeClip, canTranscribe } from './transcribe.js'
import { canUseReference, editWithReference, shrinkImage } from './images.js'

export function useMedia(core) {
  const s = () => core.settingsRef.current
  const [call, setCall] = useState(null)
  const callRef = useRef(null)
  callRef.current = call
  const rendering = useRef(new Set())

  async function systemLine(convId, text, extra = {}, at = Date.now()) {
    const m = { id: makeId('m'), conversationId: convId, sender: 'system', versions: [{ text, createdAt: at }], versionIndex: 0, createdAt: at, ...extra }
    await core.putMessage(m, false)
    return m
  }

  // ---------- voice notes ----------
  // Speaks a line in the character's voice and keeps it as a voice note.
  async function makeVoiceNote(text, character, mood) {
    const spoken = speakableText(text, { ...s(), readActions: false })
    if (!spoken) return { status: 'failed', error: 'Nothing to say' }
    try {
      const { blob, engine } = await synthesize(spoken, character, s(), undefined, { tone: toneOf(text, mood) })
      const { peaks, duration } = await audioPeaks(blob)
      const audioId = await saveAudio(blob)
      return { status: 'ready', audioId, peaks, duration, engine }
    } catch (err) {
      return { status: 'failed', error: err instanceof Error ? err.message.slice(0, 160) : 'failed' }
    }
  }
  // Versions made later (swipes, rewrites) record their voice note on first view.
  async function renderVoiceNote(messageId, vi) {
    const key = `${messageId}:${vi}`
    const m = core.findMessage(messageId)
    const v = m?.versions[vi]
    if (!v?.voice || v.voice.status !== 'pending' || rendering.current.has(key)) return
    rendering.current.add(key)
    try {
      const voice = await makeVoiceNote(v.text, core.findCharacter(m.characterId), v.mood)
      await core.updateMessage(messageId, (x) => ({ ...x, versions: x.versions.map((y, i) => (i === vi ? { ...y, voice } : y)) }))
    } finally {
      rendering.current.delete(key)
    }
  }
  async function playVoiceNote(audioId) {
    const blob = await loadAudio(audioId)
    if (blob) await playBlob(blob)
  }
  // Your own recording: saved, given a waveform and a transcript the
  // character reads.
  async function sendVoiceNote(convId, rec, { voicemail = false, quote } = {}) {
    if (!rec?.blob || rec.blob.size < 500 || rec.seconds < 0.6) {
      core.showToast('Too short to send', 2000)
      return null
    }
    const { peaks, duration } = await audioPeaks(rec.blob)
    const audioId = await saveAudio(rec.blob)
    let transcript = rec.heard ?? ''
    if (!transcript && canTranscribe(s())) transcript = await transcribeClip(s(), rec.blob).catch(() => '')
    const voiceNote = { audioId, peaks, duration: duration || Math.round(rec.seconds * 10) / 10, transcript }
    await core.send(convId, transcript, undefined, quote, { voiceNote, ...(voicemail ? { voicemail: true } : {}) })
    core.noteEvent?.('voice-note')
    return voiceNote
  }

  // ---------- calls ----------
  const CALL_LINE = (userName, video) =>
    `You are on a ${video ? 'video' : 'phone'} call with ${userName} right now, talking out loud. Speak like a real person on a call: short natural sentences, contractions, little reactions ("mm", "wait, really?"), no emojis, no *actions*, no hashtags and no hidden tags. ${
      video ? 'You can see each other on camera. When a picture of them is attached, it is what you see on video right now: react to it naturally when it matters, never describe it like a caption. ' : ''
    }Keep each turn under 60 words unless you are telling a story.`

  function canCall(convId) {
    const conv = core.findConversation(convId)
    return !!conv && conv.characterIds.length === 1 && !core.findCharacter(conv.characterIds[0])?.blocked
  }
  // You call them. Whether they pick up depends on their day.
  function startCall(convId, { video = false } = {}) {
    if (callRef.current || !canCall(convId)) return
    const characterId = core.findConversation(convId).characterIds[0]
    const a = s().simulatedTexting ? core.availabilityOf(characterId) : null
    const odds = a?.state === 'asleep' ? 0.25 : a?.state === 'work' || a?.state === 'busy' ? 0.6 : 1
    setCall({ id: makeId('call'), convId, characterId, video, direction: 'out', phase: 'dialing', at: Date.now(), willAnswer: Math.random() < odds, ring: 3 + Math.random() * 5, busy: a?.state && a.state !== 'free' ? a.label : '' })
  }
  // They call you (from a [[CALL]] tag in a reply). If you're away it's a
  // missed call and they leave a voicemail.
  // purpose: 'wake' or 'night' for the calls you set up (Calls → ⏰).
  function ringUser(convId, characterId, reason, purpose) {
    if ((s().incomingCalls === false && !purpose) || !canCall(convId)) return
    if (callRef.current || document.visibilityState !== 'visible') return missedCall(convId, characterId, reason)
    setCall({ id: makeId('call'), convId, characterId, video: false, direction: 'in', phase: 'ringing', at: Date.now(), reason: reason ?? '', ...(purpose ? { purpose, sleepy: purpose === 'night' } : {}) })
  }
  // Falling asleep together: softer, slower, and it ends itself when you go quiet.
  function setSleepy(on) {
    setCall((c) => (c ? { ...c, sleepy: !!on } : c))
  }
  const SLEEPY_LINE = (u) => `It's late and you're both drifting off on the call. Speak softly and slowly, in short sleepy lines, with long easy pauses. Wind down: no new topics, no questions that need an answer. If ${u} goes quiet, murmur goodnight.`
  const WAKE_LINE = (u) => `This is the wake-up call ${u} asked you for. Get them up in your own way: gentle, teasing or bright, and don't let them fall back asleep.`
  function callExtras(c, userName) {
    return [CALL_LINE(userName, c.video), c.sleepy ? SLEEPY_LINE(userName) : '', c.purpose === 'wake' ? WAKE_LINE(userName) : ''].filter(Boolean)
  }
  function purposeOpener(c, userName) {
    if (c.purpose === 'wake') return `(You're calling ${userName} to wake them up, as promised. They just picked up, half asleep. Say good morning.)`
    if (c.purpose === 'night') return `(You're calling ${userName} to say goodnight, as promised. It's late; speak softly.)`
    return null
  }

  // ---------- wake-up and goodnight calls ----------
  const ringing = useRef('')
  function wakeTick() {
    const list = s().wakeCalls ?? []
    if (!list.length || callRef.current) return
    const now = new Date()
    const day = now.toDateString()
    for (const w of list) {
      if (!w.on || w.lastDay === day || !/^\d{1,2}:\d{2}$/.test(w.time ?? '')) continue
      if (w.days === 'weekdays' && (now.getDay() === 0 || now.getDay() === 6)) continue
      const [h, m] = w.time.split(':').map(Number)
      const at = new Date(now)
      at.setHours(h, m, 0, 0)
      const late = now - at
      if (late < 0 || late > 15 * 60_000) continue
      const c = core.findCharacter(w.characterId)
      const convId = core.mainConvOf?.(w.characterId)?.id
      if (!c || c.blocked || !convId || ringing.current === `${w.id}:${day}`) continue
      ringing.current = `${w.id}:${day}`
      core.updateSettings({ wakeCalls: list.map((x) => (x.id === w.id ? { ...x, lastDay: day } : x)) })
      ringUser(convId, c.id, w.kind === 'night' ? 'to say goodnight, like you promised' : 'to wake them up, like you promised', w.kind === 'night' ? 'night' : 'wake')
      return
    }
  }
  function saveWakeCalls(list) {
    core.updateSettings({ wakeCalls: list })
  }
  function answerCall() {
    setCall((c) => (c ? { ...c, phase: 'active', startedAt: Date.now() } : c))
  }
  function toggleVideo() {
    setCall((c) => (c ? { ...c, video: !c.video } : c))
  }
  async function declineCall() {
    const c = callRef.current
    setCall(null)
    if (!c) return
    if (c.direction === 'in') {
      const name = core.findCharacter(c.characterId)?.name?.split(' ')[0] ?? 'They'
      await systemLine(c.convId, `📵 You declined a call from ${name}`, { call: { kind: 'declined', at: Date.now() } })
      if (Math.random() < 0.5) leaveVoicemail(c.convId, c.characterId, c.reason)
    }
  }
  async function missedCall(convId, characterId, reason) {
    setCall((c) => (c?.direction === 'in' ? null : c))
    const name = core.findCharacter(characterId)?.name?.split(' ')[0] ?? 'Someone'
    const line = await systemLine(convId, `📞 Missed call from ${name}`, { call: { kind: 'missed', at: Date.now() } })
    const vm = await leaveVoicemail(convId, characterId, reason)
    await core.announce?.(convId, characterId, vm ?? line)
  }
  // Their phone rang out: you can leave a voicemail or text instead.
  function noAnswer() {
    setCall((c) => (c ? { ...c, phase: 'no-answer' } : c))
  }
  async function closeNoAnswer(left) {
    const c = callRef.current
    setCall(null)
    if (c && !left) {
      const name = core.findCharacter(c.characterId)?.name?.split(' ')[0] ?? 'They'
      await systemLine(c.convId, `📞 ${name} didn't pick up`, { call: { kind: 'no-answer', at: Date.now() } })
    }
  }
  async function leaveVoicemail(convId, characterId, reason) {
    const c = core.findCharacter(characterId)
    if (!c) return
    const userName = core.userNameFor(convId)
    let text = ''
    try {
      text = await completeOnce(
        s(),
        `You are ${c.name}. ${c.description}\nYou just called ${userName} and they didn't pick up. Leave a short voicemail, spoken out loud, in character: one to three sentences, no emojis, no *actions*.`,
        [`Recent texts:\n${core.storyContext(convId)}`, reason ? `Why you called: ${clip(stripHiddenTags(reason), 300)}` : ''].filter(Boolean).join('\n\n'),
        200,
        { temperature: 0.9, maxAttempts: 4, priority: 'low' },
      )
    } catch {
      return
    }
    text = stripHiddenTags(extractMood(text).text).replace(/\*[^*]+\*/g, '').trim()
    if (!text) return
    const voice = await makeVoiceNote(text, c, '')
    const now = Date.now()
    const msg = {
      id: makeId('m'),
      conversationId: convId,
      sender: 'character',
      characterId,
      versions: [{ text, createdAt: now, voice }],
      versionIndex: 0,
      createdAt: now,
      voicemail: true,
    }
    await core.putMessage(msg)
    return msg
  }
  // One spoken turn in a turn-by-turn call.
  async function callReply(lines, frame, opener) {
    const c = callRef.current
    if (!c) return null
    const character = core.findCharacter(c.characterId)
    const userName = core.userNameFor(c.convId)
    const at = Date.now()
    const fake = lines.slice(-30).map((l, i) => ({
      id: `call-${i}`,
      conversationId: c.convId,
      sender: l.who === 'me' ? 'user' : 'character',
      characterId: l.who === 'me' ? undefined : c.characterId,
      versions: [{ text: l.text, createdAt: l.at }],
      versionIndex: 0,
      createdAt: l.at,
    }))
    const lastMine = [...fake].reverse().find((m) => m.sender === 'user')
    if (lastMine && frame) lastMine.image = frame
    const start = opener ?? (lines.length ? null : purposeOpener(c, userName) ?? null) ?? (lines.length ? null : c.direction === 'in' ? `(You called ${userName} and they picked up. Say why you're calling${c.reason ? `: ${clip(stripHiddenTags(c.reason), 200)}` : ''}.)` : `(${userName} called you and you picked up. Answer the phone.)`)
    if (start) fake.push({ id: 'call-open', conversationId: c.convId, sender: 'user', versions: [{ text: start, createdAt: at }], versionIndex: 0, createdAt: at })
    const ctx = core.promptContext(c.convId, c.characterId, { call: true })
    const result = await generateReply({
      settings: { ...s(), photos: false, games: false },
      character,
      characters: core.charactersRef.current,
      userName,
      history: [...core.recentHistory(c.convId).slice(-20), ...fake],
      ...ctx,
      extras: [...ctx.extras, ...callExtras(c, userName)],
    })
    const mood = extractMood(result.text)
    const text = stripHiddenTags(mood.text).replace(/\*[^*]+\*/g, ' ').replace(/\s+/g, ' ').trim()
    return { text, mood: mood.mood }
  }
  // System prompt for real-time voice models.
  function callInstructions() {
    const c = callRef.current
    if (!c) return ''
    const character = core.findCharacter(c.characterId)
    const userName = core.userNameFor(c.convId)
    const ctx = core.promptContext(c.convId, c.characterId, { call: true })
    const history = core.recentHistory(c.convId).slice(-16)
    const base = buildSystemPrompt({
      character,
      others: core.charactersRef.current,
      userName,
      history,
      participants: ctx.participants,
      pinned: ctx.pinned,
      memory: ctx.memory,
      photos: false,
      moodTags: false,
      games: false,
      extras: [...ctx.extras, ...callExtras(c, userName)],
    })
    const recent = history
      .filter((m) => m.sender !== 'system' || m.call)
      .map((m) => `${m.sender === 'user' ? userName : m.sender === 'system' ? 'System' : character.name}: ${clip(stripHiddenTags(messageText(m)), 240)}`)
      .join('\n')
    return `${base}\n\nYour latest texts with ${userName}, for context:\n${recent || '(none yet)'}`
  }
  function callOpener() {
    const c = callRef.current
    if (!c) return ''
    const userName = core.userNameFor(c.convId)
    const special = purposeOpener(c, userName)
    if (special) return special
    return c.direction === 'in'
      ? `(You called ${userName} and they picked up. Say hi and why you're calling${c.reason ? `: ${clip(stripHiddenTags(c.reason), 200)}` : ''}.)`
      : `(${userName} is calling you and you just picked up. Answer the phone in character.)`
  }
  // Hang up: the call goes into the chat so they remember it.
  async function finishCall({ lines = [], seconds = 0, engine, slept = false } = {}) {
    const c = callRef.current
    setCall(null)
    if (!c) return
    const character = core.findCharacter(c.characterId)
    const userName = core.userNameFor(c.convId)
    const said = lines.map((l) => `${l.who === 'me' ? userName : character?.name ?? 'Them'}: ${l.text}`).join('\n')
    const first = character?.name.split(' ')[0] ?? 'them'
    const label = slept
      ? `🌙 You fell asleep on a call with ${first} · ${formatSeconds(seconds)}`
      : `${c.video ? '🎥 Video call' : c.purpose === 'wake' ? '⏰ Wake-up call' : c.purpose === 'night' ? '🌙 Goodnight call' : '📞 Call'} · ${formatSeconds(seconds)}`
    await systemLine(c.convId, said ? `${label}. What was said:\n${clip(said, 3000)}` : label, {
      call: { kind: 'done', video: c.video, seconds: Math.round(seconds), lines: lines.slice(-200), engine, direction: c.direction, at: Date.now(), ...(c.purpose ? { purpose: c.purpose } : {}), ...(slept ? { slept: true } : {}) },
    })
    if (lines.length >= 2) {
      core.noteEvent?.(c.video ? 'video-call' : 'call')
      core.afterCall?.(c.convId, c.characterId)
    }
  }

  // ---------- "same photo, but…" ----------
  async function askDifferentShot(messageId, ask) {
    const m = core.findMessage(messageId)
    const v = m?.versions[m.versionIndex]
    if (!m || !v?.photo?.imageId) return
    const wish = String(ask ?? '').trim()
    if (!wish) return
    const text = /\?$|^(can|could|send|same|now|how about)/i.test(wish) ? wish : `Same photo, but ${wish}?`
    await core.patchConversation(m.conversationId, { pendingEdit: { imageId: v.photo.imageId, kind: v.photo.kind, ask: wish, characterId: m.characterId, at: Date.now() } })
    const from = core.findCharacter(m.characterId)?.name ?? 'Them'
    await core.send(m.conversationId, text, undefined, { id: m.id, from, text: '📷 Photo' })
  }
  // Called on each new reply: a pending request turns this reply's photo
  // into an edit of the original.
  function claimEdit(convId, characterId, final) {
    const conv = core.findConversation(convId)
    const p = conv?.pendingEdit
    if (!p || p.characterId !== characterId || s().photos === false) return final
    core.patchConversation(convId, { pendingEdit: undefined })
    if (Date.now() - p.at > 6 * 3600_000) return final
    const photo = { kind: p.kind ?? 'photo', brief: `the same photo, changed: ${p.ask}`, ...(final.photo ?? {}), editOf: p.imageId, ask: p.ask }
    return { ...final, photo }
  }
  function editPromptLine(convId, characterId) {
    const p = core.findConversation(convId)?.pendingEdit
    if (!p || p.characterId !== characterId) return null
    return `${core.userNameFor(convId)} asked for a new version of the photo you just sent: "${p.ask}". Send it now (add [[PHOTO: ${p.kind === 'selfie' ? 'selfie' : 'photo'} | the same photo, ${p.ask}]]) with a short text.`
  }

  // ---------- living profile pictures ----------
  // An eyes-closed copy of the profile picture, made once, so it can blink.
  const avatarKey = (c) => (c.avatarOverride ? `${c.avatarOverride.length}:${c.avatarOverride.slice(-48)}` : 'auto')
  function blinkFrameOf(c) {
    return c?.blink?.key === avatarKey(c) ? c.blink.src : null
  }
  const blinking = useRef(new Set())
  const blinkWaits = useRef(new Map()).current
  async function ensureBlink(characterId) {
    const c = core.findCharacter(characterId)
    const st = s()
    if (!c || st.livingPhotos === false || isRealPerson(c) || c.avatarSource === 'web' || !canUseReference(st)) return
    const key = avatarKey(c)
    if (c.blink?.key === key || c.blink?.failed === key || blinking.current.size || blinking.current.has(c.id)) return
    blinking.current.add(c.id)
    try {
      const pic = await core.profilePicture(c)
      // The automatic profile photo may still be on its way: try again soon.
      if (!pic) {
        const n = (blinkWaits.get(c.id) ?? 0) + 1
        blinkWaits.set(c.id, n)
        if (n <= 4) window.setTimeout(() => ensureBlink(characterId), 6000 * n)
        return
      }
      const info = {}
      const out = await editWithReference(
        st,
        'Edit this picture so the person has their eyes gently closed, mid-blink. Change nothing else at all: the same framing, pose, expression, lighting, colours, background and style.',
        pic,
        'square',
        info,
      )
      const src = await shrinkImage(out, 384)
      const gen = info.gen && { ...info.gen, brief: 'The blink frame for the living profile picture.', from: 'The profile picture was sent as the reference picture.' }
      await core.patchCharacter(c.id, { blink: { key, src, ...(gen ? { gen } : {}) } })
    } catch {
      await core.patchCharacter(c.id, { blink: { failed: key } })
    } finally {
      blinking.current.delete(c.id)
    }
  }

  // ---------- photo gallery: favourites and albums ----------
  const [gallery, setGalleryState] = useState({ favs: [], albums: [] })
  const galleryRef = useRef(gallery)
  useEffect(() => {
    getDb()
      .then((db) => db.get('meta', 'gallery'))
      .then((rec) => {
        if (!rec) return
        const g = { favs: rec.favs ?? [], albums: rec.albums ?? [] }
        galleryRef.current = g
        setGalleryState(g)
      })
      .catch(() => null)
  }, [])
  async function setGallery(fn) {
    const next = fn(galleryRef.current)
    galleryRef.current = next
    setGalleryState(next)
    await (await getDb()).put('meta', { id: 'gallery', ...next, updatedAt: Date.now(), syncAt: Date.now() })
  }
  const toggleFavourite = (imageId) => setGallery((g) => ({ ...g, favs: g.favs.includes(imageId) ? g.favs.filter((x) => x !== imageId) : [...g.favs, imageId] }))
  async function makeAlbum(name, ids = []) {
    const album = { id: makeId('alb'), name: String(name).trim().slice(0, 40) || 'Album', ids: [...new Set(ids)], at: Date.now() }
    await setGallery((g) => ({ ...g, albums: [...g.albums, album] }))
    return album
  }
  const addToAlbum = (albumId, ids) => setGallery((g) => ({ ...g, albums: g.albums.map((a) => (a.id === albumId ? { ...a, ids: [...new Set([...a.ids, ...ids])] } : a)) }))
  const removeFromAlbum = (albumId, ids) => setGallery((g) => ({ ...g, albums: g.albums.map((a) => (a.id === albumId ? { ...a, ids: a.ids.filter((x) => !ids.includes(x)) } : a)) }))
  const renameAlbum = (albumId, name) => setGallery((g) => ({ ...g, albums: g.albums.map((a) => (a.id === albumId ? { ...a, name: String(name).trim().slice(0, 40) || a.name } : a)) }))
  const deleteAlbum = (albumId) => setGallery((g) => ({ ...g, albums: g.albums.filter((a) => a.id !== albumId) }))

  // ---------- consistent looks ----------
  // A few reference pictures lock how a character looks in every selfie,
  // Storybook picture and comic. Not for real people.
  async function setLook(characterId, sources) {
    const c = core.findCharacter(characterId)
    if (!c || isRealPerson(c)) return
    const refs = []
    for (const src of sources.slice(0, 4)) {
      try {
        refs.push(await shrinkImage(src, 768, 0.86))
      } catch {
        /* skip a picture that will not load */
      }
    }
    if (!refs.length) return core.patchCharacter(characterId, { look: undefined })
    let description = c.look?.description ?? ''
    try {
      description = stripHiddenTags(
        await completeOnce(
          s(),
          'Describe the person in this picture so an artist can draw them the same way every time: apparent age (adult), face shape, eye colour, hair colour, length and style, skin tone, build, notable features and usual style of clothes. One short paragraph, no names.',
          'Describe them.',
          260,
          { image: refs[0], maxAttempts: 3 },
        ),
      )
    } catch {
      /* the pictures alone still lock the look */
    }
    await core.patchCharacter(characterId, { look: { refs, description, at: Date.now() } })
  }
  async function setLookDescription(characterId, description) {
    const c = core.findCharacter(characterId)
    if (c?.look) await core.patchCharacter(characterId, { look: { ...c.look, description } })
  }
  async function profilePictureOf(characterId) {
    const c = core.findCharacter(characterId)
    return c ? core.profilePicture(c) : null
  }
  // Reference pictures for everyone in a chat whose look is locked.
  function lookRefsFor(convId) {
    const conv = core.findConversation(convId)
    const people = (conv?.characterIds ?? []).map((id) => core.findCharacter(id)).filter((c) => c?.look?.refs?.length && !isRealPerson(c))
    return {
      refs: people.flatMap((c) => c.look.refs.slice(0, people.length > 1 ? 2 : 3)).slice(0, 4),
      who: people.map((c) => `${c.name}${c.look.description ? ` (${c.look.description})` : ''}`).join('; '),
    }
  }

  return {
    call,
    gallery,
    toggleFavourite,
    makeAlbum,
    addToAlbum,
    removeFromAlbum,
    renameAlbum,
    deleteAlbum,
    setLook,
    setLookDescription,
    profilePictureOf,
    lookRefsFor,
    blinkFrameOf,
    ensureBlink,
    makeVoiceNote,
    renderVoiceNote,
    playVoiceNote,
    sendVoiceNote,
    canCall,
    startCall,
    ringUser,
    setSleepy,
    wakeTick,
    saveWakeCalls,
    answerCall,
    declineCall,
    missedCall,
    noAnswer,
    closeNoAnswer,
    leaveVoicemail,
    callReply,
    callInstructions,
    callOpener,
    finishCall,
    toggleVideo,
    askDifferentShot,
    claimEdit,
    editPromptLine,
  }
}
