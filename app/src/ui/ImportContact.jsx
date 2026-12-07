// Import a contact: study everything about a person (or an existing
// character) and build a contact that talks like them.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { IconBack, completeOnce, draftFromText, hasUsableModel, attemptLabel, Avatar, fileToDataUrl, getDb, makeId, isSexualNote } from '../main.js'
import { NoteList } from './Memory.jsx'
import { readSources, PLATFORMS, CHAT_GUIDES, linkDetails, autoRoles, threadsWith, buildCorpus, readScreenshots } from '../importers.js'
import { lorebookEntries } from '../cards.js'
import { takeIncomingCard, readCardLink } from '../sharelink.js'
import { transcribeLink, transcribeFile, canTranscribe, isYouTube } from '../transcribe.js'
import { autoResearch, photoToDataUrl } from '../research.js'
import { Floating } from './Floating.jsx'
import { ConsentChoice } from './ConsentChoice.jsx'
import { PhotoPicker } from './PhotoPicker.jsx'
import { IntroEditor } from './ProfileFields.jsx'
import { readIntro, introDraft, introPatch } from '../intro.js'

const SYSTEM = `You study material about one person (or an existing fictional character) and write a contact for a private roleplay texting app that talks exactly like them.
Ground everything in the material. Capture their real voice: vocabulary, slang, spelling, punctuation, emoji habits, message length, humour, wit, how they banter, tease and react, and how they talk to the user. Fill gaps plausibly but never contradict the material.
Return only valid JSON, no markdown fences.`

const STEPS = [
  ['who', 'Who'],
  ['chats', 'Chats'],
  ['videos', 'Videos'],
  ['review', 'Review'],
]

function instructions(name, appearance) {
  return `Build a contact for: ${name || 'the main person in this material'}.
${appearance ? `Their appearance, from a photo: ${appearance}\n` : ''}
Return JSON with these keys:
- name: their name as the user would save it
- kind: one of real_person, fictional_character, original
- gender: one of female, male, nonbinary, creature, object
- description: one or two vivid sentences about who they are
- intro: how a new chat with the user opens, as an array of 1 to 4 texts in order, each {"from": "them" or "me", "text": "..."}. Usually just them texting first; when the material shows how the two of them usually start talking, follow that back and forth. Each text in its sender's exact voice
- persona: a detailed second-person brief that starts "You are <name>." Cover who they are and their life, personality, values, how they feel about the user and their shared history, inside jokes, and how they handle conflict, flirting, boredom and excitement.
- speaking_style: precise rules for how they write and talk (capitalisation, punctuation, spelling quirks, slang, emoji, typical length, how they open and close conversations, catchphrases, verbal tics)
- humor: their sense of humour and wit, with concrete examples of the kind of jokes and comebacks they make
- banter: how they banter, tease, roast, flirt and play off other people
- likes: array of short strings
- dislikes: array of short strings
- quirks: array of short strings (habits, tendencies, pet peeves)
- about_them: array of up to 15 short facts they remember about themselves: their life, people in it, places, work, history, routines, things that happened. Plain statements without their name, e.g. "Has a cat called Biscuit"
- about_user: array of up to 15 short facts they know about the user (the person marked Me): the user's life, work, people, likes, plans and important moments, plus shared history, nicknames and inside jokes between them. Plain statements without a name, e.g. "Works night shifts at the hospital". Only what the material shows; an empty array if the user isn't in it
- looks: array of up to 12 lasting features a photo would show: height, build and body size, eye colour, hair colour and texture, skin, face, tattoos, scars, piercings, glasses, usual style. Plain statements without their name, e.g. "Hazel eyes". For a real person, only what the material or photo shows; for a fictional or original character, fill gaps with details that fit
- body: array of up to 12 lasting facts about their body and how they look after it: skincare, shaving and grooming, hair care, nails, scent, hygiene, fitness, diet and sleep habits, health facts they mention, and their sexual orientation if the material shows it. For a fictional or original character, also sexual tendencies and preferences the material shows; never for a real person. e.g. "Never skips sunscreen"
- appearance: one sentence about how they look
- texting_habit: how long their texts usually are, one of brief, chatty, varies. Their length still follows the moment; this is only their habit`
}

// Facts from the build, as memory notes (marked as coming from the import).
function importNotes(list) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  return list
    .map((t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 200))
    .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    .slice(0, 20)
    .map((text, i) => ({ id: makeId('n'), text, at: Date.now() + i, imported: true }))
}

