// Search everything: messages in every chat, characters, memories and pictures.
import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { Avatar, IconBack, ViewableImage, conversationTitle, formatListDate, messageText, stripHiddenTags } from '../main.js'

const KINDS = [
  ['all', 'All'],
  ['messages', 'Messages'],
  ['people', 'People'],
  ['memories', 'Memories'],
  ['pictures', 'Pictures'],
  ['starred', '⭐ Starred'],
]

function snippet(text, words, width = 90) {
  const lower = text.toLowerCase()
  const at = Math.max(0, ...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0).slice(0, 1))
  const start = Math.max(0, at - Math.floor(width / 3))
  const piece = text.slice(start, start + width)
  return `${start > 0 ? '…' : ''}${piece}${start + width < text.length ? '…' : ''}`
}

function Highlight({ text, words }) {
  if (!words.length) return text
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}

export function SearchScreen() {
  const app = useApp()
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (t) => {
    const l = (t ?? '').toLowerCase()
    return words.every((w) => l.includes(w))
  }
  const convById = useMemo(() => new Map(app.conversations.map((c) => [c.id, c])), [app.conversations])
  const charById = useMemo(() => new Map(app.characters.map((c) => [c.id, c])), [app.characters])
  const titleOf = (conv) => conversationTitle(conv?.title ?? '', (conv?.characterIds ?? []).map((id) => charById.get(id)?.name ?? ''))

  const results = useMemo(() => {
    const starredOnly = kind === 'starred'
    if (!words.length && !starredOnly) return null
    const out = { messages: [], people: [], memories: [], pictures: [] }
    if (kind === 'all' || kind === 'messages' || starredOnly) {
      for (const m of app.messages) {
        if (m.sender === 'system') continue
        if (starredOnly && !m.starred) continue
        const text = stripHiddenTags(messageText(m))
        if (!text || (words.length && !hit(text))) continue
        out.messages.push({ m, text })
      }
      out.messages.sort((a, b) => b.m.createdAt - a.m.createdAt)
    }
    if (kind === 'all' || kind === 'people') {
      for (const c of app.characters) if (hit(`${c.name} ${c.description ?? ''} ${c.category ?? ''}`)) out.people.push(c)
    }
    if (kind === 'all' || kind === 'memories') {
      const push = (text, where, c, convId) => text && hit(text) && out.memories.push({ text, where, c, convId })
      for (const c of app.characters) {
        for (const n of c.memory?.self ?? []) push(n.text, `${c.name} about themself`, c)
        for (const n of [...(c.memory?.looks ?? []), ...(c.memory?.body ?? [])]) push(n.text, `How ${c.name} looks`, c)
        for (const n of c.memory?.user ?? []) push(n.text, `${c.name} about you`, c)
      }
      for (const conv of app.conversations)
        for (const [cid, mem] of Object.entries(conv.memories ?? {})) {
          const c = charById.get(cid)
          for (const n of mem.self ?? []) push(n.text, `${c?.name ?? 'Someone'} in “${titleOf(conv)}”`, c, conv.id)
          for (const n of mem.user ?? []) push(n.text, `About you in “${titleOf(conv)}”`, c, conv.id)
        }
      for (const n of app.settings.userMemory ?? []) push(n.text, 'Everyone remembers', null)
    }
    if (kind === 'all' || kind === 'pictures') {
      for (const img of app.images) if (img.src && hit(`${img.prompt ?? ''} ${img.provider ?? ''}`)) out.pictures.push(img)
      out.pictures.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    }
    return out
  }, [query, kind, app.messages, app.characters, app.conversations, app.images, app.settings.userMemory])

  function openMessage(m) {
    app.setFocus({ messageId: m.id, term: words[0] ?? '' })
    app.go({ name: 'chat', id: m.conversationId, tab: 'chat' })
  }

  const total = results ? results.messages.length + results.people.length + results.memories.length + results.pictures.length : 0
  const cap = kind === 'all' ? 6 : 200

  return (
    <div className="screen search-screen" data-testid="search-screen">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <input className="search-input" autoFocus placeholder="Search messages, people, memories…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search everything" data-testid="global-search" />
      </header>
      <div className="folder-chips search-kinds">
        {KINDS.map(([id, label]) => (
          <button key={id} type="button" className={`chip ${kind === id ? 'on' : ''}`} onClick={() => setKind(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="search-body">
        {!results && <p className="hint search-hint">Search every chat, character, memory and picture at once.</p>}
        {results && total === 0 && <p className="hint search-hint">Nothing found for “{query}”.</p>}
        {results?.messages.length > 0 && (
          <section className="search-group" data-testid="search-messages">
            <h3>
              Messages <small>{results.messages.length}</small>
            </h3>
            {results.messages.slice(0, cap).map(({ m, text }) => {
              const conv = convById.get(m.conversationId)
              const who = m.sender === 'user' ? 'You' : charById.get(m.characterId)?.name ?? 'Someone'
              const c = charById.get(m.characterId) ?? charById.get(conv?.characterIds?.[0])
              return (
                <button key={m.id} type="button" className="search-row" onClick={() => openMessage(m)} data-testid="search-message">
                  {c ? <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={36} /> : <span className="letter-avatar">?</span>}
                  <span className="search-copy">
                    <b>
                      {titleOf(conv)}
                      {m.starred ? ' ⭐' : ''}
                    </b>
                    <span>
                      {who}: <Highlight text={snippet(text, words)} words={words} />
                    </span>
                  </span>
                  <small>{formatListDate(m.createdAt)}</small>
                </button>
              )
            })}
            {kind === 'all' && results.messages.length > cap && (
              <button type="button" className="text-action" onClick={() => setKind('messages')}>
                See all {results.messages.length}
              </button>
            )}
          </section>
        )}
        {results?.people.length > 0 && (
          <section className="search-group" data-testid="search-people">
            <h3>
              People <small>{results.people.length}</small>
            </h3>
            {results.people.slice(0, cap).map((c) => (
              <button key={c.id} type="button" className="search-row" onClick={() => app.startChat([c.id])}>
                <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={36} />
                <span className="search-copy">
                  <b>
                    <Highlight text={c.name} words={words} />
                  </b>
                  <span>
                    <Highlight text={snippet(c.description ?? '', words)} words={words} />
                  </span>
                </span>
              </button>
            ))}
            {kind === 'all' && results.people.length > cap && (
              <button type="button" className="text-action" onClick={() => setKind('people')}>
                See all {results.people.length}
              </button>
            )}
          </section>
        )}
        {results?.memories.length > 0 && (
          <section className="search-group" data-testid="search-memories">
            <h3>
              Memories <small>{results.memories.length}</small>
            </h3>
            {results.memories.slice(0, cap).map((r, i) => (
              <button
                key={i}
                type="button"
                className="search-row"
                onClick={() => (r.convId ? app.go({ name: 'chat', id: r.convId, tab: 'chat' }) : r.c ? app.go({ name: 'edit', id: r.c.id }) : app.go({ name: 'settings' }))}
              >
                <span className="search-icon">🧠</span>
                <span className="search-copy">
                  <b>{r.where}</b>
                  <span>
                    <Highlight text={snippet(r.text, words)} words={words} />
                  </span>
                </span>
              </button>
            ))}
          </section>
        )}
        {results?.pictures.length > 0 && (
          <section className="search-group" data-testid="search-pictures">
            <h3>
              Pictures <small>{results.pictures.length}</small>
            </h3>
            <div className="search-pics">
              {results.pictures.slice(0, kind === 'all' ? 9 : 200).map((img) => (
                <ViewableImage key={img.id} src={img.src} name={img.prompt} alt={img.prompt ?? ''} className="search-pic" />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
