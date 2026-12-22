// App state and every action the screens call. Data lives in IndexedDB
// (characters, conversations, messages, images, audio) and settings live in
// localStorage.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { jsx } from 'react/jsx-runtime'
import {
  getDb,
  makeId,
  slugify,
  messageText,
  withNewVersion,
  loadSettings,
  saveSettings,
  parseRoute,
  routeHash,
  makeTimer,
  planBanter,
  mentions,
  generateReply,
  makeRegenPlan,
  extractRemoveTags,
  confirmedRemovals,
  limitRemovals,
  removalLine,
  hasUsableModel,
  completeOnce,
  draftFromText,
  PREMADES,
  fileToDataUrl,
  checkKey,
  runConnectionTest,
  hasSpeechRecognition,
  startListening,
  unlockSpeech,
  extractMood,
  stripHiddenTags,
  attemptLabel,
  imagePrompt,
  clip,
  ProviderError,
} from './main.js'
import { diag } from './diagnostics.js'
import { recall, recallPrompt } from './recall.js'
import { speak, stopVoice, unlockAudio, playBlob } from './voice.js'
import { makeImage, makePhoto, imageRecordSrc, genWith, noteGen, editWithReference, shrinkImage, adultImagesReady } from './images.js'
import { stripEmotionCues } from './emotions.js'
import { applyLookTraining, mergeLook, mergeScene, blankLook, blankScene } from './looktrain.js'
import { EXTRACT_SYSTEM, extractionUser, parseExtraction, templatePrompt, matchCharacters } from './smartimagine.js'
import { tooSimilar, strongerRegen } from './regenvar.js'
import { blankVoice, parseVoiceBundle } from './hdvoice.js'
import { prepareImagePrompt } from './promptdedupe.js'
import { collectionEntry } from './collection.js'
import { sceneOf } from './storybookshare.js'
import { blankArc, arcPrompt, advanceArc, patchBeat } from './storyarcs.js'
import { characterDraftPrompt, parseCharacterDraft, profileForRefine, mergeCharacterDraft } from './chargen.js'
import { addAlbum, renameAlbum as renameAlbumList, deleteAlbum as deleteAlbumList, copyPhotos, movePhotos } from './storyalbums.js'
import { characterImagePrompt } from './adultimages.js'
import { adultGenerationProblem, chatSafetyProblem, isMinorCharacter, minorPictureLine, pictureSafetyProblem, sensorySafetyProblem, skipAdultImageServices } from './minors.js'
import { guessMood } from './mood.js'
import { closeTopmost } from './backstack.js'
import { applyAppearance, applyDiscreet, watchSystemTheme } from './appearance.js'
import { setHapticsLevel } from './haptics.js'
import { GAMES } from './games/engine.js'
import { availability, replyPlan, spontaneousChance, defaultSchedule, generateSchedule, niceTime, zoneOf, zoneOffset, shiftSchedule } from './schedule.js'
import { messageTone, systemNotification, askPermission, setBadge, inQuietHours, VIBES, inNight, holdForMorning, readMorning, writeMorning, morningGroups } from './notify.js'
import { buzz } from './haptics.js'
import { extractTextingTags, splitBurst, burstGap, typoRate, makeTypo, textingInstructions } from './texting.js'
import { findGif } from './gifs.js'
import { newlyUnlocked } from './achievements.js'
import { useLife, extractStoryTags } from './life.js'
import { useWorld } from './world.js'
import { useStory } from './story.js'
import { useLives } from './lives.js'
import { useCast } from './cast.js'
import { useStudio } from './studio.js'
import { effectFor, effectName, playEffect } from './effects.js'
import { useMedia } from './media.js'
import { useArt } from './art.js'
import { loadAudio } from './voicenotes.js'
import { useSync, noteDeleted } from './sync.js'
import { replyRecord, saveReplyInfo, holdPending, takePending, loadReplyIndex } from './replyinfo.js'
import { modelKey, localEntry } from './main.js'
import { replyCapWords, keepsNonSexual, isRealPerson, isSexualNote, BUNDLED_AVATARS, bundledAvatarUrl, buildSystemPrompt, buildHistoryMessages, getAvatarBlob, dbWasFresh, isPremadeId, isOwnMessage } from './main.js'
import { useAutoBackup, restoreIfEmpty, takeRestoreNote } from './autobackup.js'
import { useDriveBackup } from './drivebackup.js'
import { useAppLock, hidesPreviews } from './applock.js'
import { introLines, fillNames } from './intro.js'

export const AppContext = createContext(null)
export function useApp() {
  const value = useContext(AppContext)
  if (!value) throw Error('useApp outside provider')
  return value
}

export const PIN_LIMIT = 5
const gifBusy = new Set()

const DAILY_MOMENTS = [
  'Something small and specific happened to you today (funny, annoying, sweet or strange). Text {user} about it like you would a close friend.',
  'Ask {user} a fun, slightly unexpected question to get a conversation going.',
  'Something you saw today reminded you of {user}. Tell them what it was and why.',
  'Share a tiny win or a tiny disaster from your day with {user}.',
  'Send {user} a would-you-rather that fits your personality.',
  'You have a spare minute and you are a little bored. Text {user} something playful.',
  'Ask {user} how their day is going, mentioning something you remember about them.',
]

export const SENSES = {
  see: { label: 'See', icon: '👁️', guide: 'sight: colours, light and shadow, shapes, textures you can make out, movement, tiny details, how it looks up close and from across the room' },
  smell: { label: 'Smell', icon: '👃', guide: 'smell: every layered note from the first hit to the faint undertones, how strong it is, how it changes as you lean closer, how it clings to the air, skin and clothes, and what it reminds you of' },
  taste: { label: 'Taste', icon: '👅', guide: 'taste: flavour notes, texture on the tongue, temperature, aftertaste, and if the subject is not food, the taste it leaves in the air and at the back of your throat' },
  touch: { label: 'Touch', icon: '✋', guide: 'touch: temperature, texture, weight, pressure, moisture, give and resistance, how it feels against fingertips, palms and skin' },
  hear: { label: 'Hear', icon: '👂', guide: 'hearing: every sound, near and far, volume, rhythm, pitch, echoes, the small noises under the obvious ones' },
}

// Sensory notes from older versions were a single {sense, text}.
export function normalizeNote(n, i = 0) {
  if (n.versions) return n
  return {
    id: n.id ?? `legacy-${i}-${n.createdAt ?? 0}`,
    sense: n.sense,
    detail: 0,
    intensity: 0,
    versions: [{ text: n.text ?? '', detail: 0, intensity: 0, createdAt: n.createdAt ?? 0 }],
    versionIndex: 0,
  }
}
export function signed(n) {
  return n > 0 ? `+${n}` : String(n)
}
function detailWords(level) {
  return Math.max(25, Math.round(320 * Math.pow(1.6, level)))
}
function detailInstruction(level, words) {
  if (level === 0) return `Length: about ${words} words, in 3 or 4 dense paragraphs.`
  if (level < 0)
    return `Detail level ${level} (below normal): keep it short, about ${words} words. Only the most essential impressions, nothing extra.`
  return `Detail level +${level} (above normal): about ${words} words. Zoom in further than any earlier version: finer and finer details, more layers, more nuance, more of how it changes moment to moment.`
}
const INTENSITY_WORDS = ['a barely-there hint', 'faint', 'soft', 'mild', 'normal', 'strong', 'intense', 'overpowering', 'overwhelming', 'all-consuming']
function intensityInstruction(level) {
  if (level === 0) return ''
  const word = INTENSITY_WORDS[Math.max(0, Math.min(INTENSITY_WORDS.length - 1, 4 + level))]
  return level > 0
    ? `Intensity level +${level}: every sensation is stronger, sharper and more vivid than a normal description. Overall feel: ${word}${level > 5 ? `, pushed ${level - 5} steps past even that` : ''}.`
    : `Intensity level ${level}: every sensation is subtler, gentler and quieter than a normal description. Overall feel: ${word}${level < -4 ? `, pulled ${-level - 4} steps fainter still` : ''}.`
}

// Hidden [[PHOTO: selfie|photo | what it shows]] tags from characters.
export function extractPhoto(text) {
  const m = /\[\[\s*PHOTO\s*:([^\]]*)\]\]/i.exec(text ?? '')
  if (!m) return null
  const [rawKind = '', ...rest] = m[1].split('|')
  const kind = /together|both|\bus\b|couple|with you/i.test(rawKind) ? 'together' : /self|mirror|me\b/i.test(rawKind) ? 'selfie' : 'photo'
  const brief = rest.join('|').trim() || rawKind.trim()
  return { kind, brief: brief.slice(0, 600) }
}

// Character fields that only change in the background or on the contact card.
const LIVE_FIELDS = ['stories', 'storyAt', 'growth', 'growthAt', 'growthHistory', 'grows', 'label', 'memory', 'blink', 'look', 'status']
const PHOTO_STYLE =
  'Photorealistic, real photograph taken on a smartphone camera, natural lighting, true-to-life skin and materials, slight phone-camera grain, candid and believable. Not an illustration, painting, anime or 3D render. No text, captions or watermarks. Any person shown is an adult.'