function cardToDraft(card) {
  const base = draftFromText(card.name)
  // A card made in this app brings the whole character back.
  const x = card.extra
  const lore = card.book ? lorebookEntries(card.book, card.name) : []
  if (x)
    return {
      ...base,
      ...Object.fromEntries(Object.entries(x).filter(([k]) => !['v', 'realPerson'].includes(k))),
      name: card.name,
      persona: x.persona || base.persona,
      ...(lore.length ? { _lore: lore } : {}),
      ...(x.realPerson ? { _real: true } : {}),
    }
  return {
    ...(lore.length ? { _lore: lore } : {}),
    ...base,
    name: card.name,
    description: (card.description || card.personality || '').slice(0, 300),
    greeting: card.greeting || base.greeting,
    persona: [
      `You are ${card.name}.`,
      card.description,
      card.personality && `Personality: ${card.personality}`,
      card.scenario && `Scenario: ${card.scenario}`,
      card.examples && `Example dialogue (copy this voice):\n${card.examples}`,
      `Never mention being an AI. Stay in character as ${card.name}.`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
}

const REAL_PLATFORMS = new Set(['sms', 'facebook', 'instagram', 'whatsapp', 'imessage', 'snapchat', 'tiktok', 'telegram', 'discord', 'x', 'reddit', 'googlechat', 'line', 'screenshots'])

// The Import screen saves itself as you go, so switching apps to look up
// links (which can make the phone unload the page) loses nothing. Text goes
// to localStorage instantly; files, chats and the built contact go to
// IndexedDB a moment later.
const TEXT_KEY = 'import-draft-text'
const DB_KEY = 'import-draft'
function savedText() {
  try {
    return JSON.parse(localStorage.getItem(TEXT_KEY) ?? 'null') ?? {}
  } catch {
    return {}
  }
}
export async function clearImportDraft() {
  try {
    localStorage.removeItem(TEXT_KEY)
  } catch {
    /* ignore */
  }
  try {
    await (await getDb()).delete('meta', DB_KEY)
  } catch {
    /* ignore */
  }
}

export function ImportContact() {
  const app = useApp()
  const initial = useMemo(savedText, [])
  const [name, setName] = useState(initial.name ?? '')
  const [links, setLinks] = useState(() => PLATFORMS.map((p) => ({ ...p, value: initial.links?.[p.id] ?? '', details: '' })))
  const [pasted, setPasted] = useState(initial.pasted ?? '')
  const [sources, setSources] = useState([])
  const [roles, setRoles] = useState({})
  const [rolesTouched, setRolesTouched] = useState(false)
  const [aliases, setAliases] = useState(app.settings.myAliases ?? '')
  const [videoLinks, setVideoLinks] = useState(initial.videoLinks ?? '')
  const [status, setStatus] = useState('')
  const [running, setRunning] = useState('')
  const [reading, setReading] = useState('')
  const [draft, setDraft] = useState(null)
  const [research, setResearch] = useState(null)
  const [photoChoices, setPhotoChoices] = useState([])
  const [guide, setGuide] = useState(null)
  const [threadQuery, setThreadQuery] = useState('')
  const [picker, setPicker] = useState(false)
  const fileRef = useRef(null)
  const [restored, setRestored] = useState(false)
  // The wizard: who → chats → videos → review. The step survives a reload.
  const [step, setStep] = useState(() => {
    try {
      return Math.min(3, Number(sessionStorage.getItem('import-step')) || 0)
    } catch {
      return 0
    }
  })
  function goStep(i) {
    setStep(i)
    try {
      sessionStorage.setItem('import-step', String(i))
    } catch {
      /* ignore */
    }
    window.scrollTo?.(0, 0)
    document.querySelector('.import-screen .settings-body')?.scrollTo?.(0, 0)
  }
  // A finished draft (from Auto or Build) is shown on the review step.
  const hadDraft = useRef(false)
  useEffect(() => {
    if (draft && !hadDraft.current) goStep(3)
    hadDraft.current = !!draft
  }, [draft])

  // Typed text: saved instantly on every change.
  useEffect(() => {
    try {
      localStorage.setItem(TEXT_KEY, JSON.stringify({ name, pasted, videoLinks, links: Object.fromEntries(links.filter((l) => l.value).map((l) => [l.id, l.value])) }))
    } catch {
      /* storage full or blocked */
    }
  }, [name, pasted, videoLinks, links])

  // Everything else: restored once, then saved shortly after each change and
  // right away when you leave the app.
  useEffect(() => {
    let live = true
    getDb()
      .then((db) => db.get('meta', DB_KEY))
      .then((rec) => {
        if (!live || !rec?.value) return
        const v = rec.value
        if (v.sources?.length) setSources((cur) => [...v.sources, ...cur.filter((c) => !v.sources.some((x) => x.id === c.id))])
        if (v.roles) setRoles(v.roles)
        if (v.rolesTouched) setRolesTouched(true)
        if (v.draft) setDraft(v.draft)
        if (v.research) setResearch(v.research)
        if (v.photoChoices?.length) setPhotoChoices(v.photoChoices)
      })
      .catch(() => {})
      .finally(() => live && setRestored(true))
    return () => {
      live = false
    }
  }, [])
  // A character shared as a link or QR code: straight to the review step.
  useEffect(() => {
    if (!restored) return
    const packed = takeIncomingCard()
    if (!packed) return
    try {
      const card = readCardLink(packed)
      const d = cardToDraft(card)
      setName(card.name)
      finish(d, { real: !!d._real, reason: 'card' })
      app.showToast(`🎴 ${card.name} was shared with you. Check them over, then save.`, 4000)
    } catch {
      app.setNotice("That character link couldn't be read. Ask for the card file instead.")
    }
  }, [restored])
  const heavy = { sources, roles, rolesTouched, draft, research, photoChoices }
  const heavyRef = useRef(heavy)
  heavyRef.current = heavy
  useEffect(() => {
    if (!restored) return
    const save = () =>
      getDb()
        .then((db) => db.put('meta', { id: DB_KEY, value: heavyRef.current }))
        .catch(() => {})
    const t = window.setTimeout(save, 400)
    const leave = () => document.visibilityState === 'hidden' && save()
    document.addEventListener('visibilitychange', leave)
    window.addEventListener('pagehide', save)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('visibilitychange', leave)
      window.removeEventListener('pagehide', save)
    }
  }, [restored, sources, roles, rolesTouched, draft, research, photoChoices])

  function startOver() {
    clearImportDraft()
    goStep(0)
    setName('')
    setPasted('')
    setVideoLinks('')
    setLinks(PLATFORMS.map((p) => ({ ...p, value: '', details: '' })))
    setSources([])
    setRoles({})
    setRolesTouched(false)
    setDraft(null)
    setResearch(null)
    setPhotoChoices([])
  }
  const shotRef = useRef(null)
  const mediaRef = useRef(null)
  const guideFileRef = useRef(null)

  const chats = sources.filter((s) => s.kind === 'chat')
  const selectedChats = chats.filter((s) => s.selected)
  const media = sources.filter((s) => s.kind === 'media')
  const others = sources.filter((s) => !['chat', 'media'].includes(s.kind))
  const photos = sources.filter((s) => s.photo)
  const transcripts = chats.filter((s) => s.platform === 'transcript')
  const filledLinks = links.filter((l) => l.value.trim())
  const videoCount = media.length + videoLinks.split(/\s+/).filter((u) => /^https?:/.test(u)).length
  const badges = { who: filledLinks.length || '', chats: chats.length - transcripts.length || '', videos: videoCount + transcripts.length || '' }
  const pickedMessages = selectedChats.reduce((n, c) => n + c.messages.length, 0)
  const summary = [
    [name.trim() ? `Name: ${name.trim()}` : 'No name yet', 0],
    filledLinks.length ? [`${filledLinks.length} profile link${filledLinks.length === 1 ? '' : 's'}`, 0] : null,
    chats.length - transcripts.length ? [`${selectedChats.filter((c) => c.platform !== 'transcript').length} of ${chats.length - transcripts.length} chats picked · ${pickedMessages.toLocaleString()} messages`, 1] : null,
    pasted.trim() ? [`Pasted text (${pasted.trim().length.toLocaleString()} characters)`, 1] : null,
    others.length ? [`${others.length} other file${others.length === 1 ? '' : 's'} and photos`, 1] : null,
    videoCount ? [`${videoCount} video${videoCount === 1 ? '' : 's'}${transcripts.length ? ` · ${transcripts.length} transcribed` : ''}`, 2] : null,
  ].filter(Boolean)
  const aliasList = aliases.split(',').map((a) => a.trim()).filter(Boolean)

  // Keep the who's-who roles in step with the chosen conversations.
  useEffect(() => {
    if (rolesTouched) return
    setRoles(autoRoles(sources, { aliases: [...aliasList, app.settings.displayName || ''], target: name }))
  }, [sources, name, aliases, rolesTouched])

  const senders = useMemo(() => {
    const counts = new Map()
    for (const s of selectedChats) for (const m of s.messages) counts.set(m.sender, (counts.get(m.sender) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [sources])
  const themName = name.trim() || Object.entries(roles).find(([, r]) => r === 'them')?.[0] || 'Them'

  // Files shared into the app from another app (Android share sheet).
  useEffect(() => {
    if (!location.hash.includes('shared=1')) return
    ;(async () => {
      try {
        const cache = await caches.open('share-inbox')
        const reqs = await cache.keys()
        const files = []
        for (const r of reqs) {
          const res = await cache.match(r)
          const blob = await res.blob()
          const fname = decodeURIComponent(res.headers.get('x-name') || 'shared.txt')
          if (res.headers.get('x-kind') === 'text') {
            const shared = await blob.text()
            setPasted((p) => `${p}${p ? '\n\n' : ''}${shared}`)
          } else files.push(new File([blob], fname, { type: blob.type }))
          await cache.delete(r)
        }
        if (files.length) addFiles(files)
        app.showToast('Shared items added')
      } catch {
        /* nothing shared */
      }
      history.replaceState(null, '', '#/import')
    })()
  }, [])

  async function addFiles(files) {
    setReading('Reading…')
    try {
      const read = []
      for (const f of files) read.push(...(await readSources(f, (p) => setReading(`Reading ${f.name}… ${Math.round(p * 100)}%`))))
      setSources((prev) => {
        let next = [...prev, ...read.filter((r) => !prev.some((s) => s.id === r.id))]
        if (name.trim()) next = threadsWith(next, name)
        return next
      })
      const card = read.find((s) => s.kind === 'card')
      if (!name && card) setName(card.card.name)
      if (read.some((s) => s.group)) app.showToast('Pick their conversations under Conversations found')
    } finally {
      setReading('')
    }
  }

  async function readShots(files) {
    if (!hasUsableModel(app.settings)) return app.setNotice('Reading screenshots needs an AI model with vision (Gemini, OpenAI, Anthropic…). Add a key in Settings.')
    setReading('Reading screenshots…')
    try {
      const imgs = await Promise.all([...files].map((f) => fileToDataUrl(f)))
      const src = await readScreenshots(app.settings, imgs, name.trim(), setReading)
      if (!src.messages.length) app.setNotice('No messages could be read from those screenshots.')
      else setSources((prev) => [...prev, src])
    } catch (err) {
      app.setNotice(`Screenshots failed: ${err instanceof Error ? err.message : err}`)
    } finally {
      setReading('')
    }
  }

  async function pasteClipboard() {
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read()
        const images = []
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'))
          if (imgType) images.push(new File([await item.getType(imgType)], 'clipboard.png', { type: imgType }))
          else if (item.types.includes('text/plain')) {
            const t = await (await item.getType('text/plain')).text()
            setPasted((p) => `${p}${p ? '\n\n' : ''}${t}`)
          }
        }
        if (images.length) await readShots(images)
        return
      }
      const t = await navigator.clipboard.readText()
      if (t) setPasted((p) => `${p}${p ? '\n\n' : ''}${t}`)
    } catch {
      app.setNotice('The browser blocked clipboard access. Long-press the Paste anything box and choose Paste instead.')
    }
  }

  async function transcribeAll() {
    if (!canTranscribe(app.settings)) return app.setNotice('Transcribing needs a Gemini or OpenAI key (Settings → API keys).')
    const urls = videoLinks.split(/\s+/).map((u) => u.trim()).filter((u) => /^https?:\/\//.test(u))
    const jobs = [...urls.map((u) => ({ kind: 'link', u })), ...media.map((m) => ({ kind: 'file', m }))]
    if (!jobs.length) return app.setNotice('Add a YouTube link or upload a video or audio file first.')
    for (const [i, job] of jobs.entries()) {
      const tag = `(${i + 1}/${jobs.length}) `
      try {
        const src = job.kind === 'link' ? await transcribeLink(app.settings, job.u, (s) => setReading(tag + s)) : await transcribeFile(app.settings, job.m.file, (s) => setReading(tag + s))
        setSources((prev) => [...prev.filter((s) => s.id !== job.m?.id), src])
        if (job.kind === 'link') setVideoLinks((v) => v.replace(job.u, '').trim())
      } catch (err) {
        app.setNotice(`${job.kind === 'link' ? job.u : job.m.name}: ${err instanceof Error ? err.message : err}`)
      }
    }
    setReading('')
  }

  async function analyse(researchResult, mode = 'build') {
    setRunning(mode)
    const card = sources.find((s) => s.kind === 'card')?.card
    const onlyCard = card && !researchResult && sources.every((s) => s.kind === 'card' || s.kind === 'photo') && !pasted.trim()
    if (onlyCard || (!hasUsableModel(app.settings) && card)) {
      setRunning('')
      const d = cardToDraft(card)
      return finish(d, { real: !!d._real, reason: 'card' })
    }
    if (!hasUsableModel(app.settings)) {
      setRunning('')
      return app.setNotice('Importing needs an AI model. Add an API key in Settings first.')
    }
    const hasMaterial = researchResult || pasted.trim() || sources.some((s) => s.kind !== 'photo' && s.kind !== 'error' && s.kind !== 'media') || links.some((l) => l.value.trim())
    if (!hasMaterial && !photos.length) {
      setRunning('')
      return app.setNotice('Give me something to study first: type a name and tap Auto, paste text, add chats, or fill in a link.')
    }
    setDraft(null)
    try {
      setStatus('Looking up links…')
      const withDetails = await Promise.all(links.map(async (l) => ({ ...l, details: l.value.trim() ? await linkDetails(l.id, l.value) : '' })))
      let appearance = ''
      const firstPhoto = photos[0]
      if (firstPhoto) {
        setStatus('Looking at the photo…')
        try {
          appearance = await completeOnce(
            app.settings,
            'Describe the person or character in this image for a character profile: apparent age, build, hair, face, style of dress, vibe. One short paragraph. No names.',
            'Describe them.',
            260,
            { image: firstPhoto.photo, maxAttempts: 3 },
          )
        } catch {
          appearance = ''
        }
      }
      const corpus = buildCorpus({ sources, roles, themName, pasted, links: withDetails, research: researchResult?.text })
      setStatus(`Studying ${corpus.theirCount ? `${corpus.theirCount} of their lines` : 'everything'}…`)
      const out = await completeOnce(app.settings, SYSTEM, `${corpus.text}\n\n====\n\n${instructions(themName === 'Them' ? '' : themName, appearance)}`, 3200, {
        temperature: 0.7,
        validate: (v) => v.includes('{') && v.includes('}'),
        onAttempt: (n) => n > 1 && setStatus(`Studying… ${attemptLabel(n).toLowerCase()}`),
      })
      const json = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
      const finalName = (name.trim() || json.name || themName || 'New contact').slice(0, 60)
      const base = draftFromText(finalName)
      const list = (label, arr) => (Array.isArray(arr) && arr.length ? `${label}:\n${arr.map((x) => `- ${x}`).join('\n')}` : '')
      const persona = [
        json.persona || `You are ${finalName}.`,
        json.speaking_style ? `How you talk and text:\n${json.speaking_style}` : '',
        json.humor ? `Your sense of humour:\n${json.humor}` : '',
        json.banter ? `How you banter:\n${json.banter}` : '',
        list('You like', json.likes),
        list('You dislike', json.dislikes),
        list('Your quirks and tendencies', json.quirks),
        json.appearance || appearance ? `Appearance: ${json.appearance || appearance}` : '',
        corpus.examples.length ? `Real lines you said or wrote. Copy this exact voice:\n${corpus.examples.map((e) => `- ${e}`).join('\n')}` : '',
        `You are texting, not writing a novel. Never mention being an AI. Stay in character as ${finalName} at all times.`,
      ]
        .filter(Boolean)
        .join('\n\n')
      const textHabit = { brief: 'brief', short: 'brief', chatty: 'chatty', long: 'chatty' }[String(json.texting_habit ?? json.length ?? '').toLowerCase()] ?? ''
      const fromRealChats = sources.some((s) => s.kind === 'chat' && s.selected && REAL_PLATFORMS.has(s.platform)) || sources.some((s) => s.kind === 'email')
      // Made up unless there is evidence: their real chats, or a web search that found the person.
      // The AI's own guess from the material never counts.
      const real = researchResult?.real === true || fromRealChats
      // What they know: saved as their memory for every chat, so it can be edited later in Memory.
      // Real people get nothing sexual (orientation stays if they said it).
      const memory = {
        self: importNotes(json.about_them ?? json.facts),
        looks: importNotes(json.looks),
        body: importNotes(json.body).filter((n) => !real || !isSexualNote(n.text)),
        user: importNotes(json.about_user),
      }
      finish(
        {
          ...base,
          name: finalName,
          gender: ['female', 'male', 'nonbinary', 'creature', 'object'].includes(json.gender) ? json.gender : researchResult?.gender || base.gender,
          description: json.description || base.description,
          ...readIntro(json.intro, json.greeting || base.greeting),
          persona,
          memory,
          textHabit,
          ...(card?.book ? { _lore: lorebookEntries(card.book, card.name) } : {}),
        },
        { links: withDetails, real, research: researchResult },
      )
    } catch (err) {
      app.setNotice(`Import failed: ${err instanceof Error ? err.message : err}`)
    } finally {
      setStatus('')
      setRunning('')
    }
  }

  async function auto() {
    const who = name.trim()
    if (!who) return app.setNotice('Type their name first, then tap Auto.')
    if (!hasUsableModel(app.settings)) return app.setNotice('Auto needs an AI model. Add an API key in Settings first.')
    setRunning('auto')
    setStatus('Looking them up…')
    try {
      const r = await autoResearch(app.settings, who, setStatus)
      setResearch(r)
      setLinks((prev) =>
        prev.map((l) => {
          const h = r.handles[l.id]
          if (l.value.trim() || !h) return l
          const url = { instagram: `instagram.com/${h}`, tiktok: `tiktok.com/@${h}`, x: `x.com/${h}`, twitch: `twitch.tv/${h}`, kick: `kick.com/${h}`, facebook: `facebook.com/${h}`, youtube: h.startsWith('UC') ? `youtube.com/channel/${h}` : `youtube.com/@${h}` }[l.id]
          return url ? { ...l, value: url } : l
        }),
      )
      setPhotoChoices(r.photos)
      await analyse(r, 'auto')
    } catch (err) {
      app.setNotice(`Auto failed: ${err instanceof Error ? err.message : err}`)
      setStatus('')
      setRunning('')
    }
  }

  async function finish({ _real, ...base }, { links: usedLinks = [], real = false, reason, research: r = research } = {}) {
    const uploaded = photos.map((p) => ({ url: p.photo, label: 'Your photo', verified: true }))
    const found = r?.photos ?? photoChoices
    const choices = [...uploaded, ...found.filter((c) => !uploaded.some((u) => u.url === c.url))]
    let avatar = base.avatarOverride
    const pick = choices[0]
    if (pick) avatar = pick.url.startsWith('data:') ? pick.url : await photoToDataUrl(pick.url, fileToDataUrl)
    setDraft({
      ...base,
      imported: true,
      realPerson: !!real,
      realReason: real ? reason ?? (r?.real === true ? 'research' : 'chats') : undefined,
      importedAt: Date.now(),
      importSources: [
        ...(r?.sources ?? []),
        ...sources.filter((s) => s.selected !== false).map((s) => s.title ? `${s.label} (${s.title})` : s.label),
        ...usedLinks.filter((l) => l.value.trim()).map((l) => `${l.label}: ${l.value.trim()}`),
        ...(pasted.trim() ? ['Pasted text'] : []),
      ],
      avatarOverride: avatar,
      avatarSource: pick ? (pick.label === 'Your photo' ? 'upload' : 'web') : base.avatarSource,
      photoFrom: pick?.url,
    })
    window.setTimeout(() => document.querySelector('[data-testid=import-result]')?.scrollIntoView({ behavior: 'smooth' }), 60)
  }

  async function choosePhoto(url) {
    const src = url.startsWith('data:') ? url : await photoToDataUrl(url, fileToDataUrl)
    setDraft((d) => ({ ...d, avatarOverride: src, photoFrom: url, avatarSource: photos.some((p) => p.photo === url) ? 'upload' : 'web' }))
  }

  async function save(chat) {
    const { _lore: lore, ...character } = draft
    const id = await app.saveCharacter(character, true, { stay: true })
    // A card's lorebook joins the world book (without doubling up).
    if (lore?.length) {
      const have = app.settings.worldBook ?? []
      const fresh = lore.filter((e) => !have.some((h) => h.text === e.text))
      if (fresh.length) {
        await app.saveWorldBook([...have, ...fresh])
        app.showToast(`${fresh.length} world book ${fresh.length === 1 ? 'entry' : 'entries'} added from the card`)
      }
    }
    await clearImportDraft()
    try {
      sessionStorage.removeItem('import-step')
    } catch {
      /* ignore */
    }
    app.showToast(`${draft.name} saved to Contacts`)
    if (chat) app.startChat([id])
    else app.go({ name: 'contacts' })
  }

  const field = (key, label, rows) => (
    <label className="field">
      {label}
      {rows ? (
        <textarea rows={rows} value={draft[key] ?? ''} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
      ) : (
        <input value={draft[key] ?? ''} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
      )}
    </label>
  )

  // The draft's memory notes, editable before saving.
  const firstName = (draft?.name ?? '').split(' ')[0] || 'They'
  const changeMemory = (about, fn) => setDraft((d) => ({ ...d, memory: { ...(d.memory ?? {}), self: d.memory?.self ?? [], user: d.memory?.user ?? [], [about]: fn(d.memory?.[about] ?? []) } }))
  const memoryNotes = (about, title, placeholder, testId) => (
    <div className="import-memory">
      <h3>{title}</h3>
      <NoteList
        notes={draft?.memory?.[about] ?? []}
        onAdd={(t) => changeMemory(about, (l) => [...l, { id: makeId('n'), text: t.trim(), at: Date.now() }])}
        onEdit={(id, t) => changeMemory(about, (l) => (t.trim() ? l.map((n) => (n.id === id ? { ...n, text: t.trim() } : n)) : l.filter((n) => n.id !== id)))}
        onDelete={(id) => changeMemory(about, (l) => l.filter((n) => n.id !== id))}
        placeholder={placeholder}
        testId={testId}
      />
    </div>
  )

  const groups = [...new Set(chats.filter((s) => s.group).map((s) => s.group))]
  const preview = selectedChats[0]?.messages.slice(-8) ?? []
  const allPhotoChoices = [...photos.map((p) => ({ url: p.photo, label: 'Your photo' })), ...photoChoices]

  return (
    <div className="screen settings import-screen" data-testid="import-screen">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">Import contact</h1>
        <button type="button" className="text-action" onClick={startOver} data-testid="import-start-over">
          Start over
        </button>
      </header>
      <div className="settings-body">
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept=".zip,.txt,.json,.js,.xml,.html,.htm,.eml,.mbox,.csv,.md,image/*,video/*,audio/*"
          onChange={(e) => {
            if (e.target.files?.length) addFiles([...e.target.files])
            e.target.value = ''
          }}
        />
        <input
          ref={shotRef}
          type="file"
          multiple
          hidden
          accept="image/*"
          onChange={(e) => {
            if (e.target.files?.length) readShots([...e.target.files])
            e.target.value = ''
          }}
        />

        <input
          ref={mediaRef}
          type="file"
          multiple
          hidden
          accept="video/*,audio/*"
          onChange={(e) => {
            if (e.target.files?.length) addFiles([...e.target.files])
            e.target.value = ''
          }}
        />
        <nav className="import-steps" data-testid="import-steps" aria-label="Import steps">
          {STEPS.map(([id, label], i) => (
            <button
              key={id}
              type="button"
              className={`import-step ${step === i ? 'on' : ''} ${i < step ? 'done' : ''}`}
              aria-current={step === i ? 'step' : undefined}
              onClick={() => goStep(i)}
              data-testid={`import-step-${id}`}
            >
              <span className="step-dot">{i < step ? '✓' : i + 1}</span>
              <span className="step-label">{label}</span>
              {badges[id] ? <small className="step-badge">{badges[id]}</small> : null}
            </button>
          ))}
        </nav>
        {reading && <p className="reading-line">{reading}</p>}

        {step === 0 && (
          <>
            <label className="field">
              Their name
              <input value={name} placeholder="e.g. a streamer, a character, a friend" onChange={(e) => setName(e.target.value)} data-testid="import-name" />
            </label>
            <button type="button" className="auto-btn" disabled={!!running} onClick={auto} data-testid="import-auto">
              {running === 'auto' ? status || 'Working…' : '✨ Auto'}
            </button>
            <p className="hint">
              Type a known name and tap Auto: I search the web, fill in the whole profile and grab a profile photo. Add chats, videos or anything else below for an even closer copy.
            </p>

            <h2>Profiles &amp; links</h2>
            <p className="hint">Auto fills these when it finds their accounts. Profile photos come from these accounts.</p>
            <div className="link-grid">
              {links.map((l, i) => (
                <label key={l.id} className="link-field">
                  <span>
                    {l.icon} {l.label}
                  </span>
                  <input value={l.value} placeholder={l.placeholder} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                </label>
              ))}
            </div>

          </>
        )}

        {step === 1 && (
          <>
            <h2>Grab chats</h2>
            <p className="hint">Pick the app you talk to them on for step-by-step instructions. Your messages and theirs are kept apart automatically.</p>
            <div className="guide-grid">
              {CHAT_GUIDES.map((g) => (
                <button key={g.id} type="button" className="guide-tile" onClick={() => setGuide(g)} data-testid={`guide-${g.id}`}>
                  <span>{g.icon}</span>
                  {g.label}
                </button>
              ))}
            </div>
            <div className="grab-row">
              <button type="button" className="grab-btn" onClick={() => shotRef.current?.click()} disabled={!!reading}>
                📸 Read screenshots
              </button>
              <button type="button" className="grab-btn" onClick={pasteClipboard} disabled={!!reading}>
                📋 Paste clipboard
              </button>
              <button type="button" className="grab-btn" onClick={() => fileRef.current?.click()} disabled={!!reading}>
                ＋ Add files
              </button>
            </div>
            <p className="hint">On Android, once this app is on your home screen you can share exported chats from WhatsApp and other apps straight into it.</p>
            {chats.length > 0 && (
              <>
                <h2>Conversations found</h2>
                {groups.map((g) => {
                  const list = chats.filter((s) => s.group === g)
                  const q = threadQuery.trim().toLowerCase()
                  const shown = list.filter((s) => !q || `${s.title} ${s.people.join(' ')}`.toLowerCase().includes(q))
                  return (
                    <div key={g} className="thread-box">
                      <div className="thread-head">
                        <b>{g}</b>
                        <small>
                          {list.filter((s) => s.selected).length} of {list.length} picked
                        </small>
                      </div>
                      {list.length > 6 && <input className="thread-search" placeholder="Search conversations" value={threadQuery} onChange={(e) => setThreadQuery(e.target.value)} />}
                      <div className="thread-list" data-testid="thread-list">
                        {shown.slice(0, 200).map((s) => (
                          <label key={s.id} className={s.selected ? 'on' : ''}>
                            <input type="checkbox" checked={!!s.selected} onChange={() => setSources((prev) => prev.map((x) => (x.id === s.id ? { ...x, selected: !x.selected } : x)))} />
                            <span className="src-copy">
                              <b>{s.title}</b>
                              <small>
                                {s.messages.length} messages · {s.platform}
                              </small>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )
                })}
                <ul className="source-list">
                  {chats
                    .filter((s) => !s.group)
                    .map((s) => (
                      <li key={s.id}>
                        <span className="src-icon">{s.platform === 'transcript' ? '🎬' : s.platform === 'screenshots' ? '📸' : '💬'}</span>
                        <span className="src-copy">
                          <b>{s.title || s.name}</b>
                          <small>{s.label}</small>
                        </span>
                        <button type="button" className="src-x" aria-label="Remove" onClick={() => setSources(sources.filter((x) => x.id !== s.id))}>
                          ✕
                        </button>
                      </li>
                    ))}
                </ul>
              </>
            )}

            {senders.length > 0 && (
              <>
                <h2>Who&apos;s who</h2>
                <p className="hint">Tell me who is them and who is you. Everyone else is kept as context.</p>
                <div className="role-list" data-testid="roles">
                  {senders.slice(0, 30).map(([s, n]) => (
                    <div key={s} className="role-row">
                      <span className="role-name">
                        {s} <small>{n}</small>
                      </span>
                      <span className="role-seg">
                        {['them', 'me', 'other'].map((r) => (
                          <button
                            key={r}
                            type="button"
                            className={roles[s] === r ? `on ${r}` : ''}
                            onClick={() => {
                              setRolesTouched(true)
                              setRoles((prev) => {
                                const next = { ...prev, [s]: r }
                                if (r === 'them') for (const k of Object.keys(next)) if (k !== s && next[k] === 'them') next[k] = 'other'
                                return next
                              })
                            }}
                          >
                            {r === 'them' ? 'Them' : r === 'me' ? 'Me' : 'Other'}
                          </button>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
                <label className="field">
                  Your names and handles in chats (comma separated)
                  <input
                    value={aliases}
                    placeholder="e.g. Chris, chrisL_92"
                    onChange={(e) => {
                      setAliases(e.target.value)
                      app.updateSettings({ myAliases: e.target.value })
                    }}
                  />
                </label>
                {preview.length > 0 && (
                  <div className="role-preview">
                    {preview.map((m, i) => {
                      const r = m.mine ? 'me' : roles[m.sender] ?? 'other'
                      return (
                        <div key={i} className={`rp ${r}`}>
                          <small>{r === 'me' ? 'You' : m.sender}</small>
                          <span>{m.text.length > 160 ? `${m.text.slice(0, 159)}…` : m.text}</span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}

            <h2>Paste anything</h2>
            <textarea
              className="paste-box"
              rows={6}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              placeholder={'Bios, posts, captions, comments, video transcripts, texts, emails, a Character.AI definition…\n\nChat logs work best as "Name: message" lines.'}
            />

            {others.length > 0 && (
              <>
                <h2>Other files &amp; photos</h2>
                <ul className="source-list" data-testid="import-sources">
                  {others.map((s) => (
                    <li key={s.id} className={s.kind === 'error' ? 'bad' : ''}>
                      {s.photo ? <img src={s.photo} alt="" /> : <span className="src-icon">{{ email: '✉️', card: '🎴', text: '📄', error: '⚠️' }[s.kind] ?? '📄'}</span>}
                      <span className="src-copy">
                        <b>{s.name}</b>
                        <small>{s.label}</small>
                      </span>
                      <button type="button" className="src-x" aria-label="Remove" onClick={() => setSources(sources.filter((x) => x.id !== s.id))}>
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}

          </>
        )}

        {step === 2 && (
          <>
            <h2>Videos &amp; voice clips</h2>
            <p className="hint">
              Their videos show how they really talk. I transcribe them into a script with each speaker kept apart, then study their humour, timing and mannerisms. YouTube links work
              directly; for TikTok, Instagram, Twitch, Kick or Clapper, save the video to your device and upload it.
            </p>
            <textarea className="paste-box short" rows={2} value={videoLinks} onChange={(e) => setVideoLinks(e.target.value)} placeholder="YouTube links, one per line" data-testid="video-links" />
            <div className="grab-row">
              <button type="button" className="grab-btn" onClick={() => mediaRef.current?.click()} disabled={!!reading}>
                🎞️ Upload video / audio
              </button>
              <button
                type="button"
                className="grab-btn primary-ish"
                onClick={transcribeAll}
                disabled={!!reading || (!media.length && !videoLinks.split(/\s+/).some((u) => isYouTube(u)))}
                data-testid="transcribe"
              >
                📝 Transcribe {media.length + videoLinks.split(/\s+/).filter((u) => /^https?:/.test(u)).length || ''}
              </button>
            </div>
            {media.length > 0 && (
              <ul className="source-list">
                {media.map((s) => (
                  <li key={s.id}>
                    <span className="src-icon">🎞️</span>
                    <span className="src-copy">
                      <b>{s.name}</b>
                      <small>{s.label}</small>
                    </span>
                    <button type="button" className="src-x" aria-label="Remove" onClick={() => setSources(sources.filter((x) => x.id !== s.id))}>
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {transcripts.length > 0 && (
              <ul className="source-list" data-testid="transcripts">
                {transcripts.map((s) => (
                  <li key={s.id}>
                    <span className="src-icon">📝</span>
                    <span className="src-copy">
                      <b>{s.title || s.name}</b>
                      <small>{s.label}</small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {step === 3 && (
          <>
            {!draft && (
              <div className="import-summary" data-testid="import-summary">
                <h2>Ready to build</h2>
                <ul>
                  {summary.map(([text, at]) => (
                    <li key={text}>
                      <span>{text}</span>
                      {at != null && (
                        <button type="button" className="text-action" onClick={() => goStep(at)}>
                          Change
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                {summary.length <= 1 && <p className="hint">The more you add, the closer the copy. A name alone works too: Auto looks them up on the web.</p>}
              </div>
            )}
            <button type="button" className="primary build-btn" disabled={!!running || !!reading} onClick={() => analyse(research)} data-testid="import-build">
              {running === 'build' ? status || 'Working…' : '🧠 Build contact from everything'}
            </button>

            {draft && (
              <div className="import-result" data-testid="import-result">
                <div className="editor-hero">
                  <Avatar id="import-draft" name={draft.name} description={draft.description} category={draft.category} gender={draft.gender} override={draft.avatarOverride} size={72} />
                  <div>
                    <h2 className="draft-name">{draft.name}</h2>
                    <p className="hint">Review and tweak anything, then save.</p>
                  </div>
                </div>
                <button type="button" className="text-action" onClick={() => setPicker(true)} data-testid="import-photo-more">
                  {draft.avatarOverride ? '🖼️ Change photo (search, upload, link)' : '🖼️ Add a photo (search, upload, link)'}
                </button>
                {picker && <PhotoPicker character={draft} onPick={(patch) => setDraft((d) => ({ ...d, ...patch, photoFrom: undefined }))} onClose={() => setPicker(false)} />}
                {allPhotoChoices.length > 0 && (
                  <div className="photo-picks" data-testid="photo-picks">
                    {allPhotoChoices.map((c) => (
                      <button key={c.url} type="button" className={draft.photoFrom === c.url ? 'on' : ''} onClick={() => choosePhoto(c.url)} title={c.label}>
                        <img src={c.url} alt="" referrerPolicy="no-referrer" />
                        <small>{c.label}</small>
                      </button>
                    ))}
                  </div>
                )}
                {draft.realPerson && <ConsentChoice character={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} />}
                {field('name', 'Name')}
                <label className="field">
                  Gender
                  <select value={draft.gender} onChange={(e) => setDraft({ ...draft, gender: e.target.value })}>
                    {['female', 'male', 'nonbinary', 'creature', 'object'].map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </label>
                {field('description', 'Description', 3)}
                <IntroEditor lines={introDraft(draft)} onChange={(lines) => setDraft((d) => ({ ...d, ...introPatch(lines) }))} name={draft.name} testId="import-intro" />
                {field('persona', 'Persona', 14)}
                {memoryNotes('self', `What ${firstName} remembers about themselves`, `Something true about ${firstName}`, 'import-mem-self')}
                {memoryNotes('looks', `How ${firstName} looks`, "e.g. Hazel eyes, 5'7\"", 'import-mem-looks')}
                {memoryNotes('body', `${firstName}'s body & habits`, 'e.g. Never skips sunscreen', 'import-mem-body')}
                {memoryNotes('user', `What ${firstName} knows about you`, 'Something they know about you', 'import-mem-user')}
                <div className="import-actions">
                  <button type="button" className="btn" onClick={() => save(false)}>
                    Save
                  </button>
                  <button type="button" className="btn primary" onClick={() => save(true)} data-testid="import-save-chat">
                    Save &amp; start chatting
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <div className="import-nav">
          {step > 0 && (
            <button type="button" className="btn" onClick={() => goStep(step - 1)} data-testid="import-prev">
              Back
            </button>
          )}
          {step < STEPS.length - 1 && (
            <button type="button" className="btn primary" onClick={() => goStep(step + 1)} data-testid="import-next">
              Next: {STEPS[step + 1][1]}
            </button>
          )}
        </div>
      </div>

      {guide && (
        <Floating
          title={`${guide.icon} ${guide.label}`}
          onClose={() => setGuide(null)}
          testId="guide"
          footer={
            <>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setGuide(null)
                  shotRef.current?.click()
                }}
              >
                Use screenshots
              </button>
              <button type="button" className="btn primary" onClick={() => guideFileRef.current?.click()}>
                Upload export
              </button>
            </>
          }
        >
          <ol className="guide-steps">
            {guide.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <input
            ref={guideFileRef}
            type="file"
            multiple
            hidden
            accept={guide.accept}
            onChange={(e) => {
              if (e.target.files?.length) addFiles([...e.target.files])
              e.target.value = ''
              setGuide(null)
            }}
          />
        </Floating>
      )}
    </div>
  )
}
