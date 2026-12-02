// Import a contact: study everything the user provides about a person (or an
// existing character) and build a contact that talks like them.
import { useMemo, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { IconBack, completeOnce, draftFromText, hasUsableModel, attemptLabel, Avatar } from '../main.js'
import { readSource, PLATFORMS, linkDetails, guessTarget, buildCorpus } from '../importers.js'

const SYSTEM = `You study material about one person (or an existing fictional character) and write a contact for a private roleplay texting app that texts exactly like them.
Ground everything in the material. Copy their real voice: vocabulary, slang, spelling, punctuation, emoji habits, message length, humour, the way they talk to the user. Fill gaps plausibly but never contradict the material.
Return only valid JSON, no markdown fences.`

function instructions(target, appearance) {
  return `Build a contact for: ${target || 'the main person in this material'}.
${appearance ? `Their appearance, from a photo: ${appearance}\n` : ''}
Return JSON with these keys:
- name: their name as the user would save it
- gender: one of female, male, nonbinary, creature, object
- description: one or two vivid sentences about who they are
- greeting: the first text they would send the user right now, in their exact voice
- persona: a detailed second-person brief that starts "You are <name>." Cover who they are and their life, personality, values, humour, how they feel about the user and their shared history, inside jokes, likes and dislikes, and a precise TEXTING STYLE section (capitalisation, punctuation, spelling quirks, slang, emoji habits, typical message length, how they open and close conversations, catchphrases).
- appearance: one sentence about how they look
- interests: array of short strings
- facts: array of short facts the contact must remember
- length: their usual message length, one of short, medium, long`
}

function cardToDraft(card) {
  const base = draftFromText(card.name)
  const persona = [
    `You are ${card.name}.`,
    card.description,
    card.personality && `Personality: ${card.personality}`,
    card.scenario && `Scenario: ${card.scenario}`,
    card.examples && `Example dialogue (copy this voice):\n${card.examples}`,
    `Never mention being an AI. Stay in character as ${card.name}.`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    ...base,
    name: card.name,
    description: (card.description || card.personality || '').slice(0, 300),
    greeting: card.greeting || base.greeting,
    persona,
  }
}

export function ImportContact() {
  const app = useApp()
  const [name, setName] = useState('')
  const [links, setLinks] = useState(() => PLATFORMS.map((p) => ({ ...p, value: '', details: '' })))
  const [pasted, setPasted] = useState('')
  const [sources, setSources] = useState([])
  const [target, setTarget] = useState('')
  const [photoId, setPhotoId] = useState(null)
  const [reading, setReading] = useState(false)
  const [status, setStatus] = useState('')
  const [draft, setDraft] = useState(null)
  const fileRef = useRef(null)

  const senders = useMemo(() => {
    const counts = new Map()
    for (const s of sources) if (s.kind === 'chat') for (const m of s.messages) counts.set(m.sender, (counts.get(m.sender) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [sources])
  const photos = sources.filter((s) => s.photo)
  const chosenPhoto = photos.find((p) => p.id === photoId) ?? photos[0]

  async function addFiles(files) {
    setReading(true)
    try {
      const read = await Promise.all([...files].map(readSource))
      const next = [...sources, ...read.filter((r) => !sources.some((s) => s.id === r.id))]
      setSources(next)
      const msgs = next.filter((s) => s.kind === 'chat').flatMap((s) => s.messages)
      if (!target && msgs.length) setTarget(guessTarget(msgs, [app.settings.displayName || 'You']))
      const card = next.find((s) => s.kind === 'card')
      if (!name && card) setName(card.card.name)
    } finally {
      setReading(false)
    }
  }

  async function build() {
    const cardOnly = sources.length > 0 && sources.every((s) => s.kind === 'card' || s.kind === 'photo') && !pasted.trim()
    const card = sources.find((s) => s.kind === 'card')?.card
    if (!hasUsableModel(app.settings)) {
      if (card) return finish(cardToDraft(card), [])
      app.setNotice('Importing needs an AI model. Add an API key in Settings first.')
      return
    }
    if (cardOnly && card) return finish(cardToDraft(card), [])
    const hasMaterial = pasted.trim() || sources.some((s) => s.kind !== 'photo' && s.kind !== 'error') || links.some((l) => l.value.trim())
    if (!hasMaterial && !photos.length) {
      app.setNotice('Give me something to study first: paste text, add files, or fill in a profile link.')
      return
    }
    setDraft(null)
    try {
      setStatus('Looking up links…')
      const withDetails = await Promise.all(links.map(async (l) => ({ ...l, details: l.value.trim() ? await linkDetails(l.id, l.value) : '' })))
      let appearance = ''
      if (chosenPhoto) {
        setStatus('Looking at the photo…')
        try {
          appearance = await completeOnce(
            app.settings,
            'Describe the person or character in this image for a character profile: apparent age, build, hair, face, style of dress, vibe. One short paragraph. No names.',
            'Describe them.',
            260,
            { image: chosenPhoto.photo, maxAttempts: 3 },
          )
        } catch {
          appearance = ''
        }
      }
      const who = target || name
      const corpus = buildCorpus({ sources, target: who, pasted, links: withDetails })
      setStatus(`Studying ${corpus.theirCount ? `${corpus.theirCount} of their messages` : 'everything'}…`)
      const out = await completeOnce(app.settings, SYSTEM, `${corpus.text}\n\n====\n\n${instructions(who, appearance)}`, 2400, {
        temperature: 0.7,
        validate: (v) => v.includes('{') && v.includes('}'),
        onAttempt: (n) => n > 1 && setStatus(`Studying… ${attemptLabel(n).toLowerCase()}`),
      })
      const json = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
      const finalName = (name.trim() || json.name || who || 'New contact').slice(0, 60)
      const base = draftFromText(finalName)
      const examples = corpus.examples
      const persona = [
        json.persona || `You are ${finalName}.`,
        json.facts?.length ? `Things you know and remember:\n${json.facts.map((f) => `- ${f}`).join('\n')}` : '',
        json.interests?.length ? `Interests: ${json.interests.join(', ')}.` : '',
        json.appearance || appearance ? `Appearance: ${json.appearance || appearance}` : '',
        examples.length ? `Real messages you wrote. Copy this exact voice:\n${examples.map((e) => `- ${e}`).join('\n')}` : '',
        `You are texting, not writing a novel. Never mention being an AI. Stay in character as ${finalName} at all times.`,
      ]
        .filter(Boolean)
        .join('\n\n')
      const length = ['short', 'medium', 'long'].includes(json.length) ? json.length : 'medium'
      finish(
        {
          ...base,
          name: finalName,
          gender: ['female', 'male', 'nonbinary', 'creature', 'object'].includes(json.gender) ? json.gender : base.gender,
          description: json.description || base.description,
          greeting: json.greeting || base.greeting,
          persona,
          length,
          maxTokens: length === 'short' ? 90 : length === 'long' ? 500 : 220,
        },
        withDetails,
      )
    } catch (err) {
      app.setNotice(`Import failed: ${err instanceof Error ? err.message : err}`)
    } finally {
      setStatus('')
    }
  }

  function finish(base, usedLinks) {
    setDraft({
      ...base,
      imported: true,
      importedAt: Date.now(),
      importSources: [
        ...sources.map((s) => s.label),
        ...usedLinks.filter((l) => l.value.trim()).map((l) => `${l.label}: ${l.value.trim()}`),
        ...(pasted.trim() ? ['Pasted text'] : []),
      ],
      avatarOverride: chosenPhoto?.photo || base.avatarOverride,
    })
    window.setTimeout(() => document.querySelector('[data-testid=import-result]')?.scrollIntoView({ behavior: 'smooth' }), 50)
  }

  async function save(chat) {
    const id = await app.saveCharacter(draft, true, { stay: true })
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

  return (
    <div className="screen settings import-screen" data-testid="import-screen">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">Import contact</h1>
      </header>
      <div className="settings-body">
        <p className="hint">
          Give me everything you have about the person: profiles, posts, captions, chat logs, emails, photos, or a Character.AI character. I study it all and build a contact that texts
          like them.
        </p>
        <label className="field">
          Their name
          <input value={name} placeholder="Optional. I can work it out." onChange={(e) => setName(e.target.value)} />
        </label>

        <h2>Profiles &amp; links</h2>
        <p className="hint">
          Social sites don't let apps read profiles directly, so links give me names and handles. For the real thing, paste their posts and bio below, or upload your data download
          (Facebook, Instagram, TikTok and Google all offer one in their settings).
        </p>
        <div className="link-grid">
          {links.map((l, i) => (
            <label key={l.id} className="link-field">
              <span>
                {l.icon} {l.label}
              </span>
              <input
                value={l.value}
                placeholder={l.placeholder}
                onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
              />
            </label>
          ))}
        </div>

        <h2>Paste anything</h2>
        <textarea
          className="paste-box"
          rows={7}
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          placeholder={'Bios, posts, captions, comments, video transcripts, texts, emails, a Character.AI definition…\n\nChat logs work best as "Name: message" lines.'}
        />

        <h2>Files &amp; photos</h2>
        <p className="hint">
          SMS backups (SMS Backup &amp; Restore XML), Messenger, Instagram and Facebook data exports (JSON or HTML), WhatsApp chat exports, emails (.eml, .mbox), text, CSV, photos, and
          character cards (Character.AI exports, Tavern PNG/JSON).
        </p>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept=".txt,.json,.xml,.html,.htm,.eml,.mbox,.csv,.md,image/*"
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <button type="button" className="add-files" onClick={() => fileRef.current?.click()} disabled={reading}>
          {reading ? 'Reading…' : '＋ Add files'}
        </button>
        {sources.length > 0 && (
          <ul className="source-list" data-testid="import-sources">
            {sources.map((s) => (
              <li key={s.id} className={s.kind === 'error' ? 'bad' : ''}>
                {s.photo ? <img src={s.photo} alt="" /> : <span className="src-icon">{{ chat: '💬', email: '✉️', card: '🎴', text: '📄', error: '⚠️' }[s.kind] ?? '📄'}</span>}
                <span className="src-copy">
                  <b>{s.name}</b>
                  <small>{s.label}</small>
                </span>
                {s.photo && (
                  <button type="button" className={`chip ${chosenPhoto?.id === s.id ? 'on' : ''}`} onClick={() => setPhotoId(s.id)}>
                    {chosenPhoto?.id === s.id ? 'Profile photo' : 'Use as photo'}
                  </button>
                )}
                <button type="button" className="src-x" aria-label="Remove" onClick={() => setSources(sources.filter((x) => x.id !== s.id))}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        {senders.length > 1 && (
          <label className="field">
            Which person in the chats is them?
            <select value={target} onChange={(e) => setTarget(e.target.value)} data-testid="import-target">
              {senders.map(([s, n]) => (
                <option key={s} value={s}>
                  {s} ({n} messages)
                </option>
              ))}
            </select>
          </label>
        )}

        <button type="button" className="primary build-btn" disabled={!!status} onClick={build} data-testid="import-build">
          {status || '✨ Build contact'}
        </button>

        {draft && (
          <div className="import-result" data-testid="import-result">
            <div className="editor-hero">
              <Avatar
                id={draft.id || 'import-draft'}
                name={draft.name}
                description={draft.description}
                category={draft.category}
                gender={draft.gender}
                override={draft.avatarOverride}
                size={72}
              />
              <div>
                <h2 className="draft-name">{draft.name}</h2>
                <p className="hint">Review and tweak anything, then save.</p>
              </div>
            </div>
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
            {field('greeting', 'Greeting', 3)}
            {field('persona', 'Persona', 12)}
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
      </div>
    </div>
  )
}