// Hidden [[GAME: type | difficulty | speed | goal]] tags from characters.
export function extractGame(text) {
  const m = /\[\[\s*GAME\s*:([^\]]*)\]\]/i.exec(text ?? '')
  if (!m) return null
  const [rawType = '', rawDiff = '', rawSpeed = '', ...goal] = m[1].split('|').map((x) => x.trim())
  const type = (rawType.toLowerCase().match(/tap|hold|swipe|trace|surge/) ?? [])[0]
  if (!type) return null
  const num = (v) => Math.max(1, Math.min(10, Number(/\d+/.exec(v)?.[0]) || 5))
  return { type, difficulty: num(rawDiff), speed: num(rawSpeed), goal: goal.join(' | ').replace(/^["“']|["”']$/g, '').slice(0, 140) }
}

function sortByTime(list) {
  return [...list].sort((a, b) => a.createdAt - b.createdAt)
}

export function AppProvider({ children }) {
  const [characters, setCharactersState] = useState([])
  const [conversations, setConversationsState] = useState([])
  const [messages, setMessagesState] = useState([])
  const [images, setImagesState] = useState([])
  const [collection, setCollectionState] = useState([])
  const [settings, setSettingsState] = useState(() => loadSettings())
  const [ready, setReady] = useState(false)
  const [banner, setBanner] = useState(null)
  const [typing, setTyping] = useState(null)
  const [listening, setListening] = useState(false)
  const [voiceSession, setVoiceSession] = useState(false)
  const [notice, setNotice] = useState(null)
  const [toast, setToastState] = useState(null)
  const toastRef = useRef(null)
  toastRef.current = toast
  const lifeRef = useRef(null)
  const worldRef = useRef(null)
  const storyRef = useRef(null)
  const livesRef = useRef(null)
  const castRef = useRef(null)
  const studioRef = useRef(null)
  const mediaRef = useRef(null)
  const recallRef = useRef(new Map()) // convId → { at, characterId, moments }
  const [busy, setBusyState] = useState({})
  const [route, setRoute] = useState(() => parseRoute(window.location.hash))
  const [focus, setFocus] = useState(null)
  const [activeGame, setActiveGame] = useState(null)
  const [replyDraft, setReplyDraft] = useState(null)

  const settingsRef = useRef(settings)
  const charactersRef = useRef(characters)
  const conversationsRef = useRef(conversations)
  const messagesRef = useRef(messages)
  const imagesRef = useRef(images)
  const collectionRef = useRef(collection)
  const lastPromptRef = useRef('')
  const sceneTrainRef = useRef(blankScene())
  const [sceneTrain, setSceneTrain] = useState(blankScene())
  const routeRef = useRef(route)
  const tokenRef = useRef(0)
  const typingTimerRef = useRef(0)
  const toastTimerRef = useRef(0)
  const textMeRef = useRef(async () => {})
  const stopListenRef = useRef(null)
  const preloadsRef = useRef(new Map())
  const busyRef = useRef({})
  const banterTimer = useRef(
    makeTimer({ set: (fn, ms) => window.setTimeout(fn, ms), clear: (id) => window.clearTimeout(id) }),
  )

  settingsRef.current = settings
  charactersRef.current = characters
  conversationsRef.current = conversations
  messagesRef.current = messages
  imagesRef.current = images
  collectionRef.current = collection
  routeRef.current = route

  // ---------- small helpers ----------
  function commitSettings(next) {
    settingsRef.current = next
    setSettingsState(next)
    saveSettings(next)
  }
  function setCharacters(list) {
    charactersRef.current = list
    setCharactersState(list)
  }
  function setConversations(list) {
    conversationsRef.current = list
    setConversationsState(list)
  }
  function setMessages(list) {
    messagesRef.current = list
    setMessagesState(list)
  }
  function setImages(list) {
    imagesRef.current = list
    setImagesState(list)
  }
  function setCollection(list) {
    collectionRef.current = list
    setCollectionState(list)
  }
  function collectionSrc(row) {
    if (row.src) return row.src
    if (row.blob instanceof Blob && row.blob.size) return URL.createObjectURL(row.blob)
    return row.dataUrl || ''
  }
  async function rememberGenerated(record) {
    if (!record?.id) return
    const prompt = record.gen?.prompt || record.prompt
    if (prompt) {
      lastPromptRef.current = prompt
      try {
        await (await getDb()).put('meta', { id: 'lastImagePrompt', prompt, characterId: record.from || record.characterId || '', conversationId: record.conversationId || '', at: Date.now() })
      } catch {
        /* last prompt is only a convenience */
      }
    }
    const entry = collectionEntry(record, { scene: sceneOf(record) })
    if (!entry.blob && !entry.dataUrl) return
    await (await getDb()).put('collection', entry)
    const withSrc = { ...entry, src: collectionSrc(entry) }
    setCollection(collectionRef.current.some((r) => r.id === entry.id) ? collectionRef.current.map((r) => (r.id === entry.id ? withSrc : r)) : [...collectionRef.current, withSrc])
  }
  function setBusy(key, value) {
    const next = { ...busyRef.current }
    if (value) next[key] = value
    else delete next[key]
    busyRef.current = next
    setBusyState(next)
  }
  // A toast can carry one action, like Undo.
  function showToast(text, ms = 2600, action = null) {
    window.clearTimeout(toastTimerRef.current)
    setToastState(text && action ? { text, action } : text)
    if (text) toastTimerRef.current = window.setTimeout(() => setToastState(null), action ? Math.max(ms, 5000) : ms)
  }
  function fail(err, fallback = 'Something went wrong.') {
    const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : fallback
    setNotice(msg || fallback)
  }
  function currentChatId() {
    return routeRef.current.name === 'chat' ? routeRef.current.id : null
  }
  // Navigation works like an app, not a web page: moving between screens
  // never piles up browser history. The back arrow and the phone's back key
  // step out of the current screen; a chat always backs out to the list.
  const navStack = useRef([])
  function showRoute(next) {
    const hash = routeHash(next)
    try {
      if (history.state?.app === 'top') history.replaceState({ app: 'top' }, '', hash)
      else {
        history.replaceState({ app: 'base' }, '', hash)
        history.pushState({ app: 'top' }, '', hash)
      }
    } catch {
      /* ignore */
    }
    routeRef.current = parseRoute(hash)
    setRoute(routeRef.current)
  }
  function go(next) {
    const cur = routeRef.current
    if (next.name === 'list' || next.name === 'chat') navStack.current = []
    else if (routeHash(cur) !== routeHash(next)) navStack.current = [...navStack.current, cur].slice(-20)
    showRoute(next)
  }
  // Open a chat with one of its windows already up (a date, a game, …).
  const pendingOpen = useRef(null)
  function openChatWindow(convId, win) {
    pendingOpen.current = { convId, win, at: Date.now() }
    go({ name: 'chat', id: convId, tab: 'chat' })
  }
  function takePendingOpen(convId) {
    const p = pendingOpen.current
    if (!p || p.convId !== convId || Date.now() - p.at > 5000) return null
    pendingOpen.current = null
    return p.win
  }
  function parentOf(r) {
    if (r.name === 'chat') return { name: 'list' }
    if (r.name === 'contact') return { name: 'contacts' }
    if (r.name === 'edit' || r.name === 'import') return { name: 'contacts' }
    return { name: 'list' }
  }
  // Returns false when already on the conversation list.
  function back() {
    const cur = routeRef.current
    if (cur.name === 'list') return false
    let prev = cur.name === 'chat' ? null : navStack.current.pop()
    while (prev && routeHash(prev) === routeHash(cur)) prev = navStack.current.pop()
    if (prev?.name === 'chat' && cur.name !== 'chat') {
      showRoute(prev)
      return true
    }
    showRoute(prev ?? parentOf(cur))
    if (!prev || prev.name === 'list') navStack.current = []
    return true
  }
  function interrupt() {
    tokenRef.current += 1
    banterTimer.current.cancel()
    window.clearTimeout(typingTimerRef.current)
    stopVoice()
  }
  function findCharacter(id) {
    return charactersRef.current.find((c) => c.id === id)
  }
  // Your name in a chat: the persona picked for it, or your display name.
  function personaFor(convId) {
    const st = settingsRef.current
    const id = (convId && findConversation(convId)?.personaId) || st.defaultPersonaId
    return (st.personas ?? []).find((p) => p.id === id) ?? null
  }
  function userNameFor(convId) {
    return personaFor(convId)?.name?.trim() || settingsRef.current.displayName || 'You'
  }
  function findConversation(id) {
    return conversationsRef.current.find((c) => c.id === id)
  }
  function findMessage(id) {
    return messagesRef.current.find((m) => m.id === id)
  }
  function memberIds(convId) {
    return findConversation(convId)?.characterIds ?? []
  }
  function conversationMessages(convId) {
    return sortByTime(messagesRef.current.filter((m) => m.conversationId === convId))
  }

  // ---------- persistence ----------
  // The in-memory copy changes first, then it is saved, so a second change
  // made while the first is still being written builds on it instead of
  // overwriting it with an older copy.
  async function putCharacter(input) {
    // When it last changed, so Drive sync knows which copy is newer.
    const character = { ...input, syncAt: Date.now() }
    const list = charactersRef.current.some((c) => c.id === character.id)
      ? charactersRef.current.map((c) => (c.id === character.id ? character : c))
      : [...charactersRef.current, character]
    setCharacters(list)
    await (await getDb()).put('characters', character)
  }
  async function putConversation(input) {
    const conv = { ...input, syncAt: Date.now() }
    const list = [conv, ...conversationsRef.current.filter((c) => c.id !== conv.id)]
    list.sort((a, b) => b.updatedAt - a.updatedAt)
    setConversations(list)
    await (await getDb()).put('conversations', conv)
  }
  async function patchConversation(id, patch) {
    const conv = findConversation(id)
    if (conv) await putConversation({ ...conv, ...patch })
  }
  async function putMessage(input, touchConversation = true) {
    const message = { ...input, syncAt: Date.now() }
    setMessages(
      messagesRef.current.some((m) => m.id === message.id)
        ? messagesRef.current.map((m) => (m.id === message.id ? message : m))
        : [...messagesRef.current, message],
    )
    await (await getDb()).put('messages', message)
    if (!touchConversation) return
    const conv = findConversation(message.conversationId)
    if (!conv) return
    const unread = currentChatId() === conv.id ? 0 : conv.unread + Number(message.sender === 'character')
    const version = message.versions[message.versionIndex]
    await putConversation({
      ...conv,
      preview: previewOf(message),
      updatedAt: message.createdAt,
      unread,
      archived: false,
      ...(version?.mood ? { mood: version.mood, events: version.events ?? '' } : {}),
    })
  }
  async function updateMessage(id, fn, touchConversation = false) {
    const m = findMessage(id)
    if (!m) return null
    const next = fn(m)
    if (!next) return null
    await putMessage(next, touchConversation)
    return next
  }
  async function deleteMessagesWhere(predicate) {
    const db = await getDb()
    const doomed = messagesRef.current.filter(predicate)
    for (const m of doomed) await db.delete('messages', m.id)
    noteDeleted('messages', doomed.map((m) => m.id))
    setMessages(messagesRef.current.filter((m) => !predicate(m)))
    return doomed
  }
  async function refreshPreview(convId) {
    const conv = findConversation(convId)
    if (!conv) return
    const last = conversationMessages(convId).filter((m) => m.sender !== 'sensory').at(-1)
    await putConversation({ ...conv, preview: last ? previewOf(last) : '', updatedAt: last?.createdAt ?? conv.updatedAt })
  }
  function previewOf(m) {
    if (m.forward) return `Forwarded: ${m.forward.text}`
    if (m.unsent) return m.sender === 'user' ? 'You unsent a message' : 'Unsent a message'
    const v = m.versions?.[m.versionIndex ?? 0] ?? {}
    const text = stripHiddenTags(messageText(m))
    if (m.gift) return `${m.gift.emoji ?? '🎁'} ${m.gift.name}${m.gift.note ? `: ${m.gift.note}` : ''}`
    if (m.voicemail) return '📞 Voicemail'
    if (m.hidden || v.hidden) return '🫧 Sent with invisible ink'
    if (m.viewOnce || v.photo?.viewOnce) return '1️⃣ Photo'
    if (m.voiceNote || v.voice?.status === 'ready') return `🎤 Voice message${(m.voiceNote ?? v.voice)?.duration ? ` (${Math.round((m.voiceNote ?? v.voice).duration)}s)` : ''}`
    if (m.call) return text.split('.')[0]
    if (text) return text
    if (m.sticker) return `${m.sticker} Sticker`
    if (m.gif || v.gif) return 'GIF'
    if (v.song) return `🎵 ${v.song.artist ? `${v.song.artist} – ` : ''}${v.song.title}`
    if (v.location) return `📍 ${v.location.name}`
    return text
  }

  // ---------- history used for prompts ----------
  function recentHistory(convId, before) {
    return messagesRef.current
      .filter((m) => m.conversationId === convId && (before == null || m.createdAt < before))
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(-(settingsRef.current.historyLength ?? 40))
  }
  // Batch 10: how much of the AI's window each part of a prompt takes.
  function promptBudget(convId, characterId) {
    const st = settingsRef.current
    const character = findCharacter(characterId)
    if (!character) return null
    const userName = userNameFor(convId)
    const ctx = promptContext(convId, characterId)
    const history = recentHistory(convId)
    const system = buildSystemPrompt({ character, capWords: replyCapWords(character, st), others: charactersRef.current, userName, history, autoRemove: ctx.autoRemove, participants: ctx.participants, pinned: ctx.pinned, memory: ctx.memory, photos: st.photos, moodTags: st.moodTags, games: st.games !== false, extras: ctx.extras })
    const chat = buildHistoryMessages({ character, characters: charactersRef.current, userName, history })
      .map((m) => (typeof m.content === 'string' ? m.content : ''))
      .join('\n')
    const len = (x) => (x ? String(x).length : 0)
    const lists = (keys) => keys.reduce((n, k) => n + (ctx.memory?.[k] ?? []).reduce((a, x) => a + len(x) + 3, 0), 0)
    const first = character.name.split(' ')[0]
    const pinned = (ctx.pinned ?? []).map((p) => (typeof p === 'string' ? p : p?.text ?? ''))
    const extras = (ctx.extras ?? []).filter(Boolean)
    const parts = [
      { id: 'persona', label: `Who ${first} is`, chars: len(character.persona) },
      { id: 'self', label: `What ${first} remembers about themselves`, chars: lists(['selfAll', 'selfLooks', 'selfBody', 'selfChat']) },
      { id: 'you', label: 'What they remember about you', chars: lists(['userAll', 'userChat', 'global']) },
      { id: 'pinned', label: 'Pinned memories', chars: pinned.reduce((n, p) => n + len(p) + 3, 0) },
      {
        id: 'extras',
        label: 'Extras: their life, the world, story, games and tools',
        chars: extras.reduce((n, x) => n + len(x) + 2, 0),
        items: extras
          .map((x) => ({ text: clip(String(x).split('\n')[0], 70), chars: len(x) }))
          .sort((a, b) => b.chars - a.chars)
          .slice(0, 8),
      },
      { id: 'chat', label: `The chat itself (last ${history.length} messages)`, chars: len(chat) },
    ]
    const known = parts.filter((p) => p.id !== 'chat').reduce((n, p) => n + p.chars, 0)
    parts.splice(1, 0, { id: 'rules', label: 'Rules and how to text', chars: Math.max(0, len(system) - known) })
    const model = st.models?.find((m) => m.enabled && st.keys?.[m.provider]?.trim())?.id ?? ''
    return { parts, chars: len(system) + len(chat), model, historyLength: st.historyLength ?? 40 }
  }
  // ---------- smart model picker ----------
  // Big moments get your best model; small talk the fastest one.
  const BIG_MOMENT = /\b(love|loved|kiss|kissed|marry|married|propose|wedding|pregnant|baby|die|died|dying|death|dead|kill|killed|funeral|hospital|cancer|sorry|forgive|betray\w*|cheat\w*|secret|truth|confess\w*|goodbye|divorce|break up|broke up|scared|afraid|terrified|hate|crying|tears|hurt|miss you|forever|promise|alone|lonely|help me)\b/i
  function momentTier(convId, opts = {}) {
    if (settingsRef.current.modelPicker !== 'smart') return undefined
    if (opts.mode === 'spontaneous' && !opts.keep) return 'fast'
    const conv = findConversation(convId)
    const last = conversationMessages(convId)
      .filter((m) => m.sender === 'user')
      .at(-1)
    const text = last ? stripHiddenTags(messageText(last)).trim() : ''
    if (conv?.activeDate || text.length >= 220 || BIG_MOMENT.test(text)) return 'best'
    if (opts.mode === 'regen') return undefined
    if (text.length <= 60) return 'fast'
    return undefined
  }

  // ---------- long memory ----------
  // Every older message this character shared with you (this chat and any
  // other chat they're in), minus what the prompt already has.
  function memoryPool(convId, characterId) {
    const recent = new Set(recentHistory(convId).map((m) => m.id))
    const convs = new Map(conversationsRef.current.filter((c) => c.id === convId || (c.characterIds ?? []).includes(characterId)).map((c) => [c.id, c]))
    const pool = []
    for (const m of messagesRef.current) {
      if (!convs.has(m.conversationId) || recent.has(m.id) || (m.sender !== 'user' && m.sender !== 'character')) continue
      const text = stripHiddenTags(messageText(m)).trim()
      if (!text) continue
      pool.push({
        id: m.id,
        createdAt: m.createdAt,
        who: m.sender === 'user' ? userNameFor(m.conversationId) : findCharacter(m.characterId)?.name ?? 'Someone',
        text,
        where: m.conversationId === convId ? undefined : 'in another chat',
      })
    }
    return pool.sort((a, b) => a.createdAt - b.createdAt)
  }
  function longMemory(convId, characterId) {
    if (settingsRef.current.longMemory === false || !characterId) return []
    const last = recentHistory(convId)
      .filter((m) => m.sender === 'user' || m.sender === 'character')
      .slice(-4)
    const query = last.map((m, i) => ({ text: stripHiddenTags(messageText(m)), weight: m.sender === 'user' && i === last.length - 1 ? 2 : i >= last.length - 2 ? 1.2 : 1 }))
    const moments = recall(memoryPool(convId, characterId), query, { k: 4 })
    recallRef.current.set(convId, { at: Date.now(), characterId, moments })
    return moments
  }
  function lastRecall(convId) {
    return recallRef.current.get(convId) ?? null
  }
  function searchMemory(convId, characterId, text) {
    return recall(memoryPool(convId, characterId), [{ text, weight: 1 }], { k: 6 })
  }
  function memoryPoolSize(convId, characterId) {
    return memoryPool(convId, characterId).length
  }
  function pinnedNotes(convId) {
    const names = (id) => (id ? findCharacter(id)?.name ?? 'Someone' : userNameFor(convId))
    return conversationMessages(convId)
      .filter((m) => m.pinned)
      .map((m) => `${m.sender === 'user' ? names(null) : names(m.characterId)}: ${clip(stripHiddenTags(messageText(m)), 320)}`)
  }
  function promptContext(convId, characterId, opts = {}) {
    const ids = memberIds(convId)
    const st = settingsRef.current
    const userName = userNameFor(convId)
    const extras = []
    if (!opts.call && characterId && situationOf(convId, characterId) === 'texting' && st.textingExtras !== false)
      extras.push(
        textingInstructions({
          userName,
          bursts: st.bursts !== false,
          gifs: st.gifsFromCharacters !== false,
          voiceNotes: st.voiceNotes ?? 'sometimes',
          calls: st.incomingCalls !== false && ids.length === 1,
          effects: st.screenEffects !== false,
          choices: st.storyChoices !== false,
        }),
      )
    const c = characterId ? findCharacter(characterId) : null
    if (c?.styleNotes?.length && st.learnStyle !== false)
      extras.push(`How ${userName} likes you to text (learned from their 👍 and 👎; follow it, without changing who you are):\n${c.styleNotes.map((n) => `- ${n}`).join('\n')}`)
    const today = localDay().slice(5)
    if (c?.birthday && c.birthday.slice(-5) === today) extras.push('Today is your birthday.')
    if (st.userBirthday && st.userBirthday.slice(-5) === today) extras.push(`Today is ${userName}'s birthday.`)
    extras.push(...(lifeRef.current?.promptExtras(convId, characterId) ?? []))
    extras.push(...(worldRef.current?.promptExtras(convId, characterId, { call: !!opts.call }) ?? []))
    extras.push(...(storyRef.current?.storyExtras(convId, characterId) ?? []))
    if (c) extras.push(...arcPrompt(c))
    extras.push(...(livesRef.current?.livesExtras(convId, characterId) ?? []))
    extras.push(...(castRef.current?.castExtras(convId, characterId) ?? []))
    extras.push(...(studioRef.current?.studioExtras(convId, characterId) ?? []))
    const edit = !opts.call && characterId ? mediaRef.current?.editPromptLine(convId, characterId) : null
    if (edit) extras.push(edit)
    if (characterId && opts.recall !== false) {
      const moments = longMemory(convId, characterId)
      if (moments.length) extras.push(recallPrompt(moments, { userName }))
    }
    const lastSaid = conversationMessages(convId).filter((m) => m.sender !== 'system').at(-1)
    if (!opts.call && lastSaid?.sender === 'user' && lastSaid.viewOnce && lastSaid.image)
      extras.push(`${userName} just sent you a view-once photo: you get one look before it disappears, so react to it now. You may tease them about why it had to be view-once.`)
    else if (!opts.call && lastSaid?.sender === 'user' && lastSaid.image)
      extras.push(`${userName} just sent you a photo. Look at it closely and react to specific details you notice (what they're wearing, the food, the view, the mess, the expression), the way a real person texting back would. Never describe it like a caption.`)
    return {
      autoRemove: st.autoRemoveCharacters !== false,
      participants: ids.map((id) => findCharacter(id)).filter(Boolean),
      pinned: pinnedNotes(convId),
      memory: characterId ? memoryText(convId, characterId) : undefined,
      extras,
    }
  }
  function onModels(models, authFailed) {
    const keyStatus = { ...settingsRef.current.keyStatus }
    for (const p of authFailed) keyStatus[p] = 'invalid'
    commitSettings({ ...settingsRef.current, models, keyStatus })
  }

  // ---------- removals and hidden tags ----------
  async function removeMember(convId, characterId, line) {
    const conv = findConversation(convId)
    if (!conv || conv.characterIds.length <= 1 || !conv.characterIds.includes(characterId)) return false
    await putConversation({ ...conv, characterIds: conv.characterIds.filter((id) => id !== characterId) })
    const now = Date.now()
    await putMessage({
      id: makeId('m'),
      conversationId: convId,
      sender: 'system',
      versions: [{ text: line, createdAt: now }],
      versionIndex: 0,
      createdAt: now,
    })
    return true
  }
  // Pulls the hidden REMOVE and MOOD tags out of a reply and acts on them.
  async function finalizeReply(convId, rawIn) {
    const story = extractStoryTags(rawIn)
    const tags = extractTextingTags(story.text)
    const raw = tags.text
    const removal = extractRemoveTags(raw)
    if (settingsRef.current.autoRemoveCharacters !== false) {
      const people = promptContext(convId).participants.map((c) => ({ id: c.id, name: c.name }))
      const gone = limitRemovals(confirmedRemovals(removal.tags, people), memberIds(convId))
      for (const g of gone) await removeMember(convId, g.id, removalLine(g.name, g.reason))
    }
    const game = extractGame(raw)
    let photo = settingsRef.current.photos !== false ? extractPhoto(raw) : null
    // "Put me in Paris": your latest photo, changed the way you asked.
    if (!photo && tags.editPhoto && settingsRef.current.photos !== false) {
      const yours = conversationMessages(convId).slice(-8).reverse().find((m) => m.sender === 'user' && m.image && !m.viewOnce)
      if (yours) photo = { kind: 'photo', brief: tags.editPhoto, ask: tags.editPhoto, editUser: yours.id }
    }
    const mood = extractMood(removal.text)
    const bare = stripHiddenTags(mood.text)
    const text = stripEmotionCues(bare)
    const voiceScript = bare !== text ? bare : undefined
    const guessed = mood.mood ? null : guessMood(text)
    return {
      text,
      voiceScript,
      game,
      photo,
      mood: mood.mood || guessed?.mood || '',
      events: mood.events || guessed?.events || '',
      react: tags.react,
      song: tags.song,
      location: tags.location,
      gif: tags.gif,
      later: tags.later,
      seen: tags.seen,
      unsend: tags.unsend,
      voice: tags.voice && !!text,
      call: tags.call,
      scene: story.scene,
      effect: effectName(tags.effect) || (settingsRef.current.autoEffects !== false ? effectFor(text) : null),
      hidden: !!tags.hidden,
      viewOnce: !!tags.viewOnce && !!photo,
      hesitate: !!tags.hesitate,
      status: tags.status,
      countdown: tags.countdown,
      finger: !!tags.finger,
      choices: tags.choices,
      link: tags.link,
      clue: tags.clue,
      lists: tags.lists,
      people: tags.people,
      poll: tags.poll,
      sticker: tags.sticker,
      meme: tags.meme,
      dump: tags.dump,
      clip: tags.clip,
      doodle: tags.doodle,
      editPhoto: tags.editPhoto,
      secret: !!tags.secret,
      outfit: tags.outfit,
    }
  }
  // Before a reply goes out: a quick check against what's known (names,
  // relationships, places, things said before). It fixes slips and leaves
  // everything else alone. Returns { before, fixed, why } or null.
  async function continuityCheck(convId, characterId, raw, ctx) {
    const st = settingsRef.current
    if (st.continuityCheck === false || !hasUsableModel(st)) return null
    const text = String(raw ?? '')
    const plain = stripHiddenTags(text)
    const c = findCharacter(characterId)
    if (!c || plain.length < 12) return null
    // Only worth a check when the reply names someone or something, or has numbers.
    const specific = /\d/.test(plain) || /(?:[^.!?\s]\s+)[A-Z][\p{L}'-]{2,}/u.test(plain)
    const user = userNameFor(convId)
    const mem = ctx?.memory ?? {}
    const facts = [
      ...[...(mem.selfAll ?? []), ...(mem.selfChat ?? []), ...(mem.selfLooks ?? [])].map((t) => `About ${c.name}: ${t}`),
      ...[...(mem.userAll ?? []), ...(mem.userChat ?? []), ...(mem.global ?? [])].map((t) => `About ${user}: ${t}`),
      ...(ctx?.pinned ?? []).map((p) => `Pinned: ${typeof p === 'string' ? p : p?.text ?? ''}`),
      ...(c.cast ?? []).map((p) => `In ${c.name}'s life: ${p.name}, ${p.role}`),
    ].filter((f) => f.length > 12)
    if (!specific || !facts.length) return null
    const recent = conversationMessages(convId)
      .filter((m) => m.sender !== 'sensory')
      .slice(-24)
      .map((m) => `${m.sender === 'user' ? user : m.sender === 'system' ? 'Story' : findCharacter(m.characterId)?.name ?? 'Someone'}: ${clip(stripHiddenTags(messageText(m)), 300)}`)
      .join('\n')
    const prompt = `Known facts:\n${facts.slice(-60).map((f) => `- ${f}`).join('\n')}\n\nRecent chat:\n${recent}\n\n${c.name}'s next text, not sent yet:\n${text}\n\nDoes the next text contradict a known fact or something said earlier (a wrong name, relationship, place, age, date, job, or detail)? Style, mood and new information are fine; only real contradictions count.\nReturn JSON only: {"ok":true} or {"ok":false,"why":"the slip, in a few words","fixed":"the whole text with only the slip corrected, everything else word for word, including any [[...]] tags"}`
    try {
      const out = await Promise.race([
        completeOnce(st, `You check a character's next text message for continuity slips against what's already known. Reply with JSON only.`, prompt, 700, {
          temperature: 0,
          maxAttempts: 1,
          tier: 'fast',
          validate: (v) => {
            try {
              return typeof JSON.parse(v.slice(v.indexOf('{'), v.lastIndexOf('}') + 1)).ok === 'boolean'
            } catch {
              return false
            }
          },
        }),
        new Promise((_, no) => window.setTimeout(() => no(new Error('slow')), 7000)),
      ])
      const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
      const fixed = String(j.fixed ?? '').trim()
      if (j.ok !== false || !fixed || fixed === text.trim() || fixed.length < plain.length * 0.5) return null
      diag('ok', `Continuity check fixed ${c.name}'s reply`, { why: clip(String(j.why ?? ''), 160) })
      return { before: text, fixed, why: clip(String(j.why ?? ''), 200) }
    } catch {
      return null
    }
  }

  // Song, place and GIF cards that ride along with a version of a message.
  function cardsOf(final) {
    return {
      ...(final.voice && settingsRef.current.voiceNotes !== 'off' ? { voice: { status: 'pending' } } : {}),
      ...(final.song ? { song: final.song } : {}),
      ...(final.location ? { location: final.location } : {}),
      ...(final.gif ? { gif: { ...final.gif, status: 'loading' } } : {}),
      ...(final.link ? { link: final.link } : {}),
      ...(final.clue ? { clue: final.clue } : {}),
      ...(final.lists?.length ? { lists: final.lists } : {}),
      ...(final.stickerValue ? { sticker: final.stickerValue } : {}),
      ...(final.meme && settingsRef.current.memes !== false ? { meme: { ...final.meme, status: 'loading' } } : {}),
      ...(final.dump && settingsRef.current.photos !== false
        ? { dump: { items: final.dump.map((b) => ({ brief: b.replace(/^selfie\s*:\s*/i, ''), kind: /^selfie\s*:/i.test(b) ? 'selfie' : 'photo', status: 'developing' })) } }
        : {}),
      ...(final.clip && settingsRef.current.clips !== false ? { clip: { action: final.clip, status: 'developing' } } : {}),
      ...(final.doodle && settingsRef.current.doodles !== false ? { doodle: { subject: final.doodle, status: 'drawing' } } : {}),
    }
  }
  async function resolveGif(messageId, vi) {
    const m = findMessage(messageId)
    const g = m?.versions[vi]?.gif
    const key = `${messageId}:${vi}`
    if (!g || g.status !== 'loading' || gifBusy.has(key)) return
    gifBusy.add(key)
    const found = await findGif(settingsRef.current, g.query).catch(() => null)
    gifBusy.delete(key)
    await updateMessage(messageId, (x) => ({
      ...x,
      versions: x.versions.map((v, i) => (i === vi ? { ...v, gif: found ? { ...g, ...found, status: 'ready' } : { ...g, status: 'sticker' } } : v)),
    }))
  }
  // A character taps back on your latest text.
  async function reactToUser(convId, characterId, emoji) {
    const mine = conversationMessages(convId).filter((m) => m.sender === 'user').at(-1)
    if (!mine) return
    await updateMessage(mine.id, (m) => ({ ...m, theirReactions: { ...(m.theirReactions ?? {}), [characterId]: emoji } }))
  }
  // Promises ("I'll text you at 8") and the reply after leaving you on read.
  async function addPromise(convId, characterId, at, about, kind = 'later') {
    const conv = findConversation(convId)
    if (!conv) return
    const promises = [...(conv.promises ?? []).filter((p) => !(kind === 'after-read' && p.kind === 'after-read' && p.characterId === characterId)), { id: makeId('pr'), characterId, at, about, kind }]
    await putConversation({ ...conv, promises })
  }
  async function leaveOnRead(convId, characterId, minutes) {
    const now = Date.now()
    const conv = findConversation(convId)
    if (conv) await putConversation({ ...conv, readAt: now, seen: { characterId, at: now } })
    noteEvent('left-on-read')
    const wait = minutes * 60_000 * (0.7 + Math.random() * 0.6)
    await addPromise(convId, characterId, now + wait, 'You were upset and left them on read. Now answer, still a little cool, or soften if it fits.', 'after-read')
  }

  // ---------- photos characters send ----------
  async function setPhoto(messageId, vi, patch) {
    await updateMessage(messageId, (m) => ({
      ...m,
      versions: m.versions.map((v, i) => (i === vi && v.photo ? { ...v, photo: { ...v.photo, ...patch } } : v)),
    }))
  }
  // The character's current profile picture, as a data URL.
  async function profilePicture(c) {
    try {
      if (c.avatarOverride?.startsWith('data:')) return c.avatarOverride
      let blob = null
      if (c.avatarOverride) blob = await (await fetch(c.avatarOverride)).blob()
      else if (BUNDLED_AVATARS.has(c.id)) blob = await (await fetch(bundledAvatarUrl(c.id, '/character-messages/'))).blob()
      else blob = await getAvatarBlob(c.id)
      return blob && blob.size > 200 ? await fileToDataUrl(blob) : null
    } catch {
      return null
    }
  }
  async function developPhoto(messageId, vi) {
    const m = findMessage(messageId)
    const v = m?.versions[vi]
    const c = findCharacter(m?.characterId)
    if (!v?.photo || !c) return
    await setPhoto(messageId, vi, { status: 'developing', error: undefined })
    if (v.photo.editOf || v.photo.editUser) return developEdit(messageId, vi, m, v, c)
    try {
      const record = await shootPhoto({ c, convId: m.conversationId, at: m.createdAt, messageId, brief: v.photo.brief, kind: v.photo.kind, viewOnce: v.photo.viewOnce })
      await setPhoto(messageId, vi, { status: 'sent', imageId: record.id, kind: record.shotKind })
    } catch (err) {
      await setPhoto(messageId, vi, { status: 'failed', error: err instanceof Error ? err.message.slice(0, 200) : 'failed' })
    }
  }
  // How the user looks, for photos of the two of you.
  function userLooksFor(convId) {
    const persona = personaFor(convId)
    return (persona?.looks || settingsRef.current.userLooks || persona?.about || '').trim()
  }
  // A character's reference pictures and a description of how they look.
  async function lookOf(c) {
    if (isRealPerson(c)) return { reference: null, appearance: c.appearance ?? '' }
    let appearance = c.appearance ?? ''
    const look = c.look?.refs?.length ? c.look : null
    if (look) return { reference: look.refs, appearance: look.description || appearance }
    // Pictures found on the internet usually show real people, so they
    // guide the look through a description instead of copying the face.
    const pic = await profilePicture(c)
    const reference = c.avatarSource === 'web' ? null : pic
    if (!appearance && pic && c.avatarSource === 'web') {
      try {
        appearance = await completeOnce(
          settingsRef.current,
          'Describe the general look of the person in this picture for a fictional character: apparent age range (adult), hair colour and style, build, skin tone, clothing style, vibe. Do not describe identifying facial details. One short paragraph, no names.',
          'Describe them.',
          250,
          { image: pic, maxAttempts: 3 },
        )
        await patchCharacter(c.id, { appearance: stripHiddenTags(appearance) })
      } catch {
        appearance = ''
      }
    }
    if (!appearance && reference) {
      try {
        appearance = await completeOnce(
          settingsRef.current,
          'Describe the person in this picture so they can be recreated as a real person in a photo: apparent age (adult), face, eye colour, hair colour and style, skin tone, build, notable features. One paragraph, no names.',
          'Describe them.',
          300,
          { image: reference, maxAttempts: 3 },
        )
        await patchCharacter(c.id, { appearance: stripHiddenTags(appearance) })
      } catch {
        appearance = ''
      }
    }
    return { reference, appearance }
  }
  async function saveImage(record) {
    await (await getDb()).put('images', record)
    setImages([...imagesRef.current, { ...record, src: imageRecordSrc(record) }])
    await rememberGenerated(record).catch(() => null)
    return record
  }
  // A photo a character takes: the moment is written into an image prompt
  // first, then made with their look. kind: photo | selfie | together.
  async function shootPhoto({ c, convId, at = Date.now(), messageId, brief, kind: asked = 'photo', viewOnce }) {
    const real = isRealPerson(c)
    const kind = real ? 'photo' : ['selfie', 'together'].includes(asked) ? asked : 'photo'
    const withThem = kind === 'selfie' || kind === 'together'
    const userName = userNameFor(convId)
    let reference = null
    let appearance = c.appearance ?? ''
    if (withThem) ({ reference, appearance } = await lookOf(c))
    const userLooks = kind === 'together' ? userLooksFor(convId) : ''
    const mem = memoryText(convId, c.id)
    const notes = [...mem.selfAll, ...mem.selfChat].map((n) => `- ${n}`).join('\n')
    const dirSystem =
      'You turn a moment from a texting roleplay into a prompt for a photorealistic image generator. The picture must look exactly like a real photo the sender just took on their phone and texted. Return only JSON: {"prompt":"...","shape":"portrait|square|landscape"}.'
    const dirInput = [
      `Sender: ${c.name}. ${c.description}`,
      isMinorCharacter(c) ? minorPictureLine() : '',
      withThem && appearance ? `How ${c.name} looks: ${appearance}` : '',
      withThem && livesRef.current?.outfitLine(c.id) ? `What ${c.name} is wearing today (keep it, unless the conversation says otherwise): ${livesRef.current.outfitLine(c.id)}` : '',
      withThem && mem.selfLooks.length ? `Lasting features of ${c.name}, keep every one:\n${mem.selfLooks.map((n) => `- ${n}`).join('\n')}` : '',
      kind === 'together' ? (userLooks ? `How ${userName} looks: ${clip(userLooks, 600)}` : `How ${userName} looks isn't known: show them from behind, in profile or partly out of frame.`) : '',
      notes ? `What we know about ${c.name}:\n${notes}` : '',
      `Recent conversation (between ${c.name} and ${userName}):\n${storyContext(convId, at)}`,
      `${c.name} is sending ${kind === 'selfie' ? 'a photo of themself' : kind === 'together' ? `a photo of the two of them, ${c.name} and ${userName}, together` : 'a photo'}: ${brief}`,
      `Write the prompt (80 to 160 words, starting with "Photorealistic smartphone photo"):
- Match every relevant detail from the conversation: the place, time of day and matching light, weather, objects, what is being shown, clothing, hair, anything being worn, modelled or tried on.
- ${
        kind === 'selfie'
          ? `It is a selfie taken by ${c.name}: front camera held at arm's length, slightly above eye level, or a mirror selfie with the phone visible when showing an outfit. Describe ${c.name}'s appearance precisely.`
          : kind === 'together'
            ? `It is a photo of ${c.name} and ${userName} together: a selfie one of them holds at arm's length with both of them in frame, or a candid shot a friend took. Describe both of them precisely and how they are with each other (close, laughing, posing).`
            : `Taken from ${c.name}'s own eye level, phone pointed at what they are showing, casual framing. ${c.name} is not in the picture${real ? ' at all (no face, no body)' : ', apart from maybe a hand'}.`
      }
- ${isMinorCharacter(c) ? minorPictureLine() : 'Any person shown is an adult.'} No text, captions or watermarks. Never illustration or render.`,
    ]
      .filter(Boolean)
      .join('\n\n')
    const out = await completeOnce(settingsRef.current, dirSystem, dirInput, 700, {
      temperature: 0.6,
      validate: (x) => x.includes('{') && x.includes('prompt'),
      maxAttempts: 5,
    })
    const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
    const dressed = applyLookTraining(`${String(j.prompt ?? '').trim()} ${PHOTO_STYLE}`, [c], sceneTrainRef.current, settingsRef.current.imageStyle)
    const prompt = [dressed.prompt, ...(c.forcedTexts ?? []).map((t) => `Always include: ${String(t).trim()}`)].filter(Boolean).join('\n')
    const shotBlock = pictureSafetyProblem(`${brief} ${prompt}`, [c])
    if (shotBlock) throw new Error(`Refused: ${shotBlock}.`)
    const shapeName = ['portrait', 'square', 'landscape'].includes(j.shape) ? j.shape : 'portrait'
    const result = await makePhoto(settingsRef.current, prompt, {
      reference,
      referencePrompt: reference
        ? `Create a new photo of the person in the reference ${Array.isArray(reference) && reference.length > 1 ? 'pictures (all the same person)' : 'picture'}: keep the same face, features, hair colour and skin tone, but render them as a real person in a real photograph, not a drawing.${kind === 'together' ? ` They are with ${userName}, a second person described in the prompt.` : ''} ${prompt}`
        : undefined,
      shape: shapeName,
      extraNegative: dressed.negative,
      characters: [c],
    })
    if (result.demo) throw new Error(`No image service answered. ${(result.errors ?? []).slice(-2).join(' · ')}`)
    return saveImage({
      id: makeId('img'),
      conversationId: convId,
      messageId,
      from: c.id,
      kind: 'photo',
      shotKind: kind,
      prompt,
      shape: shapeName,
      blob: result.blob,
      dataUrl: result.blob ? undefined : result.url,
      createdAt: Date.now(),
      provider: `📷 ${c.name.split(' ')[0]} · ${result.provider}`,
      ...(viewOnce ? { viewOnce: true } : {}),
      gen: genWith(result, {
        brief: `${kind === 'selfie' ? 'A selfie' : kind === 'together' ? 'A photo of the two of you' : 'A photo'} ${c.name} chose to send: ${brief}`,
        writer: { system: dirSystem, input: dirInput, output: out },
      }),
    })
  }
  // Any other picture (a meme, a sticker): straight from a prompt.
  async function makePicture({ prompt, reference = null, referencePrompt, shape = 'square', convId, messageId, from, kind, label, brief }) {
    const result = await makePhoto(settingsRef.current, prompt, { reference, referencePrompt: reference ? referencePrompt ?? prompt : undefined, shape, raw: true })
    if (result.demo) throw new Error(`No image service answered. ${(result.errors ?? []).slice(-2).join(' · ')}`)
    return saveImage({
      id: makeId('img'),
      conversationId: convId,
      messageId,
      from,
      kind,
      prompt,
      shape,
      blob: result.blob,
      dataUrl: result.blob ? undefined : result.url,
      createdAt: Date.now(),
      provider: `${label ?? '🖼️'} · ${result.provider}`,
      gen: genWith(result, { brief: brief ?? prompt }),
    })
  }
  // A new version of a picture: same scene, one thing changed.
  async function editPicture({ ref, base = '', ask, shape = 'portrait', convId, messageId, from, editOf, label, brief, kind = 'photo' }) {
    const result = await makePhoto(settingsRef.current, `${base} Changed: ${ask}.`.trim(), {
      reference: ref,
      referencePrompt: `Edit this photo: ${ask}. Keep the same people, place, camera angle and style and change only what that asks for. It must still look like a real photo taken on a smartphone. Any person shown is an adult.`,
      shape,
    })
    if (result.demo) throw new Error(`No image service answered. ${(result.errors ?? []).slice(-2).join(' · ')}`)
    return saveImage({
      id: makeId('img'),
      conversationId: convId,
      messageId,
      from,
      kind,
      prompt: `${base} Changed: ${ask}.`.trim(),
      ...(editOf ? { editOf } : {}),
      shape,
      blob: result.blob,
      dataUrl: result.blob ? undefined : result.url,
      createdAt: Date.now(),
      provider: `${label ?? '📷'} · ${result.provider}`,
      gen: genWith(result, { brief: brief ?? `A changed version of an earlier photo: ${ask}`, from: 'The earlier photo was sent as the reference picture.' }),
    })
  }

  // "Same photo, but at night": a new version made from the original.
  async function imageDataUrl(id) {
    const rec = imagesRef.current.find((i) => i.id === id)
    if (!rec) return null
    try {
      if (rec.blob) return await fileToDataUrl(rec.blob)
      if (rec.dataUrl?.startsWith('data:')) return rec.dataUrl
      return await fileToDataUrl(await (await fetch(rec.src ?? rec.dataUrl)).blob())
    } catch {
      return null
    }
  }
  // ---------- remaking any AI picture ----------
  // Hold a picture: Regenerate (this one is replaced), Generate another (kept
  // next to it), either from the same prompt or an edited one, or Image to
  // prompt. info is what genAt(src) knows about the picture.
  const BLINK_PROMPT =
    'Edit this picture so the person has their eyes gently closed, mid-blink. Change nothing else at all: the same framing, pose, expression, lighting, colours, background and style.'
  function remakeFrom(gen, edited) {
    return `Remade ${edited ? 'with an edited prompt' : 'from the same prompt'}.${gen?.from ? `\n\nThe first one: ${gen.from}` : ''}`
  }
  // The reference pictures a picture was made with, as far as they can be found again.
  async function pictureRefs(rec, gen) {
    if (!gen || !['reference', 'edit'].includes(gen.via)) return null
    if (rec.editOf) {
      const ref = await imageDataUrl(rec.editOf)
      if (ref) return ref
    }
    const c = rec.from ? findCharacter(rec.from) : null
    if (c && !isRealPerson(c) && (rec.shotKind === 'selfie' || rec.shotKind === 'together')) {
      const look = await lookOf(c)
      if (look.reference) return look.reference
    }
    return gen.refs?.length ? gen.refs : null
  }
  async function putImageRecord(record) {
    const { src: _src, ...clean } = record
    await (await getDb()).put('images', clean)
    const src = imageRecordSrc(clean)
    const list = imagesRef.current
    setImages(list.some((i) => i.id === clean.id) ? list.map((i) => (i.id === clean.id ? { ...clean, src } : i)) : [...list, { ...clean, src }])
    await rememberGenerated(clean).catch(() => null)
    return { ...clean, src }
  }
  // Swaps one picture id for another inside plain data (versions, wallpapers…).
  function swapId(v, from, to) {
    if (v === from) return to
    if (Array.isArray(v)) {
      let changed = false
      const out = v.map((x) => {
        const y = swapId(x, from, to)
        if (y !== x) changed = true
        return y
      })
      return changed ? out : v
    }
    if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
      let changed = false
      const out = {}
      for (const [k, x] of Object.entries(v)) {
        const y = swapId(x, from, to)
        if (y !== x) changed = true
        out[k] = y
      }
      return changed ? out : v
    }
    return v
  }
  // Where "another" goes: a new version of the message (page back to the old
  // one), or into the same spot (a wallpaper, a scene card, a story, a post),
  // with the old one kept in the gallery.
  async function placeAnother(rec, copy) {
    const m = rec.messageId ? findMessage(rec.messageId) : null
    if (m) {
      const vi = m.versions.findIndex((v) => swapId(v, rec.id, copy.id) !== v)
      if (vi >= 0) {
        await updateMessage(m.id, (x) => {
          const v = swapId(x.versions[vi], rec.id, copy.id)
          return { ...x, versions: [...x.versions, { ...v, createdAt: Date.now() }], versionIndex: x.versions.length }
        })
        return 'version'
      }
      const swapped = swapId(m, rec.id, copy.id)
      if (swapped !== m) {
        await updateMessage(m.id, () => swapped)
        return 'spot'
      }
    }
    let where = ''
    for (const conv of conversationsRef.current) {
      const next = swapId(conv, rec.id, copy.id)
      if (next !== conv) {
        await putConversation(next)
        where = 'spot'
      }
    }
    for (const c of charactersRef.current) {
      const stories = swapId(c.stories, rec.id, copy.id)
      if (stories !== c.stories) {
        await patchCharacter(c.id, { stories })
        where = 'spot'
      }
    }
    if (await lifeRef.current?.swapPostImage?.(rec.id, copy.id)) where = 'spot'
    return where || 'gallery'
  }
  async function remakeRecord(id, edited, mode, recipe) {
    const rec = imagesRef.current.find((i) => i.id === id)
    if (!rec) throw new Error('That picture is gone.')
    const gen = rec.gen ?? null
    if (gen?.composite) throw new Error('A comic is put together from its panels. Hold a panel in the comic window to remake it.')
    const rawSent = recipe?.prompt || edited || gen?.prompt || rec.prompt
    if (!rawSent) throw new Error('This picture has no prompt saved.')
    const owner = rec.from ? findCharacter(rec.from) : null
    const dressed = applyLookTraining(rawSent, owner ? [owner] : memberIds(rec.conversationId).map((id) => findCharacter(id)).filter(Boolean), sceneTrainRef.current, settingsRef.current.imageStyle)
    const sent = dressed.prompt
    const shape = gen?.shape ?? rec.shape ?? 'square'
    const reference = recipe?.refs ? recipe.refs.filter((r) => r.on !== false).map((r) => r.src) : await pictureRefs(rec, gen)
    const result = reference?.length
      ? await makePhoto(settingsRef.current, sent, {
          reference,
          fallbackPrompt: sent,
          shape,
          raw: true,
          providerId: recipe?.providerId,
          extraNegative: dressed.negative,
          source: recipe?.source || gen?.source,
          pieces: recipe?.pieces || gen?.pieces,
          forced: recipe?.forced || gen?.forced,
          character: recipe?.character || gen?.character,
        })
      : await makeImage(settingsRef.current, sent, 0, {
          raw: true,
          shape,
          providerId: recipe?.providerId,
          extraNegative: dressed.negative,
          source: recipe?.source || gen?.source,
          pieces: recipe?.pieces || gen?.pieces,
          forced: recipe?.forced || gen?.forced,
          character: recipe?.character || gen?.character,
        })
    if (result.demo) throw new Error(`No image service answered. ${(result.errors ?? []).slice(-2).join(' · ')}`.trim())
    const label = String(rec.provider ?? '').includes(' · ') ? String(rec.provider).split(' · ')[0] : ''
    const fresh = {
      blob: result.blob,
      dataUrl: result.blob ? undefined : result.url,
      provider: label ? `${label} · ${result.provider}` : result.provider,
      gen: genWith(result, { ...(gen?.brief ? { brief: gen.brief } : {}), from: remakeFrom(gen, edited), ...(!edited && gen?.writer ? { writer: gen.writer } : {}) }),
      ...(edited ? { prompt: edited } : {}),
    }
    if (mode !== 'another') {
      const now = Date.now()
      const next = await putImageRecord({ ...rec, ...fresh, updatedAt: now, remadeAt: now })
      showToast('New version made', 6000, { label: 'Undo', run: () => putImageRecord({ ...rec, updatedAt: Date.now() }) })
      return { kind: 'replaced', src: next.src }
    }
    const { updatedAt: _u, remadeAt: _r, ...base } = rec
    const copy = await putImageRecord({ ...base, ...fresh, id: makeId('img'), createdAt: Date.now() })
    const where = await placeAnother(rec, copy)
    showToast(where === 'version' ? 'Another one made. Swipe the message to see the first one.' : where === 'spot' ? 'Another one made. The first one is still in the Gallery.' : 'Another one made')
    return { kind: 'another', src: copy.src, where }
  }
  async function remakeAvatar(id, gen, edited, mode, recipe) {
    const c = findCharacter(id)
    if (!c) throw new Error('That character is gone.')
    const prompt = recipe?.prompt || edited || gen?.prompt
    if (!prompt) throw new Error('This picture has no prompt saved.')
    const refs = recipe?.refs ? recipe.refs.filter((r) => r.on !== false).map((r) => r.src) : null
    const r = refs?.length
      ? await makePhoto(settingsRef.current, prompt, { reference: refs, shape: gen?.shape ?? 'square', raw: true, providerId: recipe?.providerId, source: recipe?.source || gen?.source, pieces: recipe?.pieces, forced: recipe?.forced, character: { id: c.id, name: c.name, detail: c.description } })
      : await makeImage(settingsRef.current, prompt, 0, { raw: true, shape: gen?.shape ?? 'square', providerId: recipe?.providerId, source: recipe?.source || gen?.source, pieces: recipe?.pieces, forced: recipe?.forced, character: { id: c.id, name: c.name, detail: c.description } })
    if (r.demo) throw new Error(`No image service answered. ${(r.errors ?? []).slice(-2).join(' · ')}`.trim())
    const src = r.blob ? await fileToDataUrl(r.blob) : r.url
    const avatarGen = r.gen ? { ...r.gen, brief: gen?.brief ?? 'A generated profile picture.', from: remakeFrom(gen, edited) } : undefined
    const patch = { avatarOverride: src, avatarSource: 'generated', avatarGen }
    if (mode === 'another' && (recipe?.count || 1) > 1) {
      await addProfilePhoto(id, { dataUrl: src, source: 'generated', gen: avatarGen, primary: false })
      return { kind: 'another', src }
    }
    if (mode === 'another') return { kind: 'choose', src, apply: () => setAvatar(id, patch) }
    const before = { avatarOverride: c.avatarOverride, avatarSource: c.avatarSource, avatarGen: c.avatarGen }
    await setAvatar(id, patch)
    showToast('New profile picture made', 6000, { label: 'Undo', run: () => patchCharacter(id, before) })
    return { kind: 'replaced', src }
  }
  async function setAvatar(id, patch) {
    if (patch.avatarGen) noteGen(patch.avatarOverride, { gen: patch.avatarGen, owner: { kind: 'avatar', id } })
    await patchCharacter(id, patch)
  }
  async function remakeBlink(id, gen, edited) {
    const c = findCharacter(id)
    if (!c) throw new Error('That character is gone.')
    const pic = await profilePicture(c)
    if (!pic) throw new Error("Couldn't read the profile picture.")
    const info = {}
    const out = await editWithReference(settingsRef.current, edited ?? gen?.prompt ?? BLINK_PROMPT, pic, 'square', info)
    const src = await shrinkImage(out, 384)
    const g = info.gen && { ...info.gen, brief: gen?.brief ?? 'The blink frame for the living profile picture.', from: remakeFrom(gen, edited) }
    await patchCharacter(id, { blink: { ...(c.blink ?? {}), src, ...(g ? { gen: g } : {}) } })
    showToast('New blink frame made')
    return { kind: 'replaced', src }
  }
  // What can be done with a picture: remade in place, and/or another made.
  function pictureCan(info) {
    if (info?.recordId) {
      const rec = imagesRef.current.find((i) => i.id === info.recordId)
      const ok = !!rec && !rec.gen?.composite && !!(rec.gen?.prompt || rec.prompt)
      return { replace: ok, another: ok }
    }
    if (info?.owner?.kind === 'avatar' || info?.owner?.kind === 'profile') return { replace: !!info.gen?.prompt, another: !!info.gen?.prompt }
    if (info?.owner?.kind === 'blink') return { replace: true, another: false }
    return { replace: false, another: false }
  }
  function picturePrompt(info) {
    const rec = info?.recordId ? imagesRef.current.find((i) => i.id === info.recordId) : null
    return rec?.gen?.prompt ?? rec?.prompt ?? info?.gen?.prompt ?? ''
  }
  async function remakePicture({ info, prompt, mode = 'replace', recipe } = {}) {
    const edited = recipe?.prompt || (typeof prompt === 'string' && prompt.trim() ? prompt.trim() : null)
    const count = Math.min(12, Math.max(1, Number(recipe?.count) || 1))
    const key = `picture:${info?.recordId ?? info?.owner?.id ?? 'x'}`
    setBusy(key, count > 1 ? `Making ${count} variations…` : mode === 'another' ? 'Making another picture…' : 'Remaking the picture…')
    try {
      let last = null
      for (let i = 0; i < count; i += 1) {
        const modeI = count > 1 ? 'another' : mode
        if (info?.recordId) last = await remakeRecord(info.recordId, edited, modeI, recipe)
        else if (info?.owner?.kind === 'avatar' || info?.owner?.kind === 'profile') last = await remakeAvatar(info.owner.id, info.gen, edited, modeI, recipe)
        else if (info?.owner?.kind === 'blink') last = await remakeBlink(info.owner.id, info.gen, edited)
        else throw new Error("This picture can't be remade from here.")
        if (count > 1) showToast(`Variation ${i + 1} of ${count}`, 4000)
      }
      return last
    } finally {
      setBusy(key, null)
    }
  }
  // Image to prompt: an AI that can see writes the prompt that would make it.
  async function describePicture(src) {
    let image
    try {
      image = await shrinkImage(src, 1024, 0.85)
    } catch {
      throw new Error("Couldn't read that picture.")
    }
    const out = await completeOnce(
      settingsRef.current,
      'You write prompts for AI image generators. Look at the picture and write the one prompt that would recreate it as closely as possible: what kind of picture it is (phone photo, studio photo, illustration…), the subject, any people (apparent adult age, hair, build, skin tone, clothing, expression, pose), the setting, composition and camera angle, lens and depth of field, lighting, colours, mood and style. Anyone shown is an adult. One paragraph of 60 to 160 words, no names, no lists, no quotation marks. Reply with the prompt only.',
      'Write the prompt for this picture.',
      700,
      { image, maxAttempts: 3, temperature: 0.4 },
    )
    const text = stripHiddenTags(String(out ?? ''))
      .replace(/^\s*(?:image\s+)?prompt\s*:\s*/i, '')
      .replace(/^["'“”\s]+|["'“”\s]+$/g, '')
      .trim()
    if (!text) throw new Error("The AI didn't describe it. Try again, or pick a chat model that can see pictures.")
    return text
  }
  async function developEdit(messageId, vi, m, v, c) {
    try {
      const ask = v.photo.ask ?? v.photo.brief
      let record
      if (v.photo.editUser) {
        // Your photo, changed the way you asked.
        const yours = findMessage(v.photo.editUser)
        if (!yours?.image) throw new Error('That photo is gone.')
        record = await editPicture({ ref: yours.image, ask, shape: 'portrait', convId: m.conversationId, messageId, from: c.id, label: `✨ ${c.name.split(' ')[0]} edited your photo`, brief: `Your photo, edited by ${c.name}: ${ask}` })
      } else {
        const orig = imagesRef.current.find((i) => i.id === v.photo.editOf)
        const ref = await imageDataUrl(v.photo.editOf)
        record = await editPicture({ ref, base: orig?.prompt ?? v.photo.brief, ask, shape: orig?.shape ?? 'portrait', convId: m.conversationId, messageId, from: c.id, editOf: v.photo.editOf, label: `📷 ${c.name.split(' ')[0]}` })
      }
      await setPhoto(messageId, vi, { status: 'sent', imageId: record.id })
    } catch (err) {
      await setPhoto(messageId, vi, { status: 'failed', error: err instanceof Error ? err.message.slice(0, 200) : 'failed' })
    }
  }

  // ---------- simulated texting ----------
  // Real-feeling texting: characters live on a schedule, take human amounts
  // of time to answer, show Delivered/Read, and text first when it suits
  // them. Only while you are texting; once you meet in person it is instant.
  function situationOf(convId, characterId) {
    return findConversation(convId)?.situation?.[characterId] ?? 'texting'
  }
  async function setSituation(convId, characterId, value) {
    const conv = findConversation(convId)
    if (!conv) return
    await putConversation({ ...conv, situation: { ...(conv.situation ?? {}), [characterId]: value } })
  }
  function simulating(convId) {
    if (!settingsRef.current.simulatedTexting) return false
    const conv = findConversation(convId)
    return !!conv && conv.characterIds.some((id) => situationOf(convId, id) === 'texting')
  }
  function scheduleOf(c) {
    const base = c.schedule ?? defaultSchedule(c)
    const tz = zoneOf(c)
    return tz ? shiftSchedule(base, zoneOffset(tz)) : base
  }
  const scheduling = useRef(new Set())
  async function ensureSchedule(id) {
    const c = findCharacter(id)
    if (!c || c.schedule || scheduling.current.has(id)) return
    scheduling.current.add(id)
    try {
      const schedule = await generateSchedule(settingsRef.current, c)
      const cur = findCharacter(id)
      if (cur && !cur.schedule) await putCharacter({ ...cur, schedule })
    } finally {
      scheduling.current.delete(id)
    }
  }
  async function regenerateSchedule(id) {
    const c = findCharacter(id)
    if (!c) return null
    const schedule = await generateSchedule(settingsRef.current, c)
    await patchCharacter(id, { schedule })
    return schedule
  }
  function availabilityOf(id) {
    const c = findCharacter(id)
    return c ? availability(scheduleOf(c)) : null
  }

  // Close enough for a "you up?" text: flirty or romantic history, and not a
  // real person who has not agreed to that.
  function isClose(convId, c) {
    if (keepsNonSexual(c)) return false
    const conv = findConversation(convId)
    const mem = memoryText(convId, c.id)
    const notes = [...mem.selfAll, ...mem.userAll, ...mem.selfChat, ...mem.userChat].join(' ').toLowerCase()
    return /🌶|🔥|😏|😘|💋/.test(`${conv?.events ?? ''}${conv?.mood ?? ''}`) || /dating|girlfriend|boyfriend|partner|crush|in love|flirt|kiss|lover|hook ?up|attracted/.test(notes)
  }

  // A text that comes in while you look elsewhere: heads-up banner, tone and
  // buzz in the app, or a system notification when it is in the background.
  async function announce(convId, characterId, msg) {
    const c = findCharacter(characterId)
    if (!c || !msg) return
    const s = settingsRef.current
    const conv = findConversation(convId)
    const mv = msg.versions?.[msg.versionIndex]
    const text = mv?.hidden ? '🫧 Sent with invisible ink' : stripHiddenTags(messageText(msg)) || (mv?.photo ? (mv.photo.viewOnce ? '1️⃣ Photo' : '📷 Photo') : '')
    const visible = document.visibilityState === 'visible'
    if (visible && currentChatId() === convId) return
    // Muted chats stay quiet: no banner, no sound, no notification. The unread count still shows.
    if (conv?.muted) return
    // Morning summary: texts that come in overnight while you're away (or
    // that turn up from the night when the app opens) wait for one morning
    // notification instead.
    if (s.morningSummary !== false && (inNight(s) ? !visible : Date.now() - msg.createdAt > 15 * 60e3 && inNight(s, new Date(msg.createdAt)))) {
      holdForMorning({ convId, characterId, name: c.name, text: clip(text, 120), at: msg.createdAt })
      return
    }
    const quiet = inQuietHours(s)
    const tone = c.notifySound || s.notifySound || 'classic'
    const vibe = (VIBES[c.notifyVibe || s.notifyVibe || 'default'] ?? VIBES.default).pattern
    const discreet = !!s.discreet
    if (visible) {
      setBanner({ convId, characterId, name: c.name, text, at: Date.now(), discreet })
      if (!quiet) {
        messageTone(tone)
        if (s.vibrate !== false && vibe.length) buzz('receive', vibe)
      }
      return
    }
    const unread = conv?.unread ?? 1
    const icon = c.avatarOverride?.startsWith('data:') || c.avatarOverride?.startsWith('http') ? c.avatarOverride : BUNDLED_AVATARS.has(c.id) ? new URL(bundledAvatarUrl(c.id, '/character-messages/'), location.href).href : undefined
    // With the app lock's hidden previews: no name, no text, no photo.
    const hidden = hidesPreviews()
    await systemNotification(
      discreet
        ? { convId, title: 'Notes', body: 'You have a new note', icon: './notes-192.png', at: msg.createdAt, silent: quiet, vibrate: vibe, generic: true }
        : hidden
          ? { convId, title: 'Messages', body: 'New message', at: msg.createdAt, silent: quiet, vibrate: vibe, generic: true }
          : { convId, title: c.name, body: text, icon, count: unread, at: msg.createdAt, silent: quiet, vibrate: vibe },
    )
  }

  // The morning summary: once the night is over, everything held comes as
  // one notification (or a card on the chat list when the app is open).
  const [morning, setMorning] = useState(() => readMorning().card ?? null)
  async function morningTick() {
    const s = settingsRef.current
    const m = readMorning()
    if (!m.items?.length || inNight(s)) return
    const groups = morningGroups(m.items)
    const card = { at: Date.now(), groups }
    writeMorning({ items: [], card })
    setMorning(card)
    if (document.visibilityState === 'visible' || s.morningSummary === false) return
    const people = groups.length
    const texts = groups.reduce((n, g) => n + g.count, 0)
    const lines = groups.slice(0, 4).map((g) => `${g.name}${g.count > 1 ? ` (${g.count})` : ''}: ${g.text}`)
    if (groups.length > 4) lines.push(`+${groups.length - 4} more`)
    const discreet = !!s.discreet
    const hidden = hidesPreviews()
    const vibe = (VIBES[s.notifyVibe || 'default'] ?? VIBES.default).pattern
    await systemNotification({
      convId: people === 1 ? groups[0].convId : '',
      title: discreet ? 'Notes' : hidden ? 'Messages' : '☀️ While you were asleep',
      body: discreet ? 'You have new notes' : hidden ? `${people === 1 ? 'Someone' : `${people} people`} texted you overnight` : lines.join('\n'),
      at: Date.now(),
      vibrate: vibe,
      generic: true,
      tag: 'morning',
      icon: discreet ? './notes-192.png' : undefined,
      actions: [{ action: 'open', title: 'Open' }],
      count: texts,
    })
  }
  function dismissMorning() {
    const m = readMorning()
    writeMorning({ ...m, card: null })
    setMorning(null)
  }

  // Your text goes out; each person answers on their own clock.
  async function scheduleReplies(convId, body) {
    const conv = findConversation(convId)
    if (!conv) return
    const active = conv.characterIds.filter((id) => !findCharacter(id)?.blocked)
    let speakers = active.filter((id) => mentions(body, findCharacter(id)?.name ?? ''))
    if (!speakers.length) speakers = active.length === 1 ? active : [active[Math.floor(Math.random() * active.length)]].filter(Boolean)
    const pending = [...(conv.pending ?? [])]
    const userName = userNameFor(convId)
    for (const id of speakers) {
      if (pending.some((p) => p.characterId === id)) continue
      const c = findCharacter(id)
      if (!c) continue
      ensureSchedule(id)
      if (situationOf(convId, id) === 'in_person') {
        generateFor(convId, id, { mode: 'reply', keep: true })
        continue
      }
      const plan = replyPlan({ schedule: scheduleOf(c), userName })
      pending.push({ id: makeId('p'), characterId: id, dueAt: plan.dueAt, readAt: plan.readAt, direction: plan.direction, kind: plan.kind })
    }
    await putConversation({ ...findConversation(convId), pending })
    simTimer.current?.()
  }

  // Runs every few seconds while the app is open (and on reopen) to deliver
  // what has come due.
  const simBusy = useRef(false)
  const lastSpontaneous = useRef(0)
  async function simTick() {
    if (simBusy.current || !settingsRef.current.simulatedTexting) return
    simBusy.current = true
    try {
      const now = Date.now()
      for (const conv of [...conversationsRef.current]) {
        const pending = conv.pending ?? []
        if (!pending.length) continue
        const readAt = Math.max(conv.readAt ?? 0, ...pending.filter((p) => p.readAt <= now).map((p) => p.readAt))
        if (readAt > (conv.readAt ?? 0)) await patchConversation(conv.id, { readAt })
        const due = pending.filter((p) => p.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt)
        for (const p of due) {
          const cur = findConversation(conv.id)
          await putConversation({ ...cur, pending: (cur.pending ?? []).filter((x) => x.id !== p.id), readAt: Math.max(cur.readAt ?? 0, p.dueAt) })
          const msg = await generateFor(conv.id, p.characterId, { mode: 'reply', direction: p.direction, keep: true, humanTyping: true, at: p.dueAt, noBanter: true })
          if (msg) await announce(conv.id, p.characterId, msg)
        }
      }
      // Characters with Text me on may text first, on their own schedule.
      if (now - lastSpontaneous.current > 3 * 60000 && hasUsableModel(settingsRef.current)) {
        const checkMinutes = lastSpontaneous.current ? Math.min(60, (now - lastSpontaneous.current) / 60000) : 3
        lastSpontaneous.current = now
        await spontaneousRound(checkMinutes)
      }
    } finally {
      simBusy.current = false
    }
  }
  async function spontaneousRound(checkMinutes) {
    const userName = settingsRef.current.displayName || 'You'
    for (const c of charactersRef.current) {
      if (!c.textMe || c.blocked) continue
      let conv = conversationsRef.current.find((x) => !x.archived && x.characterIds.length === 1 && x.characterIds[0] === c.id)
      if (conv?.unsubscribed || (conv && situationOf(conv.id, c.id) === 'in_person') || conv?.pending?.length) continue
      ensureSchedule(c.id)
      const msgs = conv ? conversationMessages(conv.id).filter((m) => m.sender !== 'system') : []
      const last = msgs.at(-1)
      const chance = spontaneousChance({
        schedule: scheduleOf(c),
        minutesSinceLast: last ? (Date.now() - last.createdAt) / 60000 : 1e9,
        theyTextedLast: last?.sender === 'character',
        closeness: msgs.length,
        flirty: conv ? isClose(conv.id, c) : false,
        checkMinutes,
      })
      if (Math.random() >= chance.p) continue
      if (!conv) {
        conv = newConversation([c.id])
        await putConversation(conv)
      }
      const a = availability(scheduleOf(c))
      const time = niceTime(new Date())
      const direction = chance.late
        ? `It is ${time}, late at night. You are in bed and cannot sleep, thinking about ${userName}. Send a short late-night text in your own way (something like "you up?").`
        : last?.sender === 'character'
          ? `It is ${time}. ${userName} never answered your last text. Send a natural follow-up in character.`
          : `It is ${time} and you are ${a.state === 'free' ? 'free' : a.label}. Text ${userName} first, out of the blue, the way you naturally would.`
      const msg = await generateFor(conv.id, c.id, { mode: 'spontaneous', direction, keep: true, noBanter: true })
      if (msg) await announce(conv.id, c.id, msg)
      return
    }
  }
  const simTimer = useRef(null)

  // Did you just meet up, or go back to texting? Asks the AI only when the
  // message hints at a change.
  async function checkSituation(convId, body) {
    const conv = findConversation(convId)
    if (!conv || conv.characterIds.length !== 1) return
    const id = conv.characterIds[0]
    const now = situationOf(convId, id)
    const physical = /\*[^*]*(walk|knock|arriv|hug|kiss|sit|stand|open the door|come in|smile at|look at you|hand you|grab|touch|wave)[^*]*\*/i.test(body)
    const remote = /\b(text me|call me|on my way home|got home|miss you already|goodnight|gn|ttyl|see you tomorrow)\b/i.test(body)
    if ((now === 'texting' && !physical) || (now === 'in_person' && !remote)) return
    try {
      const out = await completeOnce(
        settingsRef.current,
        'You classify a roleplay chat. Return only JSON.',
        `Recent chat:\n${storyContext(convId)}\n\nLatest message from ${userNameFor(convId)}: ${body}\n\nAre they texting each other on their phones, or physically together in person right now? Return {"situation":"texting"} or {"situation":"in_person"}.`,
        40,
        { temperature: 0, validate: (v) => /texting|in_person/.test(v), maxAttempts: 3, priority: 'low' },
      )
      const next = /in_person/.test(out) ? 'in_person' : 'texting'
      if (next !== now) {
        await setSituation(convId, id, next)
        showToast(next === 'in_person' ? 'You are together now: replies are instant' : 'Back to texting')
      }
    } catch {
      /* keep the current situation */
    }
  }

  // ---------- memory ----------
  // Notes a character keeps: about themselves and about the user, either for
  // every chat (stored on the character) or for this chat only (stored on the
  // conversation). "All characters" notes about the user live in settings and
  // are only ever edited by hand.
  function memoryOf(convId, characterId) {
    const c = findCharacter(characterId)
    const conv = findConversation(convId)
    const chat = conv?.memories?.[characterId] ?? {}
    return {
      selfAll: c?.memory?.self ?? [],
      // Lasting looks (what a photo would show) and body: care habits and tendencies.
      selfLooks: c?.memory?.looks ?? [],
      selfBody: c?.memory?.body ?? [],
      userAll: c?.memory?.user ?? [],
      selfChat: chat.self ?? [],
      userChat: chat.user ?? [],
      global: settingsRef.current.userMemory ?? [],
    }
  }
  function memoryText(convId, characterId) {
    const m = memoryOf(convId, characterId)
    const t = (list) => list.map((n) => n.text).filter(Boolean)
    return { selfAll: t(m.selfAll), selfLooks: t(m.selfLooks), selfBody: t(m.selfBody), selfChat: t(m.selfChat), userAll: t(m.userAll), userChat: t(m.userChat), global: t(m.global) }
  }
  // where: 'all' | 'chat' | 'global'; about: 'self' | 'user', and for 'all' also 'looks' | 'body'
  async function changeNotes(convId, characterId, about, where, fn) {
    if (where === 'global') {
      commitSettings({ ...settingsRef.current, userMemory: fn(settingsRef.current.userMemory ?? []) })
      return
    }
    if (where === 'all') {
      const c = findCharacter(characterId)
      if (!c) return
      const memory = { ...(c.memory ?? {}), self: c.memory?.self ?? [], user: c.memory?.user ?? [] }
      memory[about] = fn(memory[about] ?? [])
      await putCharacter({ ...c, memory })
      return
    }
    const conv = findConversation(convId)
    if (!conv) return
    const memories = { ...(conv.memories ?? {}) }
    const cur = { self: memories[characterId]?.self ?? [], user: memories[characterId]?.user ?? [] }
    cur[about] = fn(cur[about])
    memories[characterId] = cur
    await putConversation({ ...conv, memories })
  }
  const note = (text, auto = false) => ({ id: makeId('n'), text: text.trim(), at: Date.now(), ...(auto ? { auto: true } : {}) })
  async function addNote(convId, characterId, about, where, text) {
    if (!text.trim()) return
    await changeNotes(convId, characterId, about, where, (list) => [...list, note(text)])
  }
  async function editNote(convId, characterId, about, where, id, text) {
    await changeNotes(convId, characterId, about, where, (list) =>
      text.trim() ? list.map((n) => (n.id === id ? { ...n, text: text.trim(), auto: false } : n)) : list.filter((n) => n.id !== id),
    )
  }
  async function deleteNote(convId, characterId, about, where, id) {
    await changeNotes(convId, characterId, about, where, (list) => list.filter((n) => n.id !== id))
  }

  const remembering = useRef(new Set())
  // Reads the recent conversation and files new notes in the right lists.
  async function rememberNow(convId, characterId, { quiet = false } = {}) {
    const c = findCharacter(characterId)
    if (!c || !hasUsableModel(settingsRef.current) || remembering.current.has(`${convId}:${characterId}`)) return
    remembering.current.add(`${convId}:${characterId}`)
    const userName = userNameFor(convId)
    try {
      const mem = memoryOf(convId, characterId)
      const listing = (label, list) => `${label}:\n${list.map((n) => `- [${n.id}] ${n.text}`).join('\n') || '- (none)'}`
      const real = isRealPerson(c)
      const nonSexual = keepsNonSexual(c)
      const looksNow = c.look?.description || c.appearance
      const out = await completeOnce(
        settingsRef.current,
        `You keep ${c.name}'s memory for an ongoing roleplay chat with ${userName}. Read the recent conversation and pull out facts worth remembering. Return only JSON.`,
        [
          `${c.name}: ${c.description}`,
          looksNow && !real ? `How ${c.name} looks: ${clip(looksNow, 600)}` : '',
          `Recent conversation:\n${storyContext(convId)}`,
          'Notes already kept:',
          listing(`About ${c.name}, always true`, mem.selfAll),
          listing(`How ${c.name} looks, always true`, mem.selfLooks),
          listing(`${c.name}'s body, care habits and tendencies, always true`, mem.selfBody),
          listing(`About ${c.name}, only in this chat`, mem.selfChat),
          listing(`About ${userName}, always true`, mem.userAll),
          listing(`About ${userName}, only in this chat`, mem.userChat),
          `Return JSON: {"self_all":[],"self_looks":[],"self_body":[],"self_chat":[],"user_all":[],"user_chat":[],"outdated":[],"situation":"texting or in_person"}
situation = are they texting each other on their phones right now, or physically together in person?
self = facts about ${c.name}; user = facts about ${userName}.
self_looks = lasting features of ${c.name} a photo would show: height, build and body size, eye colour, hair colour and texture, skin, face, tattoos, scars, piercings, glasses, usual style.
self_body = lasting facts about ${c.name}'s body and how they look after it: skincare, shaving and grooming, hair care, nails, scent, hygiene, fitness, diet and sleep habits, health facts they mention${nonSexual ? '' : ', sexual orientation, and sexual tendencies and preferences'}.
self_all = other stable facts about ${c.name} that stay true in every conversation: name, age, job, family, history, firm likes and dislikes, relationship to ${userName}.
user_all = stable facts about ${userName} that stay true in every conversation: appearance (eye colour, hair colour, height, build, tattoos), name, age, job, family, history, firm likes and dislikes.
_chat = things true right now in this conversation only: what they are wearing, how their hair is done, where they are, what time it is, what is happening, plans, current mood, items being shown or modelled.
${
  real
    ? `${c.name} is modelled on a real person: only note looks and body facts the conversation actually states, never invent them${nonSexual ? ', and nothing sexual' : ''}.`
    : !mem.selfLooks.length
      ? `No looks are kept for ${c.name} yet: fill self_looks with 5 to 8 lasting features that fit their description${looksNow ? ' and looks' : ''}, and self_body with 3 to 5 care and grooming habits that suit them, so they stay the same from now on. ${c.name} is an adult.`
      : ''
}
Each note under 15 words. Only new information that is not already kept. "outdated" lists the ids of kept notes that are no longer true. Use empty arrays when there is nothing new.`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        900,
        { temperature: 0.2, validate: (v) => v.includes('{'), maxAttempts: 4, priority: 'low' },
      )
      const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
      const outdated = new Set(Array.isArray(j.outdated) ? j.outdated : [])
      const merge = (list, add) => {
        const kept = list.filter((n) => !(n.auto && outdated.has(n.id)))
        const seen = new Set(kept.map((n) => n.text.toLowerCase()))
        const fresh = (Array.isArray(add) ? add : [])
          .map((t) => String(t).trim())
          .filter((t) => t && t.length < 200 && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
          .map((t) => note(t, true))
        return [...kept, ...fresh].slice(-60)
      }
      const body = Array.isArray(j.self_body) ? j.self_body.filter((t) => !nonSexual || !isSexualNote(t)) : []
      await changeNotes(convId, characterId, 'self', 'all', (l) => merge(l, j.self_all))
      await changeNotes(convId, characterId, 'looks', 'all', (l) => merge(l, j.self_looks))
      await changeNotes(convId, characterId, 'body', 'all', (l) => merge(l, body))
      await changeNotes(convId, characterId, 'user', 'all', (l) => merge(l, j.user_all))
      await changeNotes(convId, characterId, 'self', 'chat', (l) => merge(l, j.self_chat))
      await changeNotes(convId, characterId, 'user', 'chat', (l) => merge(l, j.user_chat))
      const conv = findConversation(convId)
      if (conv)
        await putConversation({
          ...conv,
          memoryAt: { ...(conv.memoryAt ?? {}), [characterId]: conversationMessages(convId).length },
          ...(j.situation === 'in_person' || j.situation === 'texting' ? { situation: { ...(conv.situation ?? {}), [characterId]: j.situation } } : {}),
        })
      if (!quiet) showToast(`${c.name.split(' ')[0]}'s memory updated`)
    } catch (err) {
      if (!quiet) fail(err)
    } finally {
      remembering.current.delete(`${convId}:${characterId}`)
    }
  }
  // Memory → Fill in: lasting looks and body notes from everything known about
  // them. Fictional characters get gaps filled with details that fit; real
  // people only get what their profile or chats say.
  async function fillLooks(convId, characterId) {
    const c = findCharacter(characterId)
    if (!c) return 0
    if (!hasUsableModel(settingsRef.current)) {
      setNotice('Filling this in needs an AI model. Add an API key in Settings first.')
      return 0
    }
    const real = isRealPerson(c)
    const nonSexual = keepsNonSexual(c)
    const mem = memoryOf(convId, characterId)
    const listing = (label, list) => `${label}:\n${list.map((n) => `- [${n.id}] ${n.text}`).join('\n') || '- (none)'}`
    const looksNow = c.look?.description || c.appearance
    const first = c.name.split(' ')[0]
    try {
      const out = await completeOnce(
        settingsRef.current,
        `You keep ${c.name}'s memory for a texting roleplay app. Return only JSON.`,
        [
          `${c.name}: ${c.description}`,
          looksNow ? `How ${c.name} looks: ${clip(looksNow, 800)}` : '',
          c.persona ? `Their character brief:\n${clip(c.persona, 5000)}` : '',
          convId && conversationMessages(convId).length ? `Recent conversation:\n${storyContext(convId)}` : '',
          'Notes already kept:',
          listing(`About ${c.name}`, mem.selfAll),
          listing('How they look', mem.selfLooks),
          listing('Their body, care habits and tendencies', mem.selfBody),
          `Return JSON: {"looks":[],"body":[],"move_to_looks":[],"move_to_body":[]}
looks = up to 10 lasting features a photo would show: height, build and body size, eye colour, hair colour and texture, skin, face, tattoos, scars, piercings, glasses, usual style.
body = up to 10 lasting facts about their body and how they look after it: skincare, shaving and grooming, hair care, nails, scent, hygiene, fitness, diet and sleep habits, health facts${nonSexual ? '' : ', sexual orientation, and sexual tendencies and preferences when the brief or conversation shows them'}.
move_to_looks / move_to_body = ids of notes under "About ${c.name}" that belong in those lists instead.
Each note under 15 words, a plain statement without their name, e.g. "Hazel eyes" or "Never skips sunscreen". Only things not already kept.
${
  real
    ? `${c.name} is modelled on a real person: only what the brief, the looks above or the conversation actually say. Never invent features or habits${nonSexual ? ', and nothing sexual' : ''}. Empty arrays are fine.`
    : `Fill gaps with details that fit everything known about them, believable and consistent. ${c.name} is an adult.`
}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        700,
        { temperature: real ? 0.2 : 0.6, validate: (v) => v.includes('{'), maxAttempts: 4 },
      )
      const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
      const ids = (k) => new Set(Array.isArray(j[k]) ? j[k].map(String) : [])
      const toLooks = ids('move_to_looks')
      const toBody = ids('move_to_body')
      const fresh = (list, add, filter) => {
        const seen = new Set(list.map((n) => n.text.toLowerCase()))
        return (Array.isArray(add) ? add : [])
          .map((t) => String(t ?? '').replace(/\s+/g, ' ').trim())
          .filter((t) => t && t.length < 200 && filter(t) && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
          .slice(0, 12)
          .map((t) => note(t, true))
      }
      const cur = findCharacter(characterId) ?? c
      const self = cur.memory?.self ?? []
      const looks = [...(cur.memory?.looks ?? []), ...self.filter((n) => toLooks.has(n.id))]
      const body = [...(cur.memory?.body ?? []), ...self.filter((n) => toBody.has(n.id) && !toLooks.has(n.id))]
      const newLooks = fresh(looks, j.looks, () => true)
      const newBody = fresh(body, j.body, (t) => !nonSexual || !isSexualNote(t))
      const moved = self.filter((n) => toLooks.has(n.id) || toBody.has(n.id)).length
      await putCharacter({
        ...cur,
        memory: {
          ...(cur.memory ?? {}),
          self: self.filter((n) => !toLooks.has(n.id) && !toBody.has(n.id)),
          looks: [...looks, ...newLooks].slice(-40),
          body: [...body, ...newBody].slice(-40),
        },
      })
      const added = newLooks.length + newBody.length
      showToast(
        added || moved
          ? `${first}: ${added ? `${added} new note${added === 1 ? '' : 's'}` : ''}${added && moved ? ', ' : ''}${moved ? `${moved} sorted into place` : ''}`
          : real
            ? `Nothing more about how ${first} looks in their profile or chats`
            : `Nothing new to add for ${first}`,
      )
      return added
    } catch (err) {
      fail(err)
      return 0
    }
  }
  function maybeRemember(convId, characterId) {
    if (settingsRef.current.autoMemory === false) return
    const conv = findConversation(convId)
    const since = conversationMessages(convId).length - (conv?.memoryAt?.[characterId] ?? 0)
    if (since >= 6) rememberNow(convId, characterId, { quiet: true })
  }

  // Histories name themselves: a short episode-style title after 8 messages,
  // refreshed once more at 40. Renaming by hand always wins.
  const titling = useRef(new Set())
  async function maybeAutoTitle(convId) {
    const conv = findConversation(convId)
    if (!conv || conv.title || settingsRef.current.autoTitles === false || !hasUsableModel(settingsRef.current)) return
    const n = conversationMessages(convId).filter((m) => m.sender !== 'system').length
    const stage = n >= 40 ? 2 : n >= 8 ? 1 : 0
    if (stage <= (conv.autoTitleStage ?? 0) || titling.current.has(convId)) return
    titling.current.add(convId)
    try {
      const out = await completeOnce(
        settingsRef.current,
        'You name chapters of an ongoing story told through text messages. Reply with the title only.',
        `Conversation so far:\n${storyContext(convId)}\n\nGive this conversation a short, evocative title of 2 to 5 words, like a TV episode name. No quotes, no emojis.`,
        40,
        { temperature: 0.7, validate: (v) => v.trim().length > 1 && v.trim().length < 90, maxAttempts: 3, priority: 'low' },
      )
      const title = stripHiddenTags(out).split('\n')[0].replace(/^["'“”*#\s]+|["'“”*.\s]+$/g, '').slice(0, 60)
      if (title) await patchConversation(convId, { autoTitle: title, autoTitleStage: stage })
    } catch {
      /* a title is a nicety */
    } finally {
      titling.current.delete(convId)
    }
  }

  // ---------- satisfaction games ----------
  function gameAllowed(convId, characterId) {
    const st = settingsRef.current
    if (st.games === false || keepsNonSexual(findCharacter(characterId))) return false
    const every = { rare: 12, normal: 6, often: 3 }[st.gameFrequency] ?? 6
    const recent = conversationMessages(convId).filter((m) => m.sender === 'character').slice(-(every - 1))
    return !recent.some((m) => m.game)
  }
  // Attaches a challenge to a message and opens it if that chat is on screen.
  async function offerGame(message, game) {
    if (!game || !gameAllowed(message.conversationId, message.characterId)) return message
    const next = { ...message, game: { ...game, status: 'pending', at: Date.now() } }
    await putMessage(next, false)
    if (currentChatId() === message.conversationId) setActiveGame({ messageId: message.id })
    return next
  }
  function startGame(messageId) {
    setActiveGame({ messageId })
  }
  function closeGame() {
    setActiveGame(null)
  }
  async function finishGame(messageId, result) {
    setActiveGame(null)
    const m = findMessage(messageId)
    if (!m?.game) return
    await updateMessage(messageId, (x) => ({ ...x, game: { ...x.game, status: 'played', result } }))
    const info = GAMES[m.game.type]
    const character = findCharacter(m.characterId)
    const userName = userNameFor(m.conversationId)
    const now = Date.now()
    await putMessage({
      id: makeId('m'),
      conversationId: m.conversationId,
      sender: 'system',
      versions: [{ text: `🎮 ${userName} played ${info.name}: ${result.accuracy}% · ${result.rating} · best combo ${result.combo}`, createdAt: now }],
      versionIndex: 0,
      createdAt: now,
    })
    if (!character) return
    interrupt()
    await generateFor(m.conversationId, character.id, {
      mode: 'reply',
      token: tokenRef.current,
      direction: `${userName} just took on your challenge (${info.name}${m.game.goal ? `: "${m.game.goal}"` : ''}, difficulty ${m.game.difficulty}, speed ${m.game.speed}). Result: ${result.accuracy}% accuracy, rated "${result.rating}", best streak ${result.combo}, ${result.miss} misses. React in character to exactly how well they did. Do not start another challenge in this message.`,
    })
  }

  // ---------- banter ----------
  function scheduleBanter(convId) {
    banterTimer.current.cancel()
    const conv = findConversation(convId)
    if (!conv || currentChatId() !== convId) return
    const names = conv.characterIds
      .map((id) => findCharacter(id))
      .filter((c) => c && !c.blocked)
      .map((c) => ({ id: c.id, name: c.name }))
    const last = [...recentHistory(convId)].reverse().find((m) => m.sender !== 'system' && m.sender !== 'sensory')
    const plan = planBanter({
      autoBanter: settingsRef.current.autoBanter,
      aiCharacterIds: names.map((n) => n.id),
      characterNames: names,
      lastSpeakerId: last ? (last.sender === 'user' ? 'user' : (last.characterId ?? null)) : null,
      lastText: last ? messageText(last) : '',
      random: Math.random,
    })
    if (plan.type === 'none') return
    banterTimer.current.schedule(plan.delayMs, () => {
      generateFor(convId, plan.speakerId, { mode: plan.type === 'reply' ? 'addressed' : 'spontaneous' })
    })
  }

  // ---------- replies ----------
  function typingFor(convId, name) {
    return (attempt) => {
      if (tokenRef.current < 0) return
      setTyping({ convId, name, attempt, label: attempt > 1 ? `${attemptLabel(attempt)}…` : '' })
    }
  }
  async function hdProfile(character) {
    if (!character?.hdVoiceId) return null
    try {
      return (await (await getDb()).get('voices', character.hdVoiceId)) ?? null
    } catch {
      return null
    }
  }
  async function speakIfOn(convId, characterId, text, mood, voice) {
    if (!settingsRef.current.ttsEnabled || !memberIds(convId).includes(characterId)) return
    if (voice?.status === 'ready') {
      const blob = await loadAudio(voice.audioId)
      if (blob) return playBlob(blob)
    }
    const character = findCharacter(characterId)
    await speak(text, character, settingsRef.current, (why) => showToast(`AI voice failed, used device voice. ${why}`, 4000), mood, { script: text, profile: await hdProfile(character) })
  }

  async function hesitate(convId, name, live) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    setTyping({ convId, name, attempt: 1, label: '' })
    await wait(1200 + Math.random() * 900)
    if (!live()) return
    setTyping((t) => (t?.convId === convId ? null : t))
    await wait(1600 + Math.random() * 1400)
    if (!live()) return
    setTyping({ convId, name, attempt: 1, label: '' })
    await wait(900 + Math.random() * 800)
  }
  // A view-once photo you sent is gone once they've answered it.
  async function closeViewOnce(convId, before) {
    for (const m of conversationMessages(convId).filter((x) => x.sender === 'user' && x.viewOnce && !x.viewOnceOpened && x.createdAt <= before))
      await updateMessage(m.id, (x) => ({ ...x, image: undefined, viewOnceOpened: Date.now() }))
  }
  // You open a view-once photo they sent: one look, then it's gone for good.
  async function openedViewOnce(messageId) {
    const m = findMessage(messageId)
    const v = m?.versions[m.versionIndex]
    if (!v?.photo?.viewOnce || m.viewedOnce) return
    await updateMessage(messageId, (x) => ({ ...x, viewedOnce: Date.now() }))
    const id = v.photo.imageId
    if (id) {
      await (await getDb()).delete('images', id)
      noteDeleted('images', [id])
      setImages(imagesRef.current.filter((i) => i.id !== id))
    }
  }

  async function generateFor(convId, characterId, opts) {
    const token = opts.token ?? tokenRef.current
    // Simulated deliveries keep going even when you type or send meanwhile.
    const live = () => opts.keep || token === tokenRef.current
    const character = findCharacter(characterId)
    const conv = findConversation(convId)
    if (!character || character.blocked || !conv?.characterIds.includes(characterId)) return null
    setTyping({ convId, name: character.name, attempt: 1, label: '' })
    let created = null
    const ctx = promptContext(convId, characterId)
    try {
      let result
      try {
        result = await generateReply({
          settings: settingsRef.current,
          character,
          characters: charactersRef.current,
          userName: userNameFor(convId),
          history: recentHistory(convId),
          mode: opts.mode,
          direction: opts.direction,
          ...ctx,
          ...(opts.forceRemove ? { autoRemove: true } : {}),
          onAttempt: typingFor(convId, character.name),
          onModels,
          // Daily moments and other unprompted texts wait behind replies you're waiting for.
          priority: opts.priority ?? (opts.mode === 'spontaneous' && !opts.keep ? 'low' : 'high'),
          tier: momentTier(convId, opts),
        })
      } catch (err) {
        diag('error', `No reply from ${character.name}`, { kind: err?.kind, status: err?.status, error: String(err?.message ?? err), mode: opts.mode })
        if (live()) fail(err)
        return null
      }
      diag('ok', `${character.name} replied`, { model: result.modelId, attempts: result.attempts, mode: opts.mode, chars: result.text?.length, ...(result.tier ? { picked: result.tier === 'best' ? 'best model (big moment)' : 'fast model (small talk)' } : {}) })
      if (!live()) return null
      const record = replyRecord(result, ctx, { mode: opts.mode ?? 'reply', direction: opts.direction ?? '' })
      const checked = await continuityCheck(convId, characterId, result.text, ctx)
      if (checked) {
        record.continuity = checked
        result = { ...result, text: checked.fixed }
      }
      if (!live()) return null
      let final = mediaRef.current?.claimEdit(convId, characterId, await finalizeReply(convId, result.text)) ?? (await finalizeReply(convId, result.text))
      if (chatSafetyProblem(final.text, [character])) final = { ...final, text: "Let's keep this friendly.", photo: null }
      const texting = situationOf(convId, characterId) === 'texting'
      // Upset enough to leave you on read: no text now, an answer later.
      if (final.seen && !final.text && texting && opts.mode !== 'regen') {
        await leaveOnRead(convId, characterId, final.seen.minutes)
        return null
      }
      if (final.react && opts.mode !== 'spontaneous') await reactToUser(convId, characterId, final.react)
      if (final.later) await addPromise(convId, characterId, final.later.at, final.later.about)
      if (final.status) await patchCharacter(characterId, { status: { text: final.status, at: Date.now() } })
      if (final.countdown) await worldRef.current?.addCountdown(convId, { ...final.countdown, by: characterId }, { quiet: false })
      if (final.finger) lifeRef.current?.neverFinger(convId, characterId)
      if (!final.text && !final.photo && !final.gif && !final.song && !final.location && !final.link && !final.sticker && !final.meme && !final.dump && !final.clip && !final.doodle) return null
      // Simulated texting: they take a moment to type it out.
      if (opts.humanTyping && currentChatId() === convId && document.visibilityState === 'visible')
        await new Promise((r) => setTimeout(r, Math.max(1200, Math.min(9000, (final.text?.length ?? 20) * 45))))
      const backdated = opts.at && opts.at < Date.now() - 30000 ? opts.at : null
      // Unsure what to say: typing, stopping, typing again.
      if (final.hesitate && texting && !backdated && live() && currentChatId() === convId && document.visibilityState === 'visible') {
        await hesitate(convId, character.name, live)
        if (!live()) return null
      }
      // The story moved somewhere new: a scene card comes first.
      if (final.scene && live()) await lifeRef.current?.addScene(convId, final.scene, (backdated ?? Date.now()) - 1)
      const asVoice = final.voice && settingsRef.current.voiceNotes !== 'off'
      let voice = null
      if (asVoice) {
        setTyping({ convId, name: character.name, attempt: 1, label: '🎤 recording a voice note…' })
        voice = await mediaRef.current.makeVoiceNote(final.text, character, final.mood)
        if (!live()) return null
      }
      // Their own stickers, and nothing of themselves from real people.
      if (final.sticker) final.stickerValue = studioRef.current?.stickerFor(characterId, final.sticker) ?? null
      if (isRealPerson(character)) final.clip = null
      const parts = texting && settingsRef.current.bursts !== false && !asVoice ? splitBurst(final.text) : [final.text]
      const rate = texting && !asVoice ? typoRate(character) : 0
      for (let i = 0; i < parts.length; i++) {
        const last = i === parts.length - 1
        if (i > 0) {
          if (!live()) break
          if (!backdated) {
            setTyping({ convId, name: character.name, attempt: 1, label: '' })
            await new Promise((r) => setTimeout(r, burstGap(parts[i])))
            if (!live()) break
          }
        }
        const now = backdated ? backdated + i * 4000 : Date.now()
        let text = parts[i]
        const typo = text && rate && Math.random() < rate ? makeTypo(text, now) : null
        if (typo) text = typo.text
        created = {
          id: makeId('m'),
          conversationId: convId,
          sender: 'character',
          characterId,
          versions: [
            {
              text,
              ...(final.voiceScript ? { voiceScript: final.voiceScript } : {}),
              createdAt: now,
              attempt: result.attempts,
              modelId: result.modelId,
              mood: final.mood,
              events: final.events,
              ...(last && final.photo ? { photo: { ...final.photo, status: 'developing', ...(final.viewOnce ? { viewOnce: true } : {}) } } : {}),
              ...(last ? cardsOf(final) : {}),
              ...(voice ? { voice } : {}),
              ...(last && final.effect ? { effect: final.effect } : {}),
              ...(final.hidden ? { hidden: true } : {}),
            },
          ],
          versionIndex: 0,
          createdAt: now,
          ...(parts.length > 1 ? { burst: i } : {}),
        }
        await putMessage(created)
        saveReplyInfo(created.id, 0, parts.length > 1 ? { ...record, part: i + 1, parts: parts.length } : record)
        if (last && final.effect && !backdated && currentChatId() === convId && document.visibilityState === 'visible') playEffect(final.effect)
        if (last && final.photo) developPhoto(created.id, 0)
        if (last && final.gif) resolveGif(created.id, 0)
        if (last) studioRef.current?.developMedia(created.id, 0)
        if (typo) fixTypoLater(created, typo, !!backdated)
        if (last && final.unsend && !backdated) unsendLater(created.id)
      }
      if (!created) return null
      if (final.lists?.length) await storyRef.current?.applyListTags(convId, characterId, final.lists)
      if (final.clue) await lifeRef.current?.mysteryClue(convId, characterId, final.clue)
      if (final.secret && texting) await livesRef.current?.unlockSecret(convId, characterId)
      if (final.song) livesRef.current?.noteSong(characterId, final.song, final.mood)
      if (final.outfit) livesRef.current?.setOutfit(characterId, final.outfit)
      if (final.people?.length) castRef.current?.notePeople(characterId, final.people)
      if (final.poll && texting) await castRef.current?.createPoll(convId, final.poll.question, final.poll.options, { by: characterId })
      if (final.choices?.length && texting) await storyRef.current?.offerChoices(convId, created.id, final.choices)
      await closeViewOnce(convId, created.createdAt)
      if (final.game) created = await offerGame(created, final.game)
      maybeRemember(convId, characterId)
      maybeAutoTitle(convId)
      lifeRef.current?.afterReply(convId, characterId)
      storyRef.current?.storyAfterReply(convId, characterId)
      bumpStoryArcs(characterId).catch(() => null)
      castRef.current?.castAfterReply(convId, characterId)
      if (final.call && texting && opts.mode !== 'regen') window.setTimeout(() => mediaRef.current?.ringUser(convId, characterId, final.text), 2500 + Math.random() * 4000)
      if (!live()) return created
      preloadFor(created.id)
      setTyping((t) => (t?.convId === convId ? null : t))
      await speakIfOn(convId, characterId, final.voiceScript || final.text, final.mood, voice)
      if (currentChatId() === convId) suggestReplies(convId)
      return created
    } catch (err) {
      // The AI answered but something after that broke: say so instead of going quiet.
      diag('error', `Reply from ${character.name} broke after the AI answered`, { error: String(err?.message ?? err), stack: String(err?.stack ?? '').slice(0, 1500) })
      if (live()) fail(`${character.name}'s reply couldn't be shown: ${err?.message ?? err}. Details in Settings → Diagnostics.`)
      return created
    } finally {
      setTyping((t) => (t?.convId === convId ? null : t))
      if (live() && !opts.noBanter) scheduleBanter(convId)
    }
  }

  // Diagnostics: build the real prompt for a chat and ask for a reply, without saving anything.
  async function dryRunReply(convId) {
    const conv = findConversation(convId)
    const characterId = conv?.characterIds.find((id) => !findCharacter(id)?.blocked)
    const character = findCharacter(characterId)
    if (!character) throw new Error('That chat has nobody who can reply.')
    const ctx = promptContext(convId, characterId)
    const t0 = Date.now()
    let attempts = 0
    const result = await generateReply({
      settings: settingsRef.current,
      character,
      characters: charactersRef.current,
      userName: userNameFor(convId),
      history: recentHistory(convId),
      mode: 'reply',
      ...ctx,
      onAttempt: (n) => (attempts = n),
      onModels: () => {},
    })
    return { name: character.name, text: result.text, modelId: result.modelId, attempts: result.attempts ?? attempts, ms: Date.now() - t0 }
  }

  // A slip of the thumb, then the fix: an "*word" text or a quiet edit.
  function fixTypoLater(message, typo, instant) {
    const fix = async () => {
      if (Math.random() < 0.55) {
        const at = instant ? message.createdAt + 2000 : Date.now()
        await putMessage({
          id: makeId('m'),
          conversationId: message.conversationId,
          sender: 'character',
          characterId: message.characterId,
          versions: [{ text: `*${typo.word}`, createdAt: at, mood: message.versions[0].mood, events: message.versions[0].events }],
          versionIndex: 0,
          createdAt: at,
          typoFix: true,
        })
      } else
        await updateMessage(message.id, (m) => ({
          ...m,
          versions: m.versions.map((v, i) => (i === 0 ? { ...v, text: v.text.replace(typo.wrong, typo.word), edited: true, editedAt: Date.now() } : v)),
        }))
    }
    if (instant) fix()
    else window.setTimeout(fix, 1400 + Math.random() * 1800)
  }
  // "unsent a message": gone a few seconds after you saw it.
  function unsendLater(messageId) {
    window.setTimeout(async () => {
      const m = await updateMessage(messageId, (x) => ({ ...x, unsent: true, unsentAt: Date.now() }))
      if (m) await refreshPreview(m.conversationId)
    }, 4500 + Math.random() * 4000)
  }

  // Reply-to: the message the user is answering, shown above the text box.
  function startReply(messageId) {
    const m = findMessage(messageId)
    if (!m) return
    const from = m.sender === 'user' ? userNameFor(m.conversationId) : findCharacter(m.characterId)?.name ?? 'Someone'
    setReplyDraft({ convId: m.conversationId, id: m.id, from, text: stripHiddenTags(messageText(m)) || (m.photo || m.image ? '📷 Photo' : '') })
  }
  function cancelReply() {
    setReplyDraft(null)
  }

  // extra: { gift, gif, sticker, at } for gifts, GIFs, stickers and scheduled texts.
  async function send(convId, text, image, quote, extra = {}) {
    const body = (text ?? '').trim()
    if (!body && !image && !extra.gift && !extra.gif && !extra.sticker && !extra.voiceNote) return
    const chatBlock = chatSafetyProblem(body, memberIds(convId).map((id) => findCharacter(id)).filter(Boolean))
    if (chatBlock) {
      showToast(`Can't send that: ${chatBlock}.`)
      return
    }
    const doodle = !!(extra.doodle && image)
    // Scheduled texts go out in the background without cutting off a reply
    // that is being written somewhere else.
    if (!extra.background) interrupt()
    if (!extra.background || currentChatId() === convId) clearSuggestions()
    const token = tokenRef.current
    const now = extra.at && extra.at < Date.now() ? extra.at : Date.now()
    const sentId = makeId('m')
    const effect = effectName(extra.effect) || (settingsRef.current.autoEffects !== false && !extra.background ? effectFor(body) : null)
    await putMessage({
      id: sentId,
      conversationId: convId,
      sender: 'user',
      versions: [{ text: body || (image ? (doodle ? 'Sent a doodle.' : 'Sent a photo.') : ''), createdAt: now }],
      versionIndex: 0,
      createdAt: now,
      image,
      ...(doodle ? { doodle: true } : {}),
      ...(extra.gift ? { gift: extra.gift } : {}),
      ...(extra.gif ? { gif: extra.gif } : {}),
      ...(extra.sticker ? { sticker: extra.sticker } : {}),
      ...(extra.at ? { scheduled: true } : {}),
      ...(extra.storyReply ? { storyReply: extra.storyReply } : {}),
      ...(extra.voiceNote ? { voiceNote: extra.voiceNote } : {}),
      ...(extra.voicemail ? { voicemail: true } : {}),
      ...(effect ? { effect } : {}),
      ...(extra.hidden ? { hidden: true } : {}),
      ...(extra.viewOnce && image ? { viewOnce: true } : {}),
      ...(quote ? { replyTo: { id: quote.id, from: quote.from, text: clip(quote.text, 300) } } : {}),
    })
    if (effect && currentChatId() === convId) playEffect(effect)
    if (quote && !extra.background) setReplyDraft(null)
    if (image) captionPhoto(sentId)
    const conv = findConversation(convId)
    if (!conv) return
    await lifeRef.current?.onUserSend(convId, extra, body)
    // Texting again ends being left on read; they answer this instead.
    if (conv.seen || conv.promises?.some((p) => p.kind === 'after-read'))
      await putConversation({ ...findConversation(convId), seen: undefined, promises: (conv.promises ?? []).filter((p) => p.kind !== 'after-read') })
    if (/^\s*stop\s*$/i.test(body) && !conv.unsubscribed) await setSubscribed(convId, false)
    else if (/^\s*(start|unstop)\s*$/i.test(body) && conv.unsubscribed) await setSubscribed(convId, true)
    if (settingsRef.current.simulatedTexting && body) await checkSituation(convId, body)
    if (simulating(convId)) return scheduleReplies(convId, body)
    await replyTo(convId, body, token)
  }

  // A one-line description of a photo you sent, so it can be remembered
  // once it is too old to send along as a picture.
  async function captionPhoto(messageId) {
    const m = findMessage(messageId)
    if (!m?.image || m.imageCaption || !hasUsableModel(settingsRef.current)) return
    try {
      const out = await completeOnce(settingsRef.current, 'Describe this photo in one short sentence for someone who cannot see it: who or what is in it, where, and the notable details. No preamble.', 'Describe the photo.', 120, {
        image: m.image,
        maxAttempts: 2,
        priority: 'low',
      })
      const caption = clip(stripHiddenTags(out).replace(/\s+/g, ' ').trim(), 220)
      if (caption) await updateMessage(messageId, (x) => ({ ...x, imageCaption: caption }))
    } catch {
      /* a caption is a nice-to-have */
    }
  }

  // ---------- reply suggestions and ghost-writing ----------
  const [suggestions, setSuggestions] = useState(null)
  const suggestToken = useRef(0)
  function clearSuggestions() {
    suggestToken.current += 1
    setSuggestions(null)
  }
  function userVoice(convId, n = 10) {
    const all = messagesRef.current.filter((m) => m.sender === 'user' && messageText(m) && !m.gift)
    const here = all.filter((m) => m.conversationId === convId)
    return (here.length >= 4 ? here : all).slice(-n).map((m) => clip(stripHiddenTags(messageText(m)), 160))
  }
  function suggestReplies(convId, { force = false } = {}) {
    const st = settingsRef.current
    if ((!force && st.replySuggestions === false) || !hasUsableModel(st)) return
    const k = ++suggestToken.current
    window.setTimeout(
      async () => {
        if (k !== suggestToken.current || currentChatId() !== convId) return
        const msgs = conversationMessages(convId).filter((m) => m.sender !== 'system')
        const last = msgs.at(-1)
        if (!last || last.sender !== 'character') return
        setSuggestions({ convId, forId: last.id, list: [], loading: true })
        const userName = userNameFor(convId)
        const voice = userVoice(convId)
        try {
          const out = await completeOnce(
            settingsRef.current,
            `You suggest what ${userName} could text back next in an ongoing roleplay chat. Reply with JSON only.`,
            [
              `Conversation:\n${storyContext(convId)}`,
              voice.length ? `How ${userName} usually texts:\n${voice.map((x) => `- ${x}`).join('\n')}` : '',
              `Write three different replies ${userName} could send next, in their own voice, each under 22 words. Return {"sweet":"…","funny":"…","bold":"…"}.`,
            ]
              .filter(Boolean)
              .join('\n\n'),
            320,
            { temperature: 0.95, validate: (v) => v.includes('{'), maxAttempts: 3, priority: 'low' },
          )
          if (k !== suggestToken.current) return
          const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
          const list = [
            ['💗', 'sweet'],
            ['😂', 'funny'],
            ['🔥', 'bold'],
          ]
            .map(([icon, key]) => ({ icon, key, text: stripHiddenTags(String(j[key] ?? '')).replace(/^["“]|["”]$/g, '').trim() }))
            .filter((x) => x.text)
          setSuggestions(list.length ? { convId, forId: last.id, list } : null)
        } catch {
          if (k === suggestToken.current) setSuggestions(null)
        }
      },
      force ? 0 : 1200,
    )
  }
  // The wand in the message box: a few words become your full text, in your voice.
  async function writeMyReply(convId, draft) {
    const st = settingsRef.current
    const userName = userNameFor(convId)
    const voice = userVoice(convId, 12)
    const out = await completeOnce(
      st,
      `You ghost-write ${userName}'s next text in an ongoing roleplay chat. Write as ${userName}, in their usual voice and style, never as anyone else. Reply with the message text only.`,
      [
        `Conversation:\n${storyContext(convId)}`,
        voice.length ? `How ${userName} usually texts:\n${voice.map((x) => `- ${x}`).join('\n')}` : '',
        `What ${userName} wants to say: ${draft}`,
        `Write the text ${userName} would send. Keep their tone and intent, make it read naturally, keep it about as long as their usual texts unless the idea needs more. No quotes and no name in front.`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      450,
      { temperature: 0.8, maxAttempts: 4 },
    )
    noteEvent('wand')
    return stripHiddenTags(out)
      .replace(new RegExp(`^${userName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`, 'i'), '')
      .replace(/^["“]([\s\S]*)["”]$/, '$1')
      .trim()
  }

  // ---------- scheduled texts ----------
  async function scheduleText(convId, text, at, quote) {
    const conv = findConversation(convId)
    if (!conv || !text.trim()) return
    const item = { id: makeId('sch'), text: text.trim(), at, ...(quote ? { quote } : {}) }
    await putConversation({ ...conv, scheduled: [...(conv.scheduled ?? []), item].sort((a, b) => a.at - b.at) })
    noteEvent('scheduled')
    if (quote) setReplyDraft(null)
    showToast(`Scheduled for ${new Date(at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`)
  }
  async function editScheduled(convId, id, patch) {
    const conv = findConversation(convId)
    if (!conv) return
    await putConversation({ ...conv, scheduled: (conv.scheduled ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)).sort((a, b) => a.at - b.at) })
  }
  async function cancelScheduled(convId, id) {
    const conv = findConversation(convId)
    if (conv) await putConversation({ ...conv, scheduled: (conv.scheduled ?? []).filter((x) => x.id !== id) })
  }
  async function sendScheduledNow(convId, id) {
    const conv = findConversation(convId)
    const item = conv?.scheduled?.find((x) => x.id === id)
    if (!item) return
    await cancelScheduled(convId, id)
    await send(convId, item.text, undefined, item.quote)
  }

  // ---------- promises, scheduled texts, birthdays, daily moments ----------
  const lifeBusy = useRef(false)
  async function lifeTick() {
    mediaRef.current?.wakeTick()
    morningTick().catch(() => {})
    if (lifeBusy.current) return
    lifeBusy.current = true
    try {
      const now = Date.now()
      const userName = settingsRef.current.displayName || 'You'
      for (const conv of [...conversationsRef.current]) {
        for (const item of (conv.scheduled ?? []).filter((x) => x.at <= now)) {
          const cur = findConversation(conv.id)
          await putConversation({ ...cur, scheduled: (cur.scheduled ?? []).filter((x) => x.id !== item.id) })
          await send(conv.id, item.text, undefined, item.quote, { at: item.at, background: true })
        }
        for (const pr of (conv.promises ?? []).filter((x) => x.at <= now)) {
          const cur = findConversation(conv.id)
          await putConversation({ ...cur, promises: (cur.promises ?? []).filter((x) => x.id !== pr.id), ...(pr.kind === 'after-read' ? { seen: undefined } : {}) })
          const c = findCharacter(pr.characterId)
          if (!c || c.blocked || cur.unsubscribed || !hasUsableModel(settingsRef.current)) continue
          const direction =
            pr.kind === 'after-read'
              ? pr.about
              : `Earlier you told ${userName} you would text them around now${pr.about ? ` about: ${pr.about}` : ''}. Keep that promise naturally.`
          const msg = await generateFor(conv.id, pr.characterId, { mode: 'spontaneous', direction, keep: true, noBanter: true, at: pr.at })
          if (msg) {
            if (pr.kind !== 'after-read') noteEvent('kept-promise')
            await announce(conv.id, pr.characterId, msg)
          }
        }
      }
      await celebrations()
      await lifeRef.current?.tick()
      await worldRef.current?.worldTick()
      await livesRef.current?.livesTick()
      await castRef.current?.castTick()
    } finally {
      lifeBusy.current = false
    }
  }
  function localDay(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  async function celebrations() {
    const st = settingsRef.current
    if (!hasUsableModel(st) || document.visibilityState !== 'visible') return
    const d = new Date()
    if (d.getHours() < 8 || inQuietHours(st)) return
    const today = localDay(d)
    const done = { ...(st.celebrated ?? {}) }
    const userName = st.displayName || 'You'
    const oneToOne = conversationsRef.current
      .filter((c) => !c.archived && !c.unsubscribed && c.characterIds.length === 1 && findCharacter(c.characterIds[0]) && !findCharacter(c.characterIds[0]).blocked)
      .sort((a, b) => Number(!!findCharacter(b.characterIds[0])?.favorite) - Number(!!findCharacter(a.characterIds[0])?.favorite) || b.updatedAt - a.updatedAt)
    const jobs = []
    if (st.userBirthday && st.userBirthday.slice(-5) === today.slice(5) && !done[`bday-${today.slice(0, 4)}`]) {
      done[`bday-${today.slice(0, 4)}`] = today
      for (const c of oneToOne.slice(0, 3))
        jobs.push([c.id, c.characterIds[0], `Today is ${userName}'s birthday. Text them happy birthday in your own way, warm and personal.`, 'birthday'])
    }
    for (const c of oneToOne) {
      const ch = findCharacter(c.characterIds[0])
      const key = `cbday-${ch.id}-${today.slice(0, 4)}`
      if (ch.birthday && ch.birthday.slice(-5) === today.slice(5) && !done[key]) {
        done[key] = today
        showToast(`🎂 It's ${ch.name}'s birthday today`, 5000, { label: 'Text them', run: () => go({ name: 'chat', id: c.id, tab: 'chat' }) })
        jobs.push([c.id, ch.id, `Today is your birthday. Text ${userName} about it in your own way: plans, feelings, or fishing for a happy birthday.`, 'their-birthday'])
      }
    }
    const startOf = (t) => new Date(new Date(t).toDateString()).getTime()
    for (const c of oneToOne) {
      if (!c.createdAt) continue
      const days = Math.round((startOf(d) - startOf(c.createdAt)) / 86_400_000)
      const s0 = new Date(c.createdAt)
      let label = null
      if (days === 30) label = 'one month'
      else if (days === 100) label = '100 days'
      else if (days >= 365 && s0.getMonth() === d.getMonth() && s0.getDate() === d.getDate()) label = `${Math.round(days / 365)} year${days >= 730 ? 's' : ''}`
      const key = `anniv-${c.id}-${label}`
      if (label && !done[key]) {
        done[key] = today
        jobs.push([c.id, c.characterIds[0], `It has been exactly ${label} since you and ${userName} first started talking. Bring it up in your own way.`, 'anniversary'])
      }
    }
    // Each day's moment lands at a random time between 10 AM and 9 PM, never
    // right as the app opens.
    let plan = st.dailyPlan
    if (st.dailyMoments !== false && done.daily !== today && (!plan || plan.day !== today)) {
      const from = new Date(d).setHours(10, 0, 0, 0)
      const to = new Date(d).setHours(21, 0, 0, 0)
      plan = { day: today, at: Math.max(from + Math.random() * (to - from), Date.now() + (90 + Math.random() * 150) * 1000) }
      commitSettings({ ...settingsRef.current, dailyPlan: plan })
    }
    if (st.dailyMoments !== false && done.daily !== today && plan?.day === today && Date.now() >= plan.at && d.getHours() >= 10 && d.getHours() < 22 && oneToOne.length) {
      done.daily = today
      const pool = oneToOne.filter((c) => !c.muted && !jobs.some((j) => j[0] === c.id)).slice(0, 6)
      const conv = pool[Math.floor(Math.random() * pool.length)]
      if (conv) jobs.push([conv.id, conv.characterIds[0], DAILY_MOMENTS[Math.floor(Math.random() * DAILY_MOMENTS.length)].replaceAll('{user}', userName), 'daily'])
    }
    if (Object.keys(done).length === Object.keys(st.celebrated ?? {}).length) return
    commitSettings({ ...settingsRef.current, celebrated: done })
    for (const [convId, cid, direction, occasion] of jobs) {
      if (st.simulatedTexting && availabilityOf(cid)?.state === 'asleep') continue
      const msg = await generateFor(convId, cid, { mode: 'spontaneous', direction, keep: true, noBanter: true })
      if (!msg) continue
      await updateMessage(msg.id, (m) => ({ ...m, occasion }))
      await announce(convId, cid, msg)
    }
  }

  // Online now, or when they were last around, from their daily routine.
  const presenceCache = useRef(new Map())
  function presenceOf(characterId) {
    const c = findCharacter(characterId)
    if (!c) return null
    const minute = Math.floor(Date.now() / 60_000)
    const key = `${characterId}:${minute}:${messagesRef.current.length}:${settingsRef.current.simulatedTexting ? 1 : 0}`
    // A new routine (or any edit) replaces the character object, so it busts the cache.
    const hit = presenceCache.current.get(key)
    if (hit && hit.c === c) return hit.out
    const sched = scheduleOf(c)
    const now = Date.now()
    const lastMsg = messagesRef.current.filter((m) => m.characterId === characterId).reduce((a, m) => Math.max(a, m.createdAt), 0)
    let out
    // Without simulated texting they answer any time, so "online" means they just texted.
    if (!settingsRef.current.simulatedTexting) out = now - lastMsg < 5 * 60_000 ? { online: true } : { online: false, lastSeen: lastMsg || null }
    else if (availability(sched, new Date(now)).state === 'free') out = { online: true }
    else {
      let seen = 0
      for (let t = now - 10 * 60_000; t > now - 20 * 3600_000; t -= 10 * 60_000)
        if (availability(sched, new Date(t)).state === 'free') {
          seen = t + 10 * 60_000
          break
        }
      out = { online: false, lastSeen: Math.max(seen, lastMsg) || null }
    }
    if (presenceCache.current.size > 400) presenceCache.current.clear()
    presenceCache.current.set(key, { c, out })
    return out
  }

  // Empty send: get another message without anyone answering themselves.
  // After your own text, it is a normal reply. After a character's text, a
  // different character answers in a group, or the same one double-texts in
  // a one-to-one chat.
  async function continueChat(convId) {
    const conv = findConversation(convId)
    if (!conv) return
    interrupt()
    const token = tokenRef.current
    const active = conv.characterIds.filter((id) => !findCharacter(id)?.blocked)
    if (!active.length) return
    const last = [...recentHistory(convId)].reverse().find((m) => m.sender === 'user' || m.sender === 'character')
    if (!last || last.sender === 'user') return replyTo(convId, last ? messageText(last) : '', token)
    const others = active.filter((id) => id !== last.characterId)
    if (others.length) {
      const named = others.filter((id) => mentions(messageText(last), findCharacter(id)?.name ?? ''))
      const pool = named.length ? named : others
      const pick = pool[Math.floor(Math.random() * pool.length)]
      return generateFor(convId, pick, { mode: named.length ? 'addressed' : 'spontaneous', token })
    }
    return generateFor(convId, last.characterId, { mode: 'continue', token })
  }

  async function replyTo(convId, body, token) {
    const conv = findConversation(convId)
    if (!conv) return
    const active = conv.characterIds.filter((id) => !findCharacter(id)?.blocked)
    let speakers = active.filter((id) => mentions(body, findCharacter(id)?.name ?? '')).slice(0, 3)
    if (!speakers.length) {
      if (active.length === 1) speakers = [...active]
      else if (active.length > 1) {
        const lastChar = [...recentHistory(convId)].reverse().find((m) => m.sender === 'character')
        const pool = active.filter((id) => id !== lastChar?.characterId)
        const pick = pool[Math.floor(Math.random() * pool.length)] ?? active[0]
        if (pick) speakers = [pick]
      }
    }
    for (const id of speakers) {
      if (token !== tokenRef.current) return
      await generateFor(convId, id, { mode: 'reply', token })
    }
  }

  // ---------- swipes ----------
  // Generates the next swipe for a message in the background and keeps it
  // hidden on the message until the user swipes.
  function preloadFor(messageId) {
    if (!settingsRef.current.preloadSwipes || !hasUsableModel(settingsRef.current)) return null
    const m = findMessage(messageId)
    if (!m || m.sender !== 'character' || m.preload || preloadsRef.current.has(messageId)) return preloadsRef.current.get(messageId) ?? null
    const character = findCharacter(m.characterId)
    if (!character) return null
    const job = (async () => {
      try {
        const latest = findMessage(messageId)
        if (!latest) return
        const plan = makeRegenPlan(Math.random, latest.versions.length)
        const result = await generateReply({
          settings: settingsRef.current,
          character,
          characters: charactersRef.current,
          userName: userNameFor(m.conversationId),
          history: recentHistory(latest.conversationId, latest.createdAt),
          mode: 'regen',
          priorVersions: latest.versions.map((v) => v.text),
          regen: plan,
          ...promptContext(latest.conversationId, latest.characterId),
          onModels,
          priority: 'low',
        })
        holdPending(messageId, replyRecord(result, promptContext(latest.conversationId, latest.characterId), { mode: 'swipe' }))
        await updateMessage(messageId, (cur) => ({
          ...cur,
          preload: { text: result.text, createdAt: Date.now(), attempt: result.attempts, modelId: result.modelId },
        }))
      } catch {
        /* a failed preload just means the next swipe generates live */
      } finally {
        preloadsRef.current.delete(messageId)
      }
    })()
    preloadsRef.current.set(messageId, job)
    return job
  }

  async function revealPreload(messageId) {
    const m = findMessage(messageId)
    if (!m?.preload) return false
    const final = await finalizeReply(m.conversationId, m.preload.text)
    const { preload, ...rest } = m
    if (!final.text) {
      await putMessage(rest, false)
      return false
    }
    const next = withNewVersion(rest, {
      ...preload,
      text: final.text,
      mood: final.mood,
      events: final.events,
      ...(final.photo ? { photo: { ...final.photo, status: 'developing' } } : {}),
      ...cardsOf(final),
    })
    await putMessage(next, isLastMessage(next))
    const held = takePending(messageId)
    if (held) saveReplyInfo(next.id, next.versionIndex, held)
    if (final.photo) developPhoto(next.id, next.versionIndex)
    if (final.gif) resolveGif(next.id, next.versionIndex)
    if (final.react) reactToUser(m.conversationId, m.characterId, final.react)
    if (final.game && next.game?.status !== 'played') await offerGame(next, final.game)
    preloadFor(messageId)
    speakIfOn(m.conversationId, m.characterId, final.text)
    return true
  }
  function isLastMessage(m) {
    const last = conversationMessages(m.conversationId).filter((x) => x.sender !== 'system').at(-1)
    return last?.id === m.id
  }

  // Swipe left: newer version, preloaded swipe, or a fresh one.
  async function swipeNext(messageId) {
    const m = findMessage(messageId)
    if (!m) return
    if (m.versionIndex < m.versions.length - 1) {
      pageMessage(messageId, 1)
      return
    }
    if (m.sender !== 'character') return
    interrupt()
    if (await revealPreload(messageId)) return
    const pending = preloadsRef.current.get(messageId)
    if (pending) {
      const character = findCharacter(m.characterId)
      setTyping({ convId: m.conversationId, name: character?.name ?? '', attempt: 1, label: '' })
      await pending
      setTyping(null)
      if (await revealPreload(messageId)) return
    }
    await regenerate(messageId)
    preloadFor(messageId)
  }

  async function regenerate(messageId) {
    const m = findMessage(messageId)
    if (!m || m.sender !== 'character' || !m.characterId) return
    const character = findCharacter(m.characterId)
    if (!character) return
    interrupt()
    const token = tokenRef.current
    setTyping({ convId: m.conversationId, name: character.name, attempt: 1, label: '' })
    try {
      const priors = m.versions.map((v) => stripEmotionCues(v.voiceScript || v.text || ''))
      let plan = makeRegenPlan(Math.random, m.versions.length)
      let result
      let final
      try {
        const ask = (regen, priorVersions) =>
          generateReply({
            settings: settingsRef.current,
            character,
            characters: charactersRef.current,
            userName: userNameFor(m.conversationId),
            history: recentHistory(m.conversationId, m.createdAt),
            mode: 'regen',
            priorVersions,
            regen,
            ...promptContext(m.conversationId, m.characterId),
            onAttempt: typingFor(m.conversationId, character.name),
            onModels,
          })
        result = await ask(plan, priors)
        final = await finalizeReply(m.conversationId, result.text)
        if (final.text && tooSimilar(final.text, priors)) {
          plan = strongerRegen(plan)
          result = await ask(plan, [...priors, final.text])
          final = await finalizeReply(m.conversationId, result.text)
        }
      } catch (err) {
        if (token === tokenRef.current) fail(err)
        return
      }
      const record = replyRecord(result, promptContext(m.conversationId, m.characterId), { mode: 'swipe' })
      if (token !== tokenRef.current) return
      if (!final.text) return
      const latest = findMessage(messageId) ?? m
      const next = withNewVersion(latest, {
        text: final.text,
        ...(final.voiceScript ? { voiceScript: final.voiceScript } : {}),
        createdAt: Date.now(),
        attempt: result.attempts,
        modelId: result.modelId,
        mood: final.mood,
        events: final.events,
        ...(final.photo ? { photo: { ...final.photo, status: 'developing' } } : {}),
        ...cardsOf(final),
      })
      await putMessage(next, isLastMessage(next))
      saveReplyInfo(next.id, next.versionIndex, record)
      if (final.photo) developPhoto(next.id, next.versionIndex)
      if (final.gif) resolveGif(next.id, next.versionIndex)
      if (final.react) reactToUser(m.conversationId, m.characterId, final.react)
      if (final.game && next.game?.status !== 'played') await offerGame(next, final.game)
      if (token === tokenRef.current) {
        await speakIfOn(m.conversationId, character.id, final.voiceScript || final.text)
        scheduleBanter(m.conversationId)
      }
    } finally {
      setTyping(null)
    }
  }

  // Batch 10: the same moment answered by up to 3 models side by side.
  // Nothing is saved until you pick one; then it becomes a new version of
  // the text, like a swipe.
  function compareChoices() {
    const st = settingsRef.current
    const seen = new Set()
    const out = []
    for (const m of st.models ?? []) {
      if (!m.enabled || !st.keys?.[m.provider]?.trim()) continue
      out.push({ key: modelKey(m), id: m.id, provider: m.provider, first: !seen.has(m.provider) })
      seen.add(m.provider)
    }
    const local = localEntry(st)
    if (local) out.push({ key: modelKey(local), id: local.id, provider: 'local', first: true })
    return out
  }
  async function compareModels(messageId, keys, onOne) {
    const m = findMessage(messageId)
    const character = m?.characterId ? findCharacter(m.characterId) : null
    if (!m || !character) return []
    const ctx = promptContext(m.conversationId, m.characterId)
    const one = async (key) => {
      const st = settingsRef.current
      const isLocal = key.startsWith('local::')
      const settings = {
        ...st,
        models: (st.models ?? []).map((x) => ({ ...x, enabled: !isLocal && modelKey(x) === key })),
        localModel: isLocal ? st.localModel : '',
        localOnly: isLocal,
        backupProviders: false,
        modelPicker: 'off',
      }
      const t0 = Date.now()
      try {
        const result = await generateReply({
          settings,
          character,
          characters: charactersRef.current,
          userName: userNameFor(m.conversationId),
          history: recentHistory(m.conversationId, m.createdAt),
          mode: 'regen',
          priorVersions: m.versions.map((v) => v.text),
          regen: makeRegenPlan(Math.random, m.versions.length),
          ...ctx,
          maxAttempts: 3,
        })
        const final = await finalizeReply(m.conversationId, result.text)
        const r = { key, ok: !!final.text, text: final.text, final, result, ms: Date.now() - t0 }
        onOne?.(r)
        return r
      } catch (err) {
        const r = { key, ok: false, error: err instanceof Error ? err.message : String(err), ms: Date.now() - t0 }
        onOne?.(r)
        return r
      }
    }
    return Promise.all(keys.slice(0, 3).map(one))
  }
  async function pickCompared(messageId, r) {
    const m = findMessage(messageId)
    if (!m || !r?.ok) return
    const { final, result } = r
    const record = replyRecord(result, promptContext(m.conversationId, m.characterId), { mode: 'compare' })
    const next = withNewVersion(m, {
      text: final.text,
      createdAt: Date.now(),
      attempt: result.attempts,
      modelId: result.modelId,
      mood: final.mood,
      events: final.events,
      compared: true,
      ...(final.photo ? { photo: { ...final.photo, status: 'developing' } } : {}),
      ...cardsOf(final),
    })
    await putMessage(next, isLastMessage(next))
    saveReplyInfo(next.id, next.versionIndex, record)
    if (final.photo) developPhoto(next.id, next.versionIndex)
    if (final.gif) resolveGif(next.id, next.versionIndex)
    commitSettings({ ...settingsRef.current, comparePicks: { ...(settingsRef.current.comparePicks ?? {}), [r.key]: (settingsRef.current.comparePicks?.[r.key] ?? 0) + 1 } })
  }

  async function redirect(messageId, note) {
    const m = findMessage(messageId)
    if (!m?.characterId) return
    const character = findCharacter(m.characterId)
    if (!character) return
    interrupt()
    const token = tokenRef.current
    setTyping({ convId: m.conversationId, name: character.name, attempt: 1, label: '' })
    try {
      let result
      try {
        result = await generateReply({
          settings: settingsRef.current,
          character,
          characters: charactersRef.current,
          userName: userNameFor(m.conversationId),
          history: recentHistory(m.conversationId, m.createdAt),
          mode: 'redirect',
          redirectNote: note,
          ...promptContext(m.conversationId, m.characterId),
          onAttempt: typingFor(m.conversationId, character.name),
          onModels,
        })
      } catch (err) {
        if (token === tokenRef.current) fail(err)
        return
      }
      if (token !== tokenRef.current) return
      const final = await finalizeReply(m.conversationId, result.text)
      if (!final.text) return
      const latest = findMessage(messageId) ?? m
      const { preload, ...rest } = latest
      saveReplyInfo(latest.id, latest.versions.length, replyRecord(result, promptContext(m.conversationId, m.characterId), { mode: 'redirect', direction: note }))
      await putMessage(
        withNewVersion(rest, {
          text: final.text,
          createdAt: Date.now(),
          attempt: result.attempts,
          redirected: true,
          modelId: result.modelId,
          mood: final.mood,
          events: final.events,
          ...cardsOf(final),
        }),
      )
      preloadFor(messageId)
      await speakIfOn(m.conversationId, character.id, final.text)
    } finally {
      setTyping(null)
    }
  }

  function pageMessage(messageId, delta) {
    const m = findMessage(messageId)
    if (!m) return
    const versionIndex = Math.min(m.versions.length - 1, Math.max(0, m.versionIndex + delta))
    if (versionIndex === m.versionIndex) return
    const next = { ...m, versionIndex }
    setMessages(messagesRef.current.map((x) => (x.id === messageId ? next : x)))
    getDb().then((db) => db.put('messages', next))
    if (isLastMessage(next)) refreshPreview(next.conversationId)
  }

  // ---------- message actions ----------
  async function editMessage(messageId, text) {
    await updateMessage(
      messageId,
      (m) => {
        const { preload, ...rest } = m
        return { ...rest, versions: m.versions.map((v, i) => (i === m.versionIndex ? { ...v, text, edited: true } : v)) }
      },
      false,
    )
    const m = findMessage(messageId)
    if (m && isLastMessage(m)) refreshPreview(m.conversationId)
    if (m?.sender === 'character') preloadFor(messageId)
  }
  async function deleteMessage(messageId) {
    const m = findMessage(messageId)
    if (!m) return
    await deleteMessagesWhere((x) => x.id === messageId)
    await refreshPreview(m.conversationId)
  }
  async function setReaction(messageId, emoji) {
    const m = findMessage(messageId)
    if (m && m.reaction !== emoji) rememberEmoji(emoji)
    buzz('tap')
    await updateMessage(messageId, (m) => ({ ...m, reaction: m.reaction === emoji ? undefined : emoji }))
  }
  // Most recent first, used to fill the quick reaction bar and the picker.
  function rememberEmoji(emoji) {
    const recent = [emoji, ...(settingsRef.current.recentReactions ?? []).filter((e) => e !== emoji)].slice(0, 16)
    commitSettings({ ...settingsRef.current, recentReactions: recent })
  }
  async function togglePin(messageId) {
    const m = findMessage(messageId)
    if (!m) return
    if (!m.pinned) {
      const speaker = m.sender === 'user' ? 'user' : m.characterId
      const count = conversationMessages(m.conversationId).filter(
        (x) => x.pinned && (x.sender === 'user' ? 'user' : x.characterId) === speaker,
      ).length
      if (count >= PIN_LIMIT) {
        setNotice(`Only ${PIN_LIMIT} messages per person can be pinned. Unpin one first.`)
        return
      }
    }
    await updateMessage(messageId, (x) => ({ ...x, pinned: !x.pinned, pinnedAt: x.pinned ? undefined : Date.now() }))
    showToast(m.pinned ? 'Unpinned' : 'Pinned. They will remember this.')
  }
  async function toggleStar(messageId) {
    const m = findMessage(messageId)
    if (!m) return
    await updateMessage(messageId, (x) => ({ ...x, starred: !x.starred, starredAt: x.starred ? undefined : Date.now() }))
    showToast(m.starred ? 'Removed from starred' : 'Starred')
  }
  // ----- teach by thumbs -----
  // 👍 or 👎 on one of their texts; after a few, they're turned into style notes.
  async function rateReply(messageId, value, why = '') {
    const m = findMessage(messageId)
    if (!m || m.sender !== 'character') return
    const same = m.rating?.value === value && !why
    await updateMessage(messageId, (x) => ({ ...x, rating: same ? undefined : { value, why: clip(String(why).trim(), 120), at: Date.now(), vi: x.versionIndex } }))
    if (same) return
    buzz('tap')
    if (value === 'down') showToast(why ? `👎 Noted: ${why.toLowerCase()}` : '👎 Noted')
    else showToast('👍 Noted')
    maybeLearnStyle(m.characterId)
  }
  function ratedBy(characterId) {
    return messagesRef.current.filter((m) => m.characterId === characterId && m.rating?.value && !m.unsent)
  }
  const learning = useRef(new Set())
  async function maybeLearnStyle(characterId, { force = false } = {}) {
    const c = findCharacter(characterId)
    if (!c || learning.current.has(characterId) || settingsRef.current.learnStyle === false || !hasUsableModel(settingsRef.current)) return null
    const rated = ratedBy(characterId).sort((a, b) => a.rating.at - b.rating.at)
    const fresh = rated.filter((m) => m.rating.at > (c.styleLearnedAt ?? 0))
    if (!force && fresh.length < 4) return null
    if (!rated.length) return null
    learning.current.add(characterId)
    try {
      const examples = rated
        .slice(-16)
        .map((m) => {
          const v = m.versions[m.rating.vi ?? m.versionIndex] ?? m.versions[m.versionIndex]
          return `${m.rating.value === 'up' ? '👍 LIKED' : '👎 DISLIKED'}${m.rating.why ? ` (${m.rating.why})` : ''}: ${clip(stripHiddenTags(v?.text ?? ''), 300)}`
        })
        .join('\n')
      const user = settingsRef.current.displayName || 'the user'
      const out = await completeOnce(
        settingsRef.current,
        'You turn feedback on a character\'s texts into short style notes. Reply with JSON only.',
        `${c.name} is a character who texts ${user}. ${user} rated some of ${c.name}'s texts:\n${examples}\n\n${c.styleNotes?.length ? `Style notes so far (keep the ones that still hold):\n${c.styleNotes.map((n) => `- ${n}`).join('\n')}\n\n` : ''}Write 2 to 6 short, concrete notes on how ${c.name} should text ${user}: length, tone, what to do more of, what to avoid. About style only, never about changing who ${c.name} is.${keepsNonSexual(c) ? ' Nothing sexual.' : ''}\nReturn {"notes":["…"]}`,
        400,
        {
          temperature: 0.3,
          maxAttempts: 3,
          validate: (v) => {
            try {
              return Array.isArray(JSON.parse(v.slice(v.indexOf('{'), v.lastIndexOf('}') + 1)).notes)
            } catch {
              return false
            }
          },
        },
      )
      const notes = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
        .notes.map((n) => clip(String(n).trim(), 140))
        .filter(Boolean)
        .slice(0, 6)
      if (!notes.length) return null
      await patchCharacter(characterId, { styleNotes: notes, styleLearnedAt: Date.now() })
      showToast(`📝 ${c.name.split(' ')[0]} learned from your feedback`)
      return notes
    } catch (err) {
      if (force) fail(err)
      return null
    } finally {
      learning.current.delete(characterId)
    }
  }
  async function setStyleNotes(characterId, notes) {
    await patchCharacter(characterId, { styleNotes: notes.map((n) => n.trim()).filter(Boolean), styleLearnedAt: Date.now() })
  }

  async function rewindTo(messageId) {
    const m = findMessage(messageId)
    if (!m) return
    interrupt()
    await deleteMessagesWhere((x) => x.conversationId === m.conversationId && x.createdAt > m.createdAt)
    await refreshPreview(m.conversationId)
    showToast('Rewound')
  }


  async function reread(messageId) {
    const m = findMessage(messageId)
    if (!m || m.sender === 'system') return
    const character = m.characterId ? findCharacter(m.characterId) : null
    setBusy(`voice:${messageId}`, 'Voicing…')
    try {
      const version = m.versions?.[m.versionIndex]
      await speak(version?.voiceScript || messageText(m), character, settingsRef.current, (why) => showToast(`AI voice failed, used device voice. ${why}`, 4000), version?.mood, {
        script: version?.voiceScript || messageText(m),
        profile: await hdProfile(character),
      })
    } finally {
      setBusy(`voice:${messageId}`, null)
    }
  }

  function storyContext(convId, upTo) {
    const userName = userNameFor(convId)
    return conversationMessages(convId)
      .filter((m) => m.sender !== 'system' && (upTo == null || m.createdAt <= upTo))
      .slice(-12)
      .map((m) => {
        const who = m.sender === 'user' ? userName : findCharacter(m.characterId)?.name ?? 'Someone'
        return `${who}: ${stripHiddenTags(messageText(m))}`
      })
      .join('\n')
  }

  // ---------- Sensory Controls ----------
  // Private descriptions no character ever sees. Each note has versions you
  // can swipe through, a preloaded next variant, and open-ended Detail and
  // Intensity levels.
  const senseTimers = useRef(new Map())
  const sensePreloads = useRef(new Map())

  function senseNotes(m) {
    return (m?.sensory ?? []).map(normalizeNote)
  }
  function findNote(messageId, noteId) {
    return senseNotes(findMessage(messageId)).find((n) => n.id === noteId)
  }
  async function patchNote(messageId, noteId, fn) {
    await updateMessage(messageId, (m) => ({
      ...m,
      sensory: senseNotes(m).map((n) => (n.id === noteId ? fn(n) : n)),
    }))
  }

  async function writeSense(m, kind, detail, intensity, prior = [], onAttempt) {
    const info = SENSES[kind]
    const people = memberIds(m.conversationId)
      .map((id) => findCharacter(id))
      .filter(Boolean)
      .map((c) => `${c.name}: ${c.description}`)
      .join('\n')
    const words = detailWords(detail)
    const cast = memberIds(m.conversationId).map((id) => findCharacter(id)).filter(Boolean)
    const system = [
      'You are the sensory layer of a private interactive story app. You are not a character, nobody in the story can perceive you, and nothing you write changes the plot.',
      cast.some((c) => isMinorCharacter(c)) ? 'A minor is in this scene. Keep the note ordinary, non-sexual, and non-romantic.' : '',
      `Describe, in second-person detail, exactly what the reader would experience through ${info.guide}, if they were physically inside the selected moment.`,
      'Focus on the main subject of the selected message and its immediate surroundings. Be concrete, specific and unflinching; leave nothing to the imagination. Build it in layers, from the first impression to the smallest details, and how it changes over a few seconds.',
      detailInstruction(detail, words),
      intensityInstruction(intensity),
      'Present tense, second person ("you"). No headings, no lists, no preamble, no disclaimers, no dialogue.',
      prior.length
        ? `Earlier versions of this description exist. Write a fresh one that notices different things and uses different wording:\n${prior
            .slice(-3)
            .map((t, i) => `${i + 1}. ${clip(t, 300)}`)
            .join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n')
    const user = `People in the story:\n${people}\n\nRecent story:\n${storyContext(m.conversationId, m.createdAt)}\n\nSelected message:\n${stripHiddenTags(messageText(m))}\n\nSense: ${info.label}`
    const text = await completeOnce(settingsRef.current, system, user, Math.min(8000, Math.round(words * 1.8) + 120), {
      onAttempt,
      temperature: 0.95,
    })
    const noteText = stripHiddenTags(text)
    const blocked = sensorySafetyProblem(noteText, cast)
    if (blocked) throw new Error(`Refused: ${blocked}.`)
    return { text: noteText, detail, intensity, createdAt: Date.now() }
  }

  async function sense(messageId, kind) {
    const m = findMessage(messageId)
    const info = SENSES[kind]
    if (!m || !info) return
    const senseCast = memberIds(m.conversationId).map((id) => findCharacter(id)).filter(Boolean)
    const senseBlock = sensorySafetyProblem(stripHiddenTags(messageText(m)), senseCast)
    if (senseBlock) {
      showToast(`Can't add that: ${senseBlock}.`)
      return
    }
    const key = `sense:${messageId}`
    setBusy(key, `${info.icon} ${info.label}…`)
    try {
      const version = await writeSense(m, kind, 0, 0, [], (n) =>
        setBusy(key, `${info.icon} ${info.label}${n > 1 ? ` · ${attemptLabel(n).toLowerCase()}` : ''}…`),
      )
      const note = { id: makeId('s'), sense: kind, detail: 0, intensity: 0, versions: [version], versionIndex: 0 }
      await updateMessage(messageId, (x) => ({ ...x, sensory: [...senseNotes(x), note] }))
      preloadSense(messageId, note.id)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(key, null)
    }
  }

  function preloadSense(messageId, noteId) {
    if (!settingsRef.current.preloadSwipes || sensePreloads.current.has(noteId)) return sensePreloads.current.get(noteId) ?? null
    const note = findNote(messageId, noteId)
    const m = findMessage(messageId)
    if (!note || !m || (note.preload && note.preload.detail === note.detail && note.preload.intensity === note.intensity)) return null
    const job = (async () => {
      try {
        const v = await writeSense(m, note.sense, note.detail, note.intensity, note.versions.map((x) => x.text))
        const cur = findNote(messageId, noteId)
        if (cur && cur.detail === v.detail && cur.intensity === v.intensity) await patchNote(messageId, noteId, (n) => ({ ...n, preload: v }))
      } catch {
        /* the next swipe will generate live */
      } finally {
        sensePreloads.current.delete(noteId)
      }
    })()
    sensePreloads.current.set(noteId, job)
    return job
  }

  async function addSenseVersion(messageId, noteId) {
    const note = findNote(messageId, noteId)
    const m = findMessage(messageId)
    if (!note || !m) return
    const key = `sense:${messageId}`
    const info = SENSES[note.sense]
    setBusy(key, `${info.icon} ${info.label} · detail ${signed(note.detail)}, intensity ${signed(note.intensity)}…`)
    try {
      const v = await writeSense(m, note.sense, note.detail, note.intensity, note.versions.map((x) => x.text))
      const cur = findNote(messageId, noteId)
      if (!cur || cur.detail !== v.detail || cur.intensity !== v.intensity) return
      await patchNote(messageId, noteId, (n) => ({ ...n, versions: [...n.versions, v], versionIndex: n.versions.length, preload: undefined }))
      preloadSense(messageId, noteId)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(key, null)
    }
  }

  // Swipe a sensory note: older/newer version, the preload, or a fresh one.
  async function swipeSense(messageId, noteId, dir) {
    const note = findNote(messageId, noteId)
    if (!note) return
    if (dir < 0) {
      if (note.versionIndex > 0) await patchNote(messageId, noteId, (n) => ({ ...n, versionIndex: n.versionIndex - 1 }))
      return
    }
    if (note.versionIndex < note.versions.length - 1) {
      await patchNote(messageId, noteId, (n) => ({ ...n, versionIndex: n.versionIndex + 1 }))
      return
    }
    const ready = (n) => n?.preload && n.preload.detail === n.detail && n.preload.intensity === n.intensity
    let cur = note
    if (!ready(cur) && sensePreloads.current.has(noteId)) {
      setBusy(`sense:${messageId}`, 'Next description…')
      await sensePreloads.current.get(noteId)
      setBusy(`sense:${messageId}`, null)
      cur = findNote(messageId, noteId)
    }
    if (ready(cur)) {
      await patchNote(messageId, noteId, (n) => ({ ...n, versions: [...n.versions, n.preload], versionIndex: n.versions.length, preload: undefined }))
      preloadSense(messageId, noteId)
      return
    }
    await addSenseVersion(messageId, noteId)
  }

  // Detail / Intensity: change the level now, regenerate shortly after the
  // last tap so repeated taps become one request.
  async function adjustSense(messageId, noteId, field, delta) {
    await patchNote(messageId, noteId, (n) => ({ ...n, [field]: (n[field] ?? 0) + delta, preload: undefined }))
    window.clearTimeout(senseTimers.current.get(noteId))
    senseTimers.current.set(
      noteId,
      window.setTimeout(() => {
        senseTimers.current.delete(noteId)
        addSenseVersion(messageId, noteId)
      }, 700),
    )
  }

  function sensoryCopyText(messageId, noteId) {
    const notes = senseNotes(findMessage(messageId))
    const i = notes.findIndex((n) => n.id === noteId)
    return notes
      .slice(Math.max(0, i))
      .map((n) => `${SENSES[n.sense]?.label ?? n.sense}: ${n.versions[n.versionIndex]?.text ?? ''}`)
      .join('\n\n')
  }

  async function imagineSense(messageId, noteId) {
    const m = findMessage(messageId)
    const note = findNote(messageId, noteId)
    if (!m || !note) return
    const text = note.versions[note.versionIndex]?.text ?? ''
    const prompt = imagePrompt(`${clip(stripHiddenTags(messageText(m)), 200)}. ${clip(text, 420)}`).slice(0, 600)
    setBusy(`imagine:${messageId}`, 'Imagining…')
    showToast('Imagining… it will appear in the Storybook.')
    try {
      await addImage(m.conversationId, prompt, 0, messageId, {
        brief: `Imagine: a picture of this ${note.sense ?? 'sensory'} note.`,
        from: `Built by the app from the message and the note:\n${clip(stripHiddenTags(messageText(m)), 200)}\n${clip(text, 420)}`,
        source: { type: 'sensory', text: clip(text, 420) },
      })
      showToast('Added to the Storybook.')
    } catch (err) {
      fail(err)
    } finally {
      setBusy(`imagine:${messageId}`, null)
    }
  }

  async function removeSensory(messageId, noteId) {
    await updateMessage(messageId, (m) => ({ ...m, sensory: senseNotes(m).filter((n) => n.id !== noteId) }))
  }

  // Magic wand: writes a message from an instruction.
  async function wandWrite({ convId, messageId, speakerId, instruction, draft }) {
    const m = messageId ? findMessage(messageId) : null
    const conversationId = convId ?? m?.conversationId
    const userName = userNameFor(convId ?? findMessage(messageId)?.conversationId)
    const speakerChar = speakerId ? findCharacter(speakerId) : m?.characterId ? findCharacter(m.characterId) : null
    const speaker = speakerChar ? speakerChar.name : userName
    const system = [
      `Write one text message for a roleplay chat, sent by ${speaker}.`,
      speakerChar ? `About ${speaker}: ${speakerChar.persona || speakerChar.description}` : `${speaker} is the human player.`,
      'Match the voice and texting style of the chat. Return only the message text: no name prefix, no quotes, no explanations.',
    ].join('\n')
    const user = [
      conversationId ? `Chat so far:\n${storyContext(conversationId, m?.createdAt)}` : '',
      draft ? `Current draft:\n${draft}` : '',
      `What the message should do: ${instruction || 'Improve it and make it more vivid.'}`,
    ]
      .filter(Boolean)
      .join('\n\n')
    const text = await completeOnce(settingsRef.current, system, user, 600, { temperature: 1 })
    return stripHiddenTags(text).replace(new RegExp(`^${speaker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`, 'i'), '')
  }

  function visualLines(convId, before, count) {
    return recentHistory(convId, before)
      .slice(-count)
      .map((m) => {
        const who = m.sender === 'user' ? userNameFor(convId) : findCharacter(m.characterId)?.name ?? 'Someone'
        return `${who}: ${clip(stripEmotionCues(stripHiddenTags(messageText(m))), 280)}`
      })
      .filter((line) => line.trim().length > 2)
  }
  async function runSmart(convId, messageId, text, prior) {
    const current = String(text ?? '').trim()
    if (!current) throw new Error('There is no text to picture.')
    const membersNow = memberIds(convId).map((id) => findCharacter(id)).filter(Boolean)
    const blocked = pictureSafetyProblem(current, membersNow)
    if (blocked) throw new Error(`Refused: ${blocked}.`)
    const raw = await completeOnce(settingsRef.current, EXTRACT_SYSTEM, extractionUser(current, prior), 700, { temperature: 0.3, maxAttempts: 3 })
    const fields = parseExtraction(raw)
    const members = memberIds(convId).map((id) => findCharacter(id)).filter(Boolean)
    const named = matchCharacters(fields.subjects, members)
    const cast = named.length ? named : members
    const built = templatePrompt({
      fields,
      characters: cast,
      userName: userNameFor(convId),
      userLooks: userLooksFor(convId),
      globalStyle: settingsRef.current.imageStyle,
      sceneTrain: sceneTrainRef.current,
    })
    const problem = pictureSafetyProblem(built.prompt, cast)
    if (problem) throw new Error(`Refused: ${problem}.`)
    await addImage(convId, built.prompt, 0, messageId, {
      brief: 'Smart Imagine: a picture of the current text.',
      from: extractionUser(current, prior),
      source: { type: 'smart', text: current },
      pieces: built.pieces,
      smart: fields,
      training: built.negative ? { negative: built.negative, text: built.pieces.find((p) => p.id === 'trained')?.text || '' } : undefined,
      skipDress: true,
      skipForce: true,
      raw: true,
      extraNegative: built.negative,
      character: cast[0]
        ? { id: cast[0].id, name: cast.map((c) => c.name).join(', '), detail: cast.map((c) => c.appearance || c.description || '').filter(Boolean).join('\n') }
        : undefined,
    })
  }
  async function smartImagine(messageId) {
    const m = findMessage(messageId)
    if (!m) return
    const text = stripEmotionCues(stripHiddenTags(messageText(m)))
    const windowN = Math.max(1, Math.min(20, Number(settingsRef.current.smartImagineWindow) || 6))
    setBusy(`imagine:${messageId}`, 'Reading the scene…')
    showToast('Smart Imagine is reading the scene…')
    try {
      await runSmart(m.conversationId, messageId, text, visualLines(m.conversationId, m.createdAt, windowN))
      showToast('Added to the Storybook.')
    } catch (err) {
      fail(err)
    } finally {
      setBusy(`imagine:${messageId}`, null)
    }
  }
  async function imagine(messageId) {
    const m = findMessage(messageId)
    if (!m) return
    const names = memberIds(m.conversationId)
      .map((id) => findCharacter(id))
      .filter(Boolean)
      .map((c) => `${c.name} (${c.description})`)
      .join(', ')
    const prompt = imagePrompt(`${names}. Scene: ${clip(stripHiddenTags(messageText(m)), 400)}`).slice(0, 600)
    const imagineCast = memberIds(m.conversationId).map((id) => findCharacter(id)).filter(Boolean)
    const imagineBlock = pictureSafetyProblem(`${prompt} ${stripHiddenTags(messageText(m))}`, imagineCast)
    if (imagineBlock) {
      showToast(`Refused: ${imagineBlock}.`)
      return
    }
    setBusy(`imagine:${messageId}`, 'Imagining…')
    showToast('Imagining… it will appear in the Storybook.')
    try {
      await addImage(m.conversationId, prompt, 0, messageId, {
        brief: 'Imagine: a picture of this message.',
        from: `Built by the app from the people in the chat (${clip(names, 300)}) and the message:\n${clip(stripHiddenTags(messageText(m)), 400)}`,
        source: { type: 'message', text: clip(stripHiddenTags(messageText(m)), 400) },
      })
      showToast('Added to the Storybook.')
    } catch (err) {
      fail(err)
    } finally {
      setBusy(`imagine:${messageId}`, null)
    }
  }
  function latestPictured(convId) {
    return conversationMessages(convId).filter((m) => m.sender !== 'system' && stripEmotionCues(stripHiddenTags(messageText(m))).trim()).at(-1) ?? null
  }
  async function imagineChat(convId) {
    const m = latestPictured(convId)
    if (!m) return showToast('Nothing to picture in this chat yet.')
    await imagine(m.id)
  }
  async function smartImagineChat(convId) {
    const m = latestPictured(convId)
    if (!m) return showToast('Nothing to picture in this chat yet.')
    await smartImagine(m.id)
  }
  async function smartImagineText(text, messageId) {
    const msg = messageId ? findMessage(messageId) : null
    const convId = msg?.conversationId || currentChatId()
    if (!convId) return showToast('Open a chat first, then Imagine.')
    const windowN = Math.max(1, Math.min(20, Number(settingsRef.current.smartImagineWindow) || 6))
    showToast('Smart Imagine is reading the scene…')
    try {
      await runSmart(convId, msg?.id, stripEmotionCues(stripHiddenTags(text)), visualLines(convId, msg?.createdAt ?? Date.now(), windowN))
      showToast('Added to the Storybook.')
    } catch (err) {
      fail(err)
    }
  }

  // ---------- "Generate image" (adult-content services only) ----------
  // Builds a prompt from how the character looks plus what you ask for, checks
  // it is adults only, makes it with Venice or your own Stable Diffusion, and
  // shows it in the chat like a photo they sent. Nothing else may make it.
  async function generateCharacterImage(convId, { look = '', ask = '', shape: shapeName = 'portrait' } = {}) {
    const settings = settingsRef.current
    const c = findCharacter(memberIds(convId)[0])
    if (!c) throw new Error('No character in this chat.')
    if (!adultImagesReady(settings)) throw new Error('Adult pictures are not set up yet: Settings → Images → Adult pictures.')
    const force = await forcedBundle([c.id])
    const dressed = applyLookTraining([characterImagePrompt(look, ask), ...force.texts.map((t) => `Always include: ${t}`)].filter(Boolean).join('\n'), [c], sceneTrainRef.current, settings.imageStyle)
    const prompt = dressed.prompt
    const why = adultGenerationProblem({ prompt, character: c, look })
    if (why) throw new Error(`Refused: ${why}. Adult pictures only show clearly adult fictional characters. Say their adult age in how they look.`)
    if (look.trim() && look.trim() !== (c.appearance ?? '').trim()) await patchCharacter(c.id, { appearance: look.trim() })
    const now = Date.now()
    const messageId = makeId('m')
    await putMessage({
      id: messageId,
      conversationId: convId,
      sender: 'character',
      characterId: c.id,
      versions: [{ text: '', createdAt: now, photo: { kind: 'photo', brief: clip(ask || `A picture of ${c.name}`, 200), status: 'developing', adult: true } }],
      versionIndex: 0,
      createdAt: now,
    })
    try {
      const result = await makeImage(settings, prompt, 0, {
        raw: true,
        shape: shapeName,
        only: ['venice', 'local'],
        source: { type: 'picture', text: ask || look },
        forced: force.texts.length ? { texts: force.texts } : undefined,
        character: { id: c.id, name: c.name, detail: look || c.description },
        extraNegative: dressed.negative,
      })
      const record = await saveImage({
        id: makeId('img'),
        conversationId: convId,
        messageId,
        from: c.id,
        kind: 'photo',
        shotKind: 'photo',
        prompt,
        shape: shapeName,
        blob: result.blob,
        dataUrl: result.blob ? undefined : result.url,
        createdAt: Date.now(),
        provider: `🎨 ${c.name.split(' ')[0]} · ${result.provider}`,
        gen: genWith(result, { brief: `Generate image: ${ask}`, from: `Built from ${c.name}'s appearance and your request.` }),
      })
      await setPhoto(messageId, 0, { status: 'sent', imageId: record.id })
      return record
    } catch (err) {
      await deleteMessage(messageId)
      throw err
    }
  }

  // ---------- images (Storybook) ----------
  async function addImage(convId, prompt, index, messageId, shaped) {
    // Characters with a locked look keep their faces in Storybook pictures.
    // Forced lines and reference pictures from each character's profile go too.
    const look = mediaRef.current?.lookRefsFor(convId)
    const who = messageId ? findMessage(messageId)?.characterId : null
    const ids = who ? [who] : memberIds(convId)
    const cast = ids.map((id) => findCharacter(id)).filter(Boolean)
    const unsafe = pictureSafetyProblem(`${prompt} ${cast.map((c) => `${c.description ?? ''} ${c.appearance ?? ''}`).join(' ')}`, cast)
    if (unsafe) throw new Error(`Refused: ${unsafe}.`)
    const dressed = shaped?.skipDress
      ? { prompt, negative: shaped.extraNegative || '' }
      : applyLookTraining(prompt, cast, sceneTrainRef.current, settingsRef.current.imageStyle)
    const force = await forcedBundle(ids)
    const full = shaped?.skipForce ? dressed.prompt : [dressed.prompt, ...force.texts.map((t) => `Always include: ${t}`)].filter(Boolean).join('\n')
    const refs = [...(look?.refs ?? []), ...force.refs]
    const common = {
      source: shaped?.source,
      pieces: shaped?.pieces,
      forced: force.texts.length || force.refs.length ? { texts: force.texts, refs: force.refs, refCount: force.refs.length } : shaped?.forced,
      character: shaped?.character || force.character,
      characters: cast,
      extraNegative: dressed.negative,
      raw: !!shaped?.raw,
    }
    const result = refs.length
      ? await makePhoto(settingsRef.current, full, {
          reference: refs,
          referencePrompt: `Make a photorealistic photo of this scene, like a real camera shot. The people in the reference pictures are in it: keep their faces, hair and features exactly as in the references${look?.who ? ` (${look.who})` : ''}. ${full}`,
          shape: 'square',
          raw: !!shaped?.raw,
          ...common,
        })
      : await makeImage(settingsRef.current, full, index, common)
    if (result.demo) {
      const why = (result.errors ?? []).slice(-3).join(' · ')
      throw new Error(`Couldn't make the picture. Image services didn't answer; a Gemini or OpenAI key in Settings → Images is most reliable.${why ? ` (${why})` : ''}`)
    }
    const record = {
      id: makeId('img'),
      conversationId: convId,
      messageId,
      prompt,
      blob: result.blob,
      dataUrl: result.blob ? undefined : result.url,
      createdAt: Date.now(),
      demo: result.demo,
      provider: result.provider,
      gen: genWith(result, shaped ?? { brief: 'A Storybook picture.' }),
    }
    await (await getDb()).put('images', record)
    const withSrc = { ...record, src: imageRecordSrc(record) }
    setImages([...imagesRef.current, withSrc])
    await rememberGenerated(record).catch(() => null)
    return withSrc
  }
  async function snapPhotos(convId, prompt) {
    const count = Math.min(12, Math.max(1, settingsRef.current.imagesPerRequest || 1))
    const results = await Promise.all(Array.from({ length: count }, (_, i) => addImage(convId, prompt, i, undefined, { brief: `Asked for in the Storybook: ${clip(prompt, 300)}`, source: { type: 'storybook', text: clip(prompt, 500) } }).catch((err) => err)))
    const failed = results.filter((r) => r instanceof Error)
    if (failed.length === results.length) fail(failed[0])
    else if (failed.length) showToast(`${results.length - failed.length} of ${results.length} photos made it.`)
  }
  async function deleteImage(id) {
    const rec = imagesRef.current.find((i) => i.id === id)
    // A comic takes its panels with it.
    const ids = rec?.kind === 'comic' ? [id, ...imagesRef.current.filter((i) => i.comicId === id).map((i) => i.id)] : [id]
    const db = await getDb()
    for (const x of ids) await db.delete('images', x)
    noteDeleted('images', ids)
    for (const r of imagesRef.current.filter((i) => ids.includes(i.id))) if (r.src?.startsWith('blob:')) URL.revokeObjectURL(r.src)
    setImages(imagesRef.current.filter((i) => !ids.includes(i.id)))
  }

  // ---------- conversations ----------
  function newConversation(characterIds, title = '', extra = {}) {
    const now = Date.now()
    return { id: makeId('c'), title, characterIds, updatedAt: now, createdAt: now, unread: 0, preview: '', ...extra }
  }
  // A new one-on-one chat starts with the character's introduction: their
  // texts and yours, in order, a little apart and ending now. Returns their
  // id when it ends with your text, so they answer it.
  async function addIntro(convId, characterIds, at = Date.now()) {
    if (characterIds.length !== 1) return null
    const c = findCharacter(characterIds[0])
    const lines = introLines(c)
    if (c?.openingScene?.trim()) {
      const now = at - 1000
      await putMessage({
        id: makeId('m'),
        conversationId: convId,
        sender: 'system',
        versions: [{ text: c.openingScene.trim(), createdAt: now }],
        versionIndex: 0,
        createdAt: now,
        intro: true,
      })
    }
    if (!lines.length) return null
    const userName = personaFor(convId)?.name || settingsRef.current.displayName || 'you'
    for (let i = 0; i < lines.length; i++) {
      const t = at - (lines.length - 1 - i) * 25e3
      const text = fillNames(lines[i].text, userName, c.name)
      const base = { id: makeId('m'), conversationId: convId, versions: [{ text, createdAt: t }], versionIndex: 0, createdAt: t, intro: true }
      await putMessage(lines[i].from === 'me' ? { ...base, sender: 'user' } : { ...base, sender: 'character', characterId: c.id })
    }
    return lines.at(-1).from === 'me' ? c.id : null
  }
  function answerIntro(convId, characterId) {
    if (characterId) generateFor(convId, characterId, { mode: 'reply', token: tokenRef.current })
  }
  async function startChat(ids, title = '') {
    if (ids.length === 1) {
      const existing = conversationsRef.current.find(
        (c) => !c.archived && c.characterIds.length === 1 && c.characterIds[0] === ids[0],
      )
      if (existing) {
        go({ name: 'chat', id: existing.id, tab: 'chat' })
        return
      }
    }
    const conv = newConversation(ids, title)
    await putConversation(conv)
    const answers = await addIntro(conv.id, ids, conv.createdAt)
    go({ name: 'chat', id: conv.id, tab: 'chat' })
    answerIntro(conv.id, answers)
  }
  // Starts another saved history with the same people.
  async function newHistory(convId, title = '') {
    const src = findConversation(convId)
    if (!src) return
    const conv = newConversation([...src.characterIds], title, { theme: src.theme })
    await putConversation(conv)
    const answers = await addIntro(conv.id, conv.characterIds, conv.createdAt)
    go({ name: 'chat', id: conv.id, tab: 'chat' })
    answerIntro(conv.id, answers)
  }
  async function copyMessagesInto(srcConvId, destConvId, upTo) {
    const db = await getDb()
    const copies = conversationMessages(srcConvId)
      .filter((m) => upTo == null || m.createdAt <= upTo)
      .map((m) => {
        const { preload, ...rest } = m
        return { ...rest, id: makeId('m'), conversationId: destConvId }
      })
    for (const c of copies) await db.put('messages', c)
    setMessages([...messagesRef.current, ...copies])
    return copies
  }
  async function duplicateConversation(convId, title) {
    const src = findConversation(convId)
    if (!src) return null
    const conv = { ...src, ...newConversation([...src.characterIds], title ?? `${src.title || 'Chat'} (copy)`), theme: src.theme, archived: true, createdAt: src.createdAt ?? src.updatedAt, mood: src.mood, events: src.events }
    const copies = await copyMessagesInto(convId, conv.id)
    const last = copies.at(-1)
    await putConversation({ ...conv, preview: last ? previewOf(last) : '', updatedAt: last?.createdAt ?? Date.now() })
    showToast('Copied to Histories')
    return conv
  }
  // New chat from here: optionally keep the old chat in Histories, then
  // continue in a copy that ends at the chosen message.
  async function branchFrom(messageId, { keep, name }) {
    const m = findMessage(messageId)
    if (!m) return
    interrupt()
    const src = findConversation(m.conversationId)
    if (!src) return
    const conv = newConversation([...src.characterIds], keep ? '' : src.title, { theme: src.theme, createdAt: Date.now() })
    await putConversation(conv)
    const copies = await copyMessagesInto(src.id, conv.id, m.createdAt)
    const last = copies.at(-1)
    await putConversation({ ...conv, preview: last ? previewOf(last) : '', updatedAt: Date.now() })
    if (keep) await patchConversation(src.id, { title: name?.trim() || src.title, archived: true, unread: 0 })
    else await deleteConversationData(src.id)
    go({ name: 'chat', id: conv.id, tab: 'chat' })
    showToast(keep ? 'Saved to Histories. Carry on from here.' : 'New chat from here')
  }
  // Conversation list actions: pin, mute, read state, folders and archive with undo.
  async function togglePinConversation(convId) {
    const conv = findConversation(convId)
    if (!conv) return
    await patchConversation(convId, { pinned: !conv.pinned, pinnedAt: conv.pinned ? 0 : Date.now() })
    showToast(conv.pinned ? 'Unpinned' : 'Pinned to the top')
  }
  async function toggleMuteConversation(convId) {
    const conv = findConversation(convId)
    if (!conv) return
    await patchConversation(convId, { muted: !conv.muted })
    showToast(conv.muted ? 'Notifications on' : 'Muted. No banners, sounds or notifications from this chat.')
  }
  async function setUnread(convId, unread) {
    const conv = findConversation(convId)
    if (conv) await putConversation({ ...conv, unread: unread ? Math.max(1, conv.unread || 0) : 0 })
  }
  async function moveToFolder(convId, folder) {
    const name = folder?.trim() || ''
    const conv = findConversation(convId)
    if (!conv) return
    if (name && !(settingsRef.current.folders ?? []).includes(name)) commitSettings({ ...settingsRef.current, folders: [...(settingsRef.current.folders ?? []), name] })
    await putConversation({ ...conv, folder: name || undefined })
    showToast(name ? `Moved to ${name}` : 'Removed from folder')
  }
  function renameFolder(from, to) {
    const name = to?.trim()
    if (!name || name === from) return
    commitSettings({ ...settingsRef.current, folders: [...new Set((settingsRef.current.folders ?? []).map((f) => (f === from ? name : f)))] })
    for (const c of conversationsRef.current.filter((c) => c.folder === from)) putConversation({ ...c, folder: name })
  }
  function deleteFolder(name) {
    commitSettings({ ...settingsRef.current, folders: (settingsRef.current.folders ?? []).filter((f) => f !== name) })
    for (const c of conversationsRef.current.filter((c) => c.folder === name)) putConversation({ ...c, folder: undefined })
  }
  async function archiveWithUndo(convId) {
    const conv = findConversation(convId)
    if (!conv) return
    const was = !!conv.archived
    await patchConversation(convId, { archived: !was, unread: was ? conv.unread : 0 })
    showToast(was ? 'Moved back to chats' : 'Archived', 5000, { label: 'Undo', run: () => patchConversation(convId, { archived: was, unread: conv.unread }) })
  }

  async function archiveConversation(convId) {
    interrupt()
    await patchConversation(convId, { archived: true, unread: 0 })
    go({ name: 'list' })
    showToast('Archived to Histories')
  }
  async function openHistory(convId) {
    const conv = findConversation(convId)
    if (!conv) return
    if (conv.archived) await putConversation({ ...conv, archived: false })
    go({ name: 'chat', id: convId, tab: 'chat' })
  }
  async function deleteConversationData(convId) {
    const db = await getDb()
    await deleteMessagesWhere((m) => m.conversationId === convId)
    const pics = imagesRef.current.filter((i) => i.conversationId === convId)
    for (const img of pics) await db.delete('images', img.id)
    noteDeleted('images', pics.map((i) => i.id))
    setImages(imagesRef.current.filter((i) => i.conversationId !== convId))
    await db.delete('conversations', convId)
    noteDeleted('conversations', convId)
    setConversations(conversationsRef.current.filter((c) => c.id !== convId))
  }
  async function trashConversation(convId, { leave = true } = {}) {
    interrupt()
    if (leave && currentChatId() === convId) go({ name: 'list' })
    await deleteConversationData(convId)
    showToast('Conversation deleted')
  }
  async function renameConversation(convId, title) {
    await patchConversation(convId, { title })
  }
  async function setTheme(convId, theme) {
    await patchConversation(convId, { theme })
  }
  async function clearChat(convId) {
    interrupt()
    const conv = findConversation(convId)
    if (!conv) return
    await deleteMessagesWhere((m) => m.conversationId === convId)
    if (conv.characterIds.length === 1 && introLines(findCharacter(conv.characterIds[0])).length) answerIntro(convId, await addIntro(convId, conv.characterIds))
    else await putConversation({ ...conv, preview: '', updatedAt: Date.now() })
  }
  async function setSubscribed(convId, on) {
    const conv = findConversation(convId)
    if (!conv) return
    const names = conv.characterIds.map((id) => findCharacter(id)?.name).filter(Boolean).join(', ')
    await putConversation({ ...conv, unsubscribed: !on })
    const now = Date.now() + 1
    await putMessage({
      id: makeId('m'),
      conversationId: convId,
      sender: 'system',
      versions: [
        {
          text: on
            ? `You resubscribed. ${names} can text you first again.`
            : `You unsubscribed from ${names}. They will not text you first. Send START to resubscribe.`,
          createdAt: now,
        },
      ],
      versionIndex: 0,
      createdAt: now,
    })
  }
  async function unsubscribe(convId) {
    await send(convId, 'STOP')
  }
  async function addCharacters(convId, ids) {
    const conv = findConversation(convId)
    if (!conv) return
    const next = [...conv.characterIds]
    for (const id of ids) if (!next.includes(id)) next.push(id)
    await putConversation({ ...conv, characterIds: next })
    const added = ids.map((id) => findCharacter(id)?.name).filter(Boolean)
    if (added.length) {
      const now = Date.now()
      await putMessage({
        id: makeId('m'),
        conversationId: convId,
        sender: 'system',
        versions: [{ text: `${added.join(', ')} joined the chat`, createdAt: now }],
        versionIndex: 0,
        createdAt: now,
      })
    }
    scheduleBanter(convId)
  }
  async function removeParticipant(convId, characterId) {
    const c = findCharacter(characterId)
    if (c) await removeMember(convId, characterId, removalLine(c.name, null))
  }
  // Magic wand removal: the characters play out an event over a few messages
  // that ends with the person leaving the scene.
  async function orchestrateRemoval(convId, characterId, idea) {
    const conv = findConversation(convId)
    const target = findCharacter(characterId)
    if (!conv || !target || conv.characterIds.length < 2) return
    interrupt()
    const token = tokenRef.current
    const others = conv.characterIds.filter((id) => id !== characterId && !findCharacter(id)?.blocked)
    const turns = 2 + Math.floor(Math.random() * 3)
    const how = idea?.trim() ? ` The event: ${idea.trim()}.` : ' Invent a fitting, dramatic event that suits the story.'
    for (let turn = 1; turn <= turns; turn += 1) {
      if (token !== tokenRef.current || !memberIds(convId).includes(characterId)) break
      const finalTurn = turn === turns
      const pool = turn % 2 === 0 ? [characterId, ...others] : others.length ? others : [characterId]
      const speaker = finalTurn && others.length ? others[Math.floor(Math.random() * others.length)] : pool[Math.floor(Math.random() * pool.length)]
      const direction = finalTurn
        ? `It happens now, in this message: ${target.name} is taken out of the scene for good.${how} Show it clearly as a finished event, then end with the hidden line [[REMOVE: ${target.name} | what happened to them]].`
        : `The story is building toward an event that will take ${target.name} out of the scene.${how} This is step ${turn} of ${turns}: set it up and raise the tension, banter with the others, but it has not happened yet.`
      await generateFor(convId, speaker, { mode: turn === 1 ? 'spontaneous' : 'addressed', token, direction, forceRemove: finalTurn, noBanter: true })
    }
    if (token === tokenRef.current && memberIds(convId).includes(characterId)) {
      await removeMember(convId, characterId, removalLine(target.name, null))
    }
    if (token === tokenRef.current) scheduleBanter(convId)
  }

  async function forwardMessage(messageId, targetIds, comment) {
    const m = findMessage(messageId)
    if (!m || !targetIds.length) return
    const from = m.sender === 'user' ? settingsRef.current.displayName || 'You' : findCharacter(m.characterId)?.name ?? 'Someone'
    const quoted = stripHiddenTags(messageText(m))
    let lastConv = null
    for (const id of targetIds) {
      let conv = conversationsRef.current.find((c) => !c.archived && c.characterIds.length === 1 && c.characterIds[0] === id)
      if (!conv) {
        conv = newConversation([id])
        await putConversation(conv)
      }
      const now = Date.now()
      await putMessage({
        id: makeId('m'),
        conversationId: conv.id,
        sender: 'user',
        forward: { from, text: quoted, image: m.image },
        versions: [{ text: comment?.trim() ?? '', createdAt: now }],
        versionIndex: 0,
        createdAt: now,
      })
      lastConv = conv
    }
    if (targetIds.length === 1 && lastConv) {
      go({ name: 'chat', id: lastConv.id, tab: 'chat' })
      const token = tokenRef.current
      generateFor(lastConv.id, targetIds[0], { mode: 'reply', token })
    } else {
      showToast(`Forwarded to ${targetIds.length} people`)
      for (const id of targetIds) {
        const conv = conversationsRef.current.find((c) => !c.archived && c.characterIds.length === 1 && c.characterIds[0] === id)
        if (conv) generateFor(conv.id, id, { mode: 'reply', token: tokenRef.current, noBanter: true })
      }
    }
  }

  // ---------- characters ----------
  function uniqueCharacterId(name) {
    let id = slugify(name)
    if (charactersRef.current.some((c) => c.id === id)) id = `${id}-${makeId('x').slice(-4)}`
    return id
  }
  async function saveCharacter(character, isNew = false, { stay = false } = {}) {
    const id = isNew ? uniqueCharacterId(character.name) : character.id
    // Things that change on their own while the form is open (stories, how
    // they've grown, memories, the label from their contact card) come from
    // the latest copy, not from the form's snapshot.
    const live = !isNew ? findCharacter(id) : null
    const kept = live ? Object.fromEntries(LIVE_FIELDS.filter((k) => k in live).map((k) => [k, live[k]])) : {}
    await putCharacter({ ...character, ...kept, id, premade: !isNew && character.premade, createdAt: character.createdAt ?? Date.now() })
    if (!stay) go({ name: 'contacts' })
    return id
  }
  async function patchCharacter(id, patch) {
    const c = findCharacter(id)
    if (c) await putCharacter({ ...c, ...patch })
  }
  async function toggleFavorite(id) {
    const c = findCharacter(id)
    if (c) await putCharacter({ ...c, favorite: !c.favorite })
  }
  async function toggleBlock(id) {
    const c = findCharacter(id)
    if (!c) return
    await putCharacter({ ...c, blocked: !c.blocked, textMe: c.blocked ? c.textMe : false })
    showToast(c.blocked ? `Unblocked ${c.name}` : `Blocked ${c.name}`)
  }
  async function deleteCharacter(id) {
    await (await getDb()).delete('characters', id)
    noteDeleted('characters', id)
    setCharacters(charactersRef.current.filter((c) => c.id !== id))
  }
  async function resetCharacter(id) {
    const c = PREMADES.find((p) => p.id === id)
    if (c) await putCharacter({ ...c, favorite: findCharacter(id)?.favorite })
  }
  async function restorePremades() {
    const db = await getDb()
    for (const c of PREMADES) await db.put('characters', { ...c, favorite: findCharacter(c.id)?.favorite })
    const custom = charactersRef.current.filter((c) => !c.premade && !PREMADES.some((p) => p.id === c.id))
    setCharacters([...PREMADES.map((p) => ({ ...p, favorite: findCharacter(p.id)?.favorite })), ...custom])
  }
  async function draftFromPrompt(text) {
    const base = draftFromText(text)
    if (!hasUsableModel(settingsRef.current)) return base
    try {
      const out = await completeOnce(
        settingsRef.current,
        'Return only JSON with keys name, gender, greeting, description, persona. gender is one of female, male, nonbinary, creature, object.',
        text,
        700,
        { validate: (v) => v.includes('{') },
      )
      const json = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
      return {
        ...base,
        name: json.name || base.name,
        gender: json.gender || base.gender,
        greeting: json.greeting || base.greeting,
        description: json.description || base.description,
        persona: json.persona || base.persona,
      }
    } catch {
      return base
    }
  }

  async function bumpStoryArcs(characterId) {
    const c = findCharacter(characterId)
    if (!c?.storyArcs?.length) return
    await patchCharacter(characterId, { storyArcs: c.storyArcs.map((arc) => advanceArc(arc)) })
  }
  async function addStoryArc(characterId, goal) {
    const c = findCharacter(characterId)
    if (!c) return
    const arc = blankArc({ id: makeId('arc'), title: goal, goal })
    await patchCharacter(characterId, { storyArcs: [...(c.storyArcs ?? []), arc] })
  }
  async function editStoryBeat(characterId, arcId, beatId, text) {
    const c = findCharacter(characterId)
    if (!c) return
    await patchCharacter(characterId, { storyArcs: (c.storyArcs ?? []).map((a) => (a.id === arcId ? patchBeat(a, beatId, text) : a)) })
  }
  async function advanceStoryArc(characterId, arcId) {
    const c = findCharacter(characterId)
    if (!c) return
    await patchCharacter(characterId, { storyArcs: (c.storyArcs ?? []).map((a) => (a.id === arcId ? advanceArc(a, { force: true }) : a)) })
  }
  async function deleteStoryArc(characterId, arcId) {
    const c = findCharacter(characterId)
    if (!c) return
    await patchCharacter(characterId, { storyArcs: (c.storyArcs ?? []).filter((a) => a.id !== arcId) })
  }

  async function generateCharacterProfile(idea, existing) {
    const current = profileForRefine(existing)
    if (!hasUsableModel(settingsRef.current)) {
      const base = draftFromText(idea)
      return mergeCharacterDraft(current, { ...base, description: idea })
    }
    const out = await completeOnce(settingsRef.current, 'You write detailed fictional characters, including younger students as ordinary non-sexual characters. Reply with JSON only.', characterDraftPrompt(idea, current), 1400, {
      validate: (v) => v.includes('{'),
      maxAttempts: 3,
    })
    return parseCharacterDraft(out, mergeCharacterDraft(current, draftFromText(idea)))
  }
  async function generateOpeningScene(idea, existing) {
    if (!hasUsableModel(settingsRef.current)) return idea
    const who = existing?.name || 'the character'
    const out = await completeOnce(
      settingsRef.current,
      'Write a short opening scene for a texting story. 2 to 5 sentences. Present tense. No quotation marks around the whole thing.',
      `Character: ${who}. ${existing?.description ?? ''}\nRequest: ${idea}`,
      400,
      { maxAttempts: 2 },
    )
    return String(out || idea).trim()
  }
  async function generateProfileImages(characterId, prompt, count = 1) {
    const c = findCharacter(characterId)
    if (!c) throw new Error('That character is gone.')
    const picBlock = pictureSafetyProblem(prompt, [c])
    if (picBlock) throw new Error(`Refused: ${picBlock}.`)
    const n = Math.min(12, Math.max(1, Number(count) || 1))
    const made = []
    for (let i = 0; i < n; i += 1) {
      const line = isMinorCharacter(c) ? ` ${minorPictureLine()}` : ''
      const result = await makeImage(settingsRef.current, prepareImagePrompt(`${c.name}. ${c.appearance || c.description || ''}. ${prompt}${line}`), i, {
        raw: true,
        shape: 'square',
        character: c,
        characters: [c],
      })
      if (result.demo) throw new Error('No image service answered.')
      const dataUrl = result.blob ? await fileToDataUrl(result.blob) : result.url
      await addProfilePhoto(characterId, { dataUrl, blob: result.blob, source: 'generated', gen: result.gen, primary: i === 0 && !c.avatarOverride })
      made.push(dataUrl)
    }
    showToast(n > 1 ? `${n} profile pictures made` : 'Profile picture made')
    return made
  }

  async function duplicateCharacter(id) {
    const c = findCharacter(id)
    if (!c) throw new Error('That contact is gone.')
    const copy = {
      ...c,
      id: uniqueCharacterId(`${c.name} copy`),
      name: `${c.name} (copy)`,
      premade: false,
      favorite: false,
      createdAt: Date.now(),
      copiedFrom: c.id,
    }
    await putCharacter(copy)
    const db = await getDb()
    const pics = (await db.getAll('profilePics')).filter((p) => p.characterId === c.id)
    const photoIds = []
    for (const p of pics) {
      const nid = makeId('pic')
      await db.put('profilePics', { ...p, id: nid, characterId: copy.id, syncAt: Date.now() })
      photoIds.push(nid)
    }
    if (photoIds.length) await patchCharacter(copy.id, { photoIds, primaryPhotoId: photoIds[0] })
    showToast(`Copied ${c.name}`)
    go({ name: 'contact', id: copy.id })
    return copy.id
  }

  async function promptOnImage({ src, info, prompt }) {
    const ask = String(prompt || '').trim()
    if (!ask) throw new Error('Write what to change.')
    const rec = info?.recordId ? imagesRef.current.find((i) => i.id === info.recordId) : null
    const convId = rec?.conversationId || currentChatId()
    const from = rec?.from || rec?.characterId || info?.owner?.id
    const editCast = [from ? findCharacter(from) : null].filter(Boolean)
    const editBlock = pictureSafetyProblem(ask, editCast)
    if (editBlock) throw new Error(`Refused: ${editBlock}.`)
    showToast('Making a new picture from this one…', 180000)
    const result = await makePhoto(settingsRef.current, ask, {
      reference: src,
      referencePrompt: `Use the reference picture. ${ask}. Keep the same people and place unless the request changes them. ${editCast.some((c) => isMinorCharacter(c)) ? minorPictureLine() : 'Any person shown is an adult.'}`,
      shape: rec?.shape || 'square',
      raw: true,
      characters: editCast,
    })
    if (result.demo) throw new Error('No image service answered.')
    return saveImage({
      id: makeId('img'),
      conversationId: convId,
      characterId: from,
      from,
      kind: rec?.kind || 'story',
      prompt: ask,
      blob: result.blob,
      dataUrl: result.blob ? undefined : result.url,
      createdAt: Date.now(),
      provider: result.provider,
      gen: genWith(result, { brief: `Applied a prompt to an earlier picture: ${ask}`, from: 'The earlier picture was sent as the reference.' }),
    })
  }

  async function directLab({ providerId, prompt, image, characterId }) {
    const text = String(prompt || '').trim() || 'the same scene, refined'
    const c = characterId ? findCharacter(characterId) : null
    const labBlock = pictureSafetyProblem(text, c ? [c] : [])
    if (labBlock) throw new Error(`Refused: ${labBlock}.`)
    const conv = c ? conversationsRef.current.find((x) => x.characterIds?.includes(c.id)) : null
    showToast('Making the picture…', 180000)
    const result = image
      ? await makePhoto(settingsRef.current, text, { reference: image, shape: 'square', raw: true, providerId, characters: c ? [c] : [] })
      : await makeImage(settingsRef.current, text, 0, { raw: true, shape: 'square', providerId, characters: c ? [c] : [] })
    if (result.demo) throw new Error(`No image service answered. ${(result.errors ?? []).slice(-2).join(' · ')}`)
    return saveImage({
      id: makeId('img'),
      conversationId: conv?.id,
      characterId: c?.id,
      from: c?.id,
      kind: 'lab',
      prompt: text,
      blob: result.blob,
      dataUrl: result.blob ? undefined : result.url,
      createdAt: Date.now(),
      provider: result.provider,
      gen: genWith(result, { brief: `Direct ${providerId}: ${text}` }),
    })
  }

  async function generateAnother(convId) {
    let prompt = lastPromptRef.current
    if (!prompt) {
      const row = await (await getDb()).get('meta', 'lastImagePrompt').catch(() => null)
      prompt = row?.prompt || ''
    }
    if (!prompt) throw new Error('No successful picture prompt yet.')
    return addImage(convId, prompt, 0, undefined, { brief: 'Generate another from the last successful prompt.', source: { type: 'storybook', text: prompt }, skipDress: true, skipForce: true, raw: true })
  }

  async function grabCollection() {
    const db = await getDb()
    const imgs = await db.getAll('images')
    let n = 0
    for (const rec of imgs) {
      if (collectionRef.current.some((r) => r.id === rec.id || r.imageId === rec.id)) continue
      if (!rec.blob && !rec.dataUrl) continue
      await rememberGenerated(rec)
      n += 1
    }
    const pics = await db.getAll('profilePics')
    for (const p of pics) {
      const id = `profile-${p.id}`
      if (collectionRef.current.some((r) => r.id === id)) continue
      if (!p.blob) continue
      await rememberGenerated({ id, characterId: p.characterId, from: p.characterId, kind: 'profile', prompt: p.gen?.prompt || 'Profile picture', blob: p.blob, createdAt: p.createdAt, provider: p.gen?.provider || 'Profile', gen: p.gen })
      n += 1
    }
    showToast(n ? `Grabbed ${n} picture${n === 1 ? '' : 's'}` : collectionRef.current.length ? 'Collection is already up to date' : 'No pictures to grab yet')
    return n
  }
  async function deleteCollectionItem(id) {
    const row = collectionRef.current.find((r) => r.id === id)
    await (await getDb()).delete('collection', id)
    noteDeleted('collection', [id])
    if (row?.src?.startsWith('blob:')) URL.revokeObjectURL(row.src)
    setCollection(collectionRef.current.filter((r) => r.id !== id))
  }

  // ---------- keys, speech ----------
  async function validateKey(provider) {
    const status = await checkKey(provider, settingsRef.current.keys[provider] ?? '', settingsRef.current.proxyBase)
    commitSettings({ ...settingsRef.current, keyStatus: { ...settingsRef.current.keyStatus, [provider]: status } })
  }
  async function testConnection() {
    const r = await runConnectionTest(settingsRef.current)
    commitSettings({ ...settingsRef.current, models: r.models })
    return r.message
  }
  function stopListen() {
    stopListenRef.current?.()
    stopListenRef.current = null
    setListening(false)
  }
  function startListen(continuous) {
    stopListen()
    if (!hasSpeechRecognition()) {
      setNotice('This browser does not expose the Web Speech API.')
      return
    }
    stopListenRef.current = startListening({
      continuous,
      onStart: () => setListening(true),
      onEnd: () => setListening(false),
      onFinal: (text) => {
        interrupt()
        const id = currentChatId()
        if (id) send(id, text)
      },
    })
  }
  function toggleListen() {
    if (listening) {
      stopListen()
      commitSettings({ ...settingsRef.current, sttEnabled: false })
    } else {
      commitSettings({ ...settingsRef.current, sttEnabled: true })
      startListen(settingsRef.current.sttMode === 'always')
    }
  }
  function toggleVoiceSession() {
    if (voiceSession) {
      setVoiceSession(false)
      stopListen()
      stopVoice()
    } else {
      setVoiceSession(true)
      commitSettings({ ...settingsRef.current, sttEnabled: true, sttMode: 'always', ttsEnabled: true })
      startListen(true)
    }
  }
  function markRead(convId) {
    const conv = findConversation(convId)
    if (conv && conv.unread !== 0) putConversation({ ...conv, unread: 0 })
  }

  // ---------- achievements ----------
  function noteEvent(name) {
    const st = settingsRef.current
    if (st.achievementEvents?.[name]) return
    commitSettings({ ...st, achievementEvents: { ...(st.achievementEvents ?? {}), [name]: Date.now() } })
  }
  function achievementData() {
    return {
      messages: messagesRef.current,
      conversations: conversationsRef.current,
      characters: charactersRef.current,
      images: imagesRef.current,
      events: settingsRef.current.achievementEvents ?? {},
    }
  }
  useEffect(() => {
    if (ready) loadReplyIndex()
  }, [ready])
  useEffect(() => {
    if (!ready) return
    const t = window.setTimeout(() => {
      const st = settingsRef.current
      const fresh = newlyUnlocked(achievementData(), st.achievements ?? {})
      if (!fresh.length) {
        if (!st.achievements) commitSettings({ ...st, achievements: {} })
        return
      }
      const now = Date.now()
      const first = !st.achievements
      commitSettings({ ...st, achievements: { ...(st.achievements ?? {}), ...Object.fromEntries(fresh.map((a) => [a.id, first ? -now : now])) } })
      // What you already did before achievements existed unlocks quietly.
      if (first) return
      // Never cover a toast that has a button (like Undo); wait for it to go.
      const celebrate = (tries = 0) => {
        if (toastRef.current?.action && tries < 8) return window.setTimeout(() => celebrate(tries + 1), 1500)
        buzz('success')
        showToast(fresh.length === 1 ? `🏆 ${fresh[0].icon} ${fresh[0].title}` : `🏆 ${fresh.length} achievements unlocked`, 4000, {
          label: 'See',
          run: () => go({ name: 'achievements' }),
        })
      }
      celebrate()
    }, 1500)
    return () => window.clearTimeout(t)
  }, [ready, messages, conversations, images, settings.achievementEvents])

  // ---------- effects ----------
  useEffect(() => {
    // One spare history entry sits on top of the app. The phone's back key
    // pops it; we then close what is open or step back a screen and put the
    // spare entry back, so the browser never leaves the app by accident. On
    // the conversation list, the next press exits.
    if (!window.location.hash) history.replaceState(null, '', '#/list')
    const start = routeHash(parseRoute(window.location.hash))
    history.replaceState({ app: 'base' }, '', start)
    history.pushState({ app: 'top' }, '', start)
    let lastPop = 0
    const onPop = (e) => {
      lastPop = Date.now()
      // Not a back press: the address was changed from outside the app (a
      // link, a notification). Show that screen.
      if (e.state?.app !== 'base') {
        go(parseRoute(window.location.hash))
        return
      }
      if (closeTopmost()) {
        const hash = routeHash(routeRef.current)
        history.replaceState({ app: 'base' }, '', hash)
        history.pushState({ app: 'top' }, '', hash)
        return
      }
      if (back()) return
      // On the list with nothing open: the spare entry is gone, so the next
      // back press leaves the app like any phone app.
      showToast('Press back again to exit', 2000)
    }
    // A hash typed or set from outside the app (old links, notifications).
    const onHash = () => {
      if (Date.now() - lastPop < 400) return
      const r = parseRoute(window.location.hash)
      if (routeHash(r) !== routeHash(routeRef.current)) go(r)
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  // Reads everything from the database (at start, and after Drive sync
  // brought in changes from another device).
  async function reloadData() {
    const db = await getDb()
    const [chars, convs, msgs, imgs, cols] = await Promise.all([db.getAll('characters'), db.getAll('conversations'), db.getAll('messages'), db.getAll('images'), db.getAll('collection').catch(() => [])])
    for (const r of imagesRef.current) if (r.src?.startsWith('blob:')) URL.revokeObjectURL(r.src)
    setCharacters(chars)
    setConversations(convs.sort((a, b) => b.updatedAt - a.updatedAt))
    setMessages(msgs)
    setImages(imgs.map((r) => ({ ...r, src: imageRecordSrc(r) })))
    setCollection((cols ?? []).map((r) => ({ ...r, src: collectionSrc(r) })))
  }
  useEffect(() => {
    let cancelled = false
    getDb().then(async (db) => {
      // Opened to an empty database: put the newest backup on this phone back first.
      if (dbWasFresh()) {
        const back = await restoreIfEmpty().catch(() => null)
        if (back) {
          location.reload()
          return
        }
      }
      const [chars, convs, msgs, imgs, cols] = await Promise.all([
        db.getAll('characters'),
        db.getAll('conversations'),
        db.getAll('messages'),
        db.getAll('images'),
        db.getAll('collection').catch(() => []),
      ])
      if (cancelled) return
      setCharacters(chars)
      setConversations(convs.sort((a, b) => b.updatedAt - a.updatedAt))
      setMessages(msgs)
      setImages(imgs.map((r) => ({ ...r, src: imageRecordSrc(r) })))
      setCollection((cols ?? []).map((r) => ({ ...r, src: collectionSrc(r) })))
      const last = await db.get('meta', 'lastImagePrompt').catch(() => null)
      if (last?.prompt) lastPromptRef.current = last.prompt
      if (!settingsRef.current.firstRunAt) commitSettings({ ...settingsRef.current, firstRunAt: Date.now() })
      setReady(true)
      const note = takeRestoreNote()
      if (note) {
        const when = new Date(note.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
        window.setTimeout(() => showToast(`Your chats were gone, so they were restored from the backup ${note.from === 'folder' ? `in ${note.folder}` : 'on this phone'} (${when}).`, 7000), 600)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Make sure the newest reply in an open chat has its next swipe ready.
  useEffect(() => {
    if (!ready || route.name !== 'chat') return
    const last = conversationMessages(route.id).filter((m) => m.sender !== 'system').at(-1)
    if (last?.sender === 'character' && !last.preload) preloadFor(last.id)
  }, [ready, route])

  useEffect(() => {
    if (!ready) return
    let stopped = false
    let timer = 0
    const loop = () => {
      timer = window.setTimeout(() => {
        textMeRef.current().finally(() => {
          if (!stopped) loop()
        })
      }, 70000 + Math.random() * 50000)
    }
    loop()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [ready])

  // Simulated texting clock: every 5 s while open, right away on return.
  useEffect(() => {
    if (!ready) return
    let timer = 0
    const run = () => {
      window.clearTimeout(timer)
      lifeTick()
        .catch(() => {})
        .then(() => simTick())
        .finally(() => {
          timer = window.setTimeout(run, document.visibilityState === 'visible' ? 5000 : 30000)
        })
    }
    simTimer.current = run
    run()
    const wake = () => document.visibilityState === 'visible' && run()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
    }
  }, [ready])

  // Taps on system notifications.
  useEffect(() => {
    const onMsg = (e) => {
      const { type, convId } = e.data ?? {}
      if (type === 'open-chat' && convId) go({ name: 'chat', id: convId, tab: 'chat' })
      if (type === 'mark-read' && convId) markRead(convId)
    }
    navigator.serviceWorker?.addEventListener?.('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener?.('message', onMsg)
  }, [])

  // Light / dark / black, text size and chat font follow the settings.
  useEffect(() => {
    applyAppearance(settings)
    setHapticsLevel(settings.haptics ?? 'medium')
  }, [settings.appearance, settings.textScale, settings.chatFont, settings.haptics])
  useEffect(() => watchSystemTheme(() => settingsRef.current), [])
  useEffect(() => applyDiscreet(!!settings.discreet), [settings.discreet])

  // Unread count on the app icon.
  useEffect(() => {
    setBadge(settings.discreet ? 0 : conversations.reduce((n, c) => n + (c.archived || c.muted ? 0 : c.unread || 0), 0))
  }, [conversations, settings.discreet])

  textMeRef.current = async function textMe() {
    if (!hasUsableModel(settingsRef.current) || settingsRef.current.simulatedTexting) return
    const openId = currentChatId()
    const inOpen = new Set(findConversation(openId)?.characterIds ?? [])
    const candidates = charactersRef.current.filter((c) => {
      if (!c.textMe || c.blocked || inOpen.has(c.id)) return false
      const conv = conversationsRef.current.find((x) => !x.archived && x.characterIds.length === 1 && x.characterIds[0] === c.id)
      return !conv?.unsubscribed
    })
    if (!candidates.length) return
    const c = candidates[Math.floor(Math.random() * candidates.length)]
    let conv = conversationsRef.current.find((x) => !x.archived && x.characterIds.length === 1 && x.characterIds[0] === c.id)
    if (!conv) {
      conv = newConversation([c.id])
      await putConversation(conv)
    }
    if (currentChatId() === conv.id) return
    const msg = await generateFor(conv.id, c.id, { mode: 'spontaneous' })
    if (msg) announce(conv.id, c.id, msg)
  }

  // Batch 3: characters' lives and the story around them (life.js).
  const life = useLife({
    settingsRef,
    startChat,
    conversationsRef,
    messagesRef,
    charactersRef,
    imagesRef,
    setImages,
    rememberGenerated,
    commitSettings,
    findCharacter,
    findConversation,
    findMessage,
    conversationMessages,
    putConversation,
    patchConversation,
    putMessage,
    updateMessage,
    putCharacter,
    patchCharacter,
    generateFor,
    showToast,
    fail,
    go,
    currentChatId,
    announce,
    setSituation,
    situationOf,
    userNameFor,
    personaFor,
    noteEvent,
    availabilityOf,
    send,
    memberIds,
    profilePicture,
    interrupt,
    tokenRef,
    memoryText,
    drawDoodle: (...a) => studioRef.current?.drawDoodle(...a),
  })
  lifeRef.current = life

  // Batch 6: the real world around the story, countdowns, time skips (world.js).
  const world = useWorld({
    settingsRef,
    conversationsRef,
    findCharacter,
    findConversation,
    conversationMessages,
    patchConversation,
    putMessage,
    generateFor,
    showToast,
    userNameFor,
    interrupt,
    setSituation,
    noteEvent,
  })
  worldRef.current = world

  // Batch 7b: choice moments, story goals, shared lists (story.js).
  const story = useStory({
    settingsRef,
    findCharacter,
    findConversation,
    conversationMessages,
    patchConversation,
    putMessage,
    send,
    showToast,
    fail,
    userNameFor,
    noteEvent,
    currentChatId,
  })
  storyRef.current = story

  // Batch 7a: their diary, life events, secrets, music, notes app, outfits (lives.js).
  const lives = useLives({
    settingsRef,
    charactersRef,
    conversationsRef,
    messagesRef,
    findCharacter,
    findMessage,
    patchCharacter,
    putMessage,
    updateMessage,
    generateFor,
    send,
    showToast,
    fail,
    userNameFor,
    noteEvent,
    currentChatId,
    announce,
    memoryText,
    mainConvOf: (id) => lifeRef.current?.mainConvOf(id),
    bondOf: (convId, id) => lifeRef.current?.bondOf(convId, id),
  })
  livesRef.current = lives

  // Batch 8: the people in their lives, who knows who, cameos, polls, the world book (cast.js).
  const cast = useCast({
    settingsRef,
    charactersRef,
    findCharacter,
    findConversation,
    findMessage,
    conversationMessages,
    patchCharacter,
    patchConversation,
    putMessage,
    updateMessage,
    generateFor,
    removeMember,
    showToast,
    fail,
    userNameFor,
    noteEvent,
    memoryText,
    updateSettings: (patch) => commitSettings({ ...settingsRef.current, ...patch }),
    mainConvOf: (id) => lifeRef.current?.mainConvOf(id),
  })
  castRef.current = cast

  // Batch 9: photos together, stickers, memes, photo dumps, clips, doodles (studio.js).
  const studio = useStudio({
    settingsRef,
    findCharacter,
    findConversation,
    findMessage,
    conversationMessages,
    patchCharacter,
    patchConversation,
    putMessage,
    updateMessage,
    generateFor,
    send,
    showToast,
    fail,
    userNameFor,
    noteEvent,
    shootPhoto,
    makePicture,
    editPicture,
    imageDataUrl,
    lookOf,
    imagesRef,
  })
  studioRef.current = studio

  const media = useMedia({
    settingsRef,
    charactersRef,
    findCharacter,
    findConversation,
    findMessage,
    putMessage,
    updateMessage,
    patchConversation,
    send,
    showToast,
    noteEvent,
    announce,
    availabilityOf,
    userNameFor,
    storyContext,
    promptContext,
    recentHistory,
    profilePicture,
    patchCharacter,
    updateSettings: (patch) => commitSettings({ ...settingsRef.current, ...patch }),
    mainConvOf: (id) => lifeRef.current?.mainConvOf(id),
    afterCall: (convId, characterId) => {
      maybeRemember(convId, characterId)
      lifeRef.current?.afterReply(convId, characterId)
    },
  })
  mediaRef.current = media

  const art = useArt({
    settingsRef,
    imagesRef,
    setImages,
    findCharacter,
    findConversation,
    conversationMessages,
    patchConversation,
    userNameFor,
    noteEvent,
    lookRefsFor: (convId) => mediaRef.current?.lookRefsFor(convId),
  })

  // Drive sync: a new token whenever saved data changes.
  const dataVersion = useMemo(() => ({}), [characters, conversations, messages, images, collection, settings.hdVoicesAt, settings.storyAlbumsAt, settings.sceneTrainAt])
  // Generated profile pictures and blink frames can be held for their prompt too.
  useEffect(() => {
    for (const c of characters) {
      if (c.avatarGen && c.avatarOverride && c.avatarSource === 'generated') noteGen(c.avatarOverride, { gen: c.avatarGen, owner: { kind: 'avatar', id: c.id } })
      if (c.blink?.gen && c.blink.src) noteGen(c.blink.src, { gen: c.blink.gen, owner: { kind: 'blink', id: c.id } })
    }
  }, [characters])
  const sync = useSync({
    settingsRef,
    updateSettings: (patch) => commitSettings({ ...settingsRef.current, ...patch }),
    ready,
    reloadData,
    showToast,
    dataVersion,
  })

  const autoBackup = useAutoBackup({
    settingsRef,
    updateSettings: (patch) => commitSettings({ ...settingsRef.current, ...patch }),
    ready,
    dataVersion,
    hasData: () => messagesRef.current.some(isOwnMessage) || charactersRef.current.some((c) => !isPremadeId(c.id)),
  })
  // Backups to a folder in your Google Drive, through a script you set up once.
  const driveBackup = useDriveBackup({
    ready,
    dataVersion,
    hasData: () => messagesRef.current.some(isOwnMessage) || charactersRef.current.some((c) => !isPremadeId(c.id)),
  })

  const appLock = useAppLock()

  async function dataUrlToBlob(dataUrl) {
    const res = await fetch(dataUrl)
    return res.blob()
  }
  async function loadProfilePhotos(characterId) {
    const c = findCharacter(characterId)
    if (!c) return []
    const db = await getDb()
    if (!c.photoIds?.length && c.avatarOverride?.startsWith('data:')) {
      const blob = await dataUrlToBlob(c.avatarOverride).catch(() => null)
      if (blob?.size) {
        const id = makeId('pic')
        await db.put('profilePics', { id, characterId, blob, createdAt: Date.now(), source: c.avatarSource || 'legacy', gen: c.avatarGen || null, order: 0, syncAt: Date.now() })
        await patchCharacter(characterId, { photoIds: [id], primaryPhotoId: id })
      }
    }
    const fresh = findCharacter(characterId)
    const all = (await db.getAll('profilePics')).filter((p) => p.characterId === characterId && p.blob)
    const order = fresh?.photoIds ?? []
    all.sort((a, b) => {
      const ia = order.indexOf(a.id)
      const ib = order.indexOf(b.id)
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
    })
    return all.map((p) => {
      const src = URL.createObjectURL(p.blob)
      const gen = p.gen || (p.source === 'upload' ? { provider: 'Uploaded', via: 'upload', source: { type: 'upload', text: 'Added from this phone' }, brief: 'A picture you added.', at: p.createdAt } : null)
      if (gen) noteGen(src, { gen, owner: { kind: 'profile', id: characterId, photoId: p.id } })
      return { id: p.id, src, primary: fresh?.primaryPhotoId === p.id, forced: (fresh?.forcedPhotoIds ?? []).includes(p.id), gen }
    })
  }
  async function addProfilePhoto(characterId, { dataUrl, blob, source = 'upload', gen, primary = false } = {}) {
    const c = findCharacter(characterId)
    if (!c) return null
    const file = blob || (dataUrl ? await dataUrlToBlob(dataUrl) : null)
    if (!file?.size) return null
    const id = makeId('pic')
    const db = await getDb()
    await db.put('profilePics', { id, characterId, blob: file, createdAt: Date.now(), source, gen: gen || null, order: (c.photoIds ?? []).length, syncAt: Date.now() })
    const photoIds = [...(c.photoIds ?? []), id]
    const makePrimary = primary || !c.primaryPhotoId
    const patch = { photoIds, ...(makePrimary ? { primaryPhotoId: id } : {}) }
    if (makePrimary) {
      const src = dataUrl || (await fileToDataUrl(file))
      const small = await shrinkImage(src, 384).catch(() => src)
      patch.avatarOverride = small
      patch.avatarSource = source === 'generated' ? 'generated' : source
      if (gen) patch.avatarGen = gen
    }
    await patchCharacter(characterId, patch)
    if (source === 'generated' || gen) {
      const conv = conversationsRef.current.find((x) => x.characterIds?.includes(characterId))
      await saveImage({
        id: makeId('img'),
        conversationId: conv?.id,
        characterId,
        from: characterId,
        kind: 'profile',
        prompt: gen?.prompt || `${c.name} profile picture`,
        blob: file,
        createdAt: Date.now(),
        provider: gen?.provider || 'Profile picture',
        gen: gen || undefined,
      }).catch(() => null)
    }
    return { id }
  }
  async function deleteProfilePhoto(characterId, photoId) {
    const c = findCharacter(characterId)
    if (!c) return
    const db = await getDb()
    await db.delete('profilePics', photoId)
    noteDeleted('profilePics', [photoId])
    const photoIds = (c.photoIds ?? []).filter((id) => id !== photoId)
    const forcedPhotoIds = (c.forcedPhotoIds ?? []).filter((id) => id !== photoId)
    const patch = { photoIds, forcedPhotoIds }
    if (c.primaryPhotoId === photoId) {
      patch.primaryPhotoId = photoIds[0] || ''
      if (!photoIds[0]) patch.avatarOverride = ''
    }
    await patchCharacter(characterId, patch)
    if (patch.primaryPhotoId) await setPrimaryPhoto(characterId, patch.primaryPhotoId)
  }
  async function setPrimaryPhoto(characterId, photoId) {
    const db = await getDb()
    const rec = await db.get('profilePics', photoId)
    const c = findCharacter(characterId)
    if (!rec?.blob || !c) return
    const src = await fileToDataUrl(rec.blob)
    const small = await shrinkImage(src, 384).catch(() => src)
    await patchCharacter(characterId, { primaryPhotoId: photoId, avatarOverride: small, avatarSource: rec.source === 'generated' ? 'generated' : rec.source || 'upload', ...(rec.gen ? { avatarGen: rec.gen } : {}) })
    if (rec.gen) noteGen(small, { gen: rec.gen, owner: { kind: 'avatar', id: characterId } })
  }
  async function reorderProfilePhotos(characterId, photoIds) {
    await patchCharacter(characterId, { photoIds })
  }
  async function toggleForcedPhoto(characterId, photoId, on) {
    const c = findCharacter(characterId)
    if (!c) return
    const cur = new Set(c.forcedPhotoIds ?? [])
    if (on) cur.add(photoId)
    else cur.delete(photoId)
    await patchCharacter(characterId, { forcedPhotoIds: [...cur] })
  }
  async function setForcedTexts(characterId, texts) {
    await patchCharacter(characterId, { forcedTexts: (texts ?? []).map((t) => String(t).trim()).filter(Boolean).slice(0, 12) })
  }
  async function forcedBundle(characterIds) {
    const texts = []
    const refs = []
    const names = []
    let detail = ''
    for (const id of characterIds) {
      const c = findCharacter(id)
      if (!c) continue
      names.push(c.name)
      if (!detail && c.description) detail = `${c.name}: ${c.description}`
      for (const t of c.forcedTexts ?? []) if (String(t).trim()) texts.push(String(t).trim())
      for (const pid of c.forcedPhotoIds ?? []) {
        const rec = await (await getDb()).get('profilePics', pid).catch(() => null)
        if (rec?.blob) refs.push(await fileToDataUrl(rec.blob))
      }
    }
    return { texts: texts.slice(0, 8), refs: refs.slice(0, 4), character: names.length ? { id: characterIds[0], name: names.join(', '), detail } : null }
  }

  async function listHdVoices() {
    try {
      return (await (await getDb()).getAll('voices')).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    } catch {
      return []
    }
  }
  async function saveHdVoice(profile) {
    const db = await getDb()
    const row = blankVoice({ ...profile, id: profile.id || makeId('voice'), updatedAt: Date.now() })
    row.id = profile.id || makeId('voice')
    if (!profile.id) row.createdAt = Date.now()
    row.syncAt = Date.now()
    await db.put('voices', row)
    commitSettings({ ...settingsRef.current, hdVoicesAt: Date.now() })
    return row
  }
  async function deleteHdVoice(id) {
    await (await getDb()).delete('voices', id)
    noteDeleted('voices', [id])
    commitSettings({ ...settingsRef.current, hdVoicesAt: Date.now() })
  }
  async function importHdVoice(file) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const { profile, samples } = parseVoiceBundle(bytes, file.name || '')
    return saveHdVoice({
      ...profile,
      id: makeId('voice'),
      name: profile.name || 'Imported voice',
      samples: samples.map((s) => ({ name: s.name, type: s.type, bytes: s.bytes })),
    })
  }
  async function assignHdVoice(characterId, voiceId) {
    await patchCharacter(characterId, { hdVoiceId: voiceId || '' })
  }

  const [storyAlbums, setStoryAlbums] = useState([])
  const storyAlbumsRef = useRef(storyAlbums)
  useEffect(() => {
    getDb()
      .then(async (db) => {
        const rec = await db.get('meta', 'storybook')
        const albums = rec?.albums ?? []
        storyAlbumsRef.current = albums
        setStoryAlbums(albums)
        const scene = await db.get('meta', 'scene-train')
        if (scene?.scene) {
          sceneTrainRef.current = scene
          setSceneTrain(scene)
        }
      })
      .catch(() => null)
  }, [ready])
  async function writeStoryAlbums(next) {
    storyAlbumsRef.current = next
    setStoryAlbums(next)
    const row = { id: 'storybook', albums: next, updatedAt: Date.now(), syncAt: Date.now() }
    await (await getDb()).put('meta', row)
    commitSettings({ ...settingsRef.current, storyAlbumsAt: Date.now() })
  }
  async function createStoryAlbum(name) {
    const album = { id: makeId('alb'), name: String(name || '').trim().slice(0, 40) || 'Album', ids: [], at: Date.now() }
    await writeStoryAlbums(addAlbum(storyAlbumsRef.current, album))
    return album
  }
  const renameStoryAlbum = (id, name) => writeStoryAlbums(renameAlbumList(storyAlbumsRef.current, id, name))
  const deleteStoryAlbum = (id) => writeStoryAlbums(deleteAlbumList(storyAlbumsRef.current, id))
  const copyStoryPhotos = (ids, toId) => writeStoryAlbums(copyPhotos(storyAlbumsRef.current, ids, toId))
  const moveStoryPhotos = (ids, toId) => writeStoryAlbums(movePhotos(storyAlbumsRef.current, ids, toId))
  async function setImageStyle(id, text) {
    await patchCharacter(id, { imageStyle: String(text ?? '').slice(0, 100) })
  }
  async function saveLookTraining({ likenessById = {}, sceneVotes = {} } = {}) {
    for (const [id, votes] of Object.entries(likenessById)) {
      const c = findCharacter(id)
      if (!c) continue
      await patchCharacter(id, { trainedLook: mergeLook(c.trainedLook, votes) })
    }
    const next = mergeScene(sceneTrainRef.current, sceneVotes)
    sceneTrainRef.current = next
    setSceneTrain(next)
    await (await getDb()).put('meta', { id: 'scene-train', ...next, syncAt: Date.now() })
    commitSettings({ ...settingsRef.current, sceneTrainAt: Date.now() })
  }
  async function resetTrainedLook(id) {
    await patchCharacter(id, { trainedLook: blankLook() })
  }
  async function resetSceneTraining() {
    const next = blankScene()
    sceneTrainRef.current = next
    setSceneTrain(next)
    await (await getDb()).put('meta', { id: 'scene-train', ...next, syncAt: Date.now() })
  }

  function quoteText(text) {
    const convId = currentChatId()
    if (!convId) {
      showToast('Open a chat, then send it there.')
      return false
    }
    setReplyDraft({ convId, id: 'quote', from: 'Quoted', text: String(text ?? '').slice(0, 240) })
    showToast('Quoted in the chat')
    return true
  }
  async function imagineText(text, messageId) {
    const msg = messageId ? findMessage(messageId) : null
    const convId = msg?.conversationId || currentChatId()
    if (!convId) {
      showToast('Open a chat first, then Imagine.')
      return
    }
    const kind = msg?.narration ? 'narration' : msg?.sensory ? 'sensory' : 'text'
    const clean = stripEmotionCues(stripHiddenTags(text)).slice(0, 600)
    const names = memberIds(convId)
      .map((id) => findCharacter(id))
      .filter(Boolean)
      .map((c) => `${c.name} (${c.description})`)
      .join(', ')
    const prompt = imagePrompt(`${names}. Scene: ${clean}`).slice(0, 600)
    showToast('Imagining… it will appear in the Storybook.')
    try {
      await addImage(convId, prompt, 0, msg?.id, {
        brief: kind === 'narration' ? 'Imagine: a picture of this narration.' : 'Imagine: a picture of this text.',
        from: `Built by the app from the text:\n${clean}`,
        source: { type: kind === 'text' ? 'message' : kind, text: clean },
      })
      showToast('Added to the Storybook.')
    } catch (err) {
      fail(err)
    }
  }

  const value = {
    appLock,
    remakePicture,
    describePicture,
    pictureCan,
    picturePrompt,
    morning,
    dismissMorning,
    ...autoBackup,
    ...driveBackup,
    ...life,
    ...world,
    ...story,
    ...lives,
    ...cast,
    ...studio,
    openedViewOnce,
    ...media,
    ...art,
    ...sync,
    compareChoices,
    compareModels,
    pickCompared,
    reloadData,
    noteEvent,
    lastRecall,
    searchMemory,
    memoryPoolSize,
    patchConversation,
    userNameFor,
    personaFor,
    ready,
    route,
    characters,
    conversations,
    messages,
    images,
    collection,
    settings,
    banner,
    typing,
    listening,
    voiceSession,
    notice,
    toast,
    busy,
    focus,
    activeGame,
    replyDraft,
    developPhoto,
    situationOf,
    setSituation,
    simulating,
    availabilityOf,
    regenerateSchedule,
    ensureSchedule,
    setSimulatedTexting: async (on) => {
      commitSettings({ ...settingsRef.current, simulatedTexting: on })
      if (on) {
        const perm = await askPermission()
        for (const c of charactersRef.current) if (c.textMe) ensureSchedule(c.id)
        const id = currentChatId()
        for (const cid of findConversation(id)?.characterIds ?? []) ensureSchedule(cid)
        showToast(perm === 'granted' ? 'Simulated texting on' : 'Simulated texting on. Allow notifications to get texts while the app is in the background.', 4000)
      } else showToast('Simulated texting off')
    },
    memoryOf,
    addNote,
    editNote,
    deleteNote,
    rememberNow,
    fillLooks,
    startReply,
    cancelReply,
    startGame,
    closeGame,
    finishGame,
    go,
    back,
    dismissBanner: () => setBanner(null),
    dismissNotice: () => setNotice(null),
    dismissToast: () => setToastState(null),
    rememberEmoji,
    suggestions,
    suggestReplies,
    clearSuggestions,
    writeMyReply,
    scheduleText,
    editScheduled,
    cancelScheduled,
    sendScheduledNow,
    presenceOf,
    resolveGif,
    togglePinConversation,
    toggleMuteConversation,
    setUnread,
    moveToFolder,
    renameFolder,
    deleteFolder,
    archiveWithUndo,
    showToast,
    setNotice,
    setFocus,
    updateSettings: (patch) => commitSettings({ ...settingsRef.current, ...patch }),
    dryRunReply,
    send,
    continueChat,
    regenerate,
    swipeNext,
    promptBudget,
    editMessage,
    redirect,
    deleteMessage,
    clearChat,
    reread,
    pageMessage,
    setReaction,
    togglePin,
    toggleStar,
    rateReply,
    maybeLearnStyle,
    setStyleNotes,
    rewindTo,
    sense,
    swipeSense,
    adjustSense,
    sensoryCopyText,
    imagineSense,
    removeSensory,
    wandWrite,
    imagine,
    smartImagine,
    imagineChat,
    smartImagineChat,
    smartImagineText,
    sceneTrain,
    saveLookTraining,
    resetTrainedLook,
    resetSceneTraining,
    setImageStyle,
    imagineText,
    quoteText,
    loadProfilePhotos,
    addProfilePhoto,
    deleteProfilePhoto,
    setPrimaryPhoto,
    reorderProfilePhotos,
    toggleForcedPhoto,
    setForcedTexts,
    listHdVoices,
    saveHdVoice,
    deleteHdVoice,
    importHdVoice,
    assignHdVoice,
    storyAlbums,
    createStoryAlbum,
    renameStoryAlbum,
    deleteStoryAlbum,
    copyStoryPhotos,
    moveStoryPhotos,
    generateCharacterImage,
    forwardMessage,
    branchFrom,
    renameConversation,
    setTheme,
    archiveConversation,
    openHistory,
    openChatWindow,
    takePendingOpen,
    newHistory,
    duplicateConversation,
    trashConversation,
    unsubscribe,
    setSubscribed,
    addCharacters,
    removeParticipant,
    orchestrateRemoval,
    startChat,
    saveCharacter,
    patchCharacter,
    toggleFavorite,
    toggleBlock,
    deleteCharacter,
    resetCharacter,
    restorePremades,
    draftFromPrompt,
    snapPhotos,
    deleteImage,
    generateAnother,
    promptOnImage,
    directLab,
    grabCollection,
    deleteCollectionItem,
    duplicateCharacter,
    generateCharacterProfile,
    generateOpeningScene,
    generateProfileImages,
    addStoryArc,
    editStoryBeat,
    advanceStoryArc,
    deleteStoryArc,
    unlockSpeech: () => {
      unlockSpeech()
      unlockAudio()
    },
    validateKey,
    testConnection,
    toggleVoiceSession,
    toggleListen,
    noteTyping: () => {
      banterTimer.current.cancel()
      window.clearTimeout(typingTimerRef.current)
      typingTimerRef.current = window.setTimeout(() => {
        const id = currentChatId()
        if (id) scheduleBanter(id)
      }, 8000)
    },
    markRead,
    attachImage: fileToDataUrl,
  }
  return jsx(AppContext.Provider, { value, children })
}

export { ProviderError }
