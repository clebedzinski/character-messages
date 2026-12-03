// Contacts: sort, filter, favourite, fast-scroll letter bar, import.
import { useMemo, useRef, useState } from 'react'
import { buzz } from '../haptics.js'
import { useApp } from '../store.js'
import { Avatar, IconBack, IconPencil } from '../main.js'
import { Floating } from './Floating.jsx'

export const SORTS = [
  ['name-asc', 'Name A → Z'],
  ['name-desc', 'Name Z → A'],
  ['last-name', 'Last name A → Z'],
  ['recent', 'Recently chatted'],
  ['most-messages', 'Most messages'],
  ['least-messages', 'Fewest messages'],
  ['newest', 'Newest added'],
  ['oldest', 'Oldest added'],
  ['favorites', 'Favorites first'],
  ['category', 'Category'],
  ['gender', 'Gender'],
  ['mood', 'Current mood'],
  ['unread', 'Unread first'],
  ['detail', 'Most detailed persona'],
  ['short-name', 'Shortest name'],
  ['long-name', 'Longest name'],
  ['random', 'Shuffle'],
]

const STATUS_FILTERS = [
  ['fav', '★ Favorites'],
  ['notfav', 'Not favorites'],
  ['chatted', 'Has chats'],
  ['never', 'Never chatted'],
  ['unread', 'Unread'],
  ['group', 'In a group chat'],
  ['pinned', 'Has pinned memories'],
  ['textme', 'Text me on'],
  ['blocked', 'Blocked'],
  ['notblocked', 'Not blocked'],
  ['imported', 'Imported'],
  ['custom', 'Made by me'],
  ['premade', 'Premade'],
  ['photo', 'Custom photo'],
  ['voice', 'Custom AI voice'],
]
const GENDERS = [
  ['female', 'Female'],
  ['male', 'Male'],
  ['nonbinary', 'Nonbinary'],
  ['creature', 'Creature'],
  ['object', 'Object'],
]
const LENGTHS = [
  ['short', 'Short replies'],
  ['medium', 'Medium replies'],
  ['long', 'Long replies'],
]
const CATEGORY_LABELS = { story: 'Story', original: 'Original', star: 'Stars', anime: 'Anime', custom: 'Custom', imported: 'Imported' }

function lastName(name) {
  const parts = name.trim().split(/\s+/)
  return (parts.length > 1 ? parts[parts.length - 1] : parts[0]) ?? ''
}
function seeded(id, seed) {
  let h = seed
  for (const ch of id) h = (Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0) % 1e9
  return h
}

// Stats per character from conversations and messages.
function useStats(app) {
  return useMemo(() => {
    const stats = new Map()
    const get = (id) => {
      if (!stats.has(id)) stats.set(id, { messages: 0, last: 0, unread: 0, group: false, chats: 0, pinned: 0, mood: '' })
      return stats.get(id)
    }
    const byConv = new Map(app.conversations.map((c) => [c.id, c]))
    for (const c of app.conversations)
      for (const id of c.characterIds) {
        const s = get(id)
        s.chats += 1
        s.unread += c.unread || 0
        if (c.characterIds.length > 1) s.group = true
        if (c.updatedAt > s.last) {
          s.last = c.updatedAt
          if (c.mood) s.mood = c.mood
        }
      }
    for (const m of app.messages) {
      const conv = byConv.get(m.conversationId)
      if (!conv) continue
      if (m.sender === 'character' && m.characterId) {
        const s = get(m.characterId)
        s.messages += 1
        if (m.pinned) s.pinned += 1
      } else if (m.sender === 'user') for (const id of conv.characterIds) get(id).messages += 1
    }
    return stats
  }, [app.conversations, app.messages])
}

function passes(c, s, filters) {
  if (!filters.length) return true
  const groups = {}
  for (const f of filters) {
    const [g, v] = f.split(':')
    ;(groups[g] ??= []).push(v)
  }
  const status = {
    fav: () => !!c.favorite,
    notfav: () => !c.favorite,
    chatted: () => s.chats > 0,
    never: () => s.chats === 0,
    unread: () => s.unread > 0,
    group: () => s.group,
    pinned: () => s.pinned > 0,
    textme: () => !!c.textMe,
    blocked: () => !!c.blocked,
    notblocked: () => !c.blocked,
    imported: () => !!c.imported,
    custom: () => !c.premade,
    premade: () => !!c.premade,
    photo: () => !!c.avatarOverride,
    voice: () => !!c.aiVoices && Object.keys(c.aiVoices).length > 0,
  }
  if (groups.status && !groups.status.every((v) => status[v]?.())) return false
  if (groups.gender && !groups.gender.includes(c.gender)) return false
  if (groups.cat && !groups.cat.includes(c.imported ? 'imported' : c.category)) return false
  if (groups.len && !groups.len.includes(c.length ?? 'medium')) return false
  return true
}

function sectionsFor(list, sort, statsOf) {
  const keyed = (label) => list.reduce((acc, c) => {
    const k = label(c)
    const last = acc[acc.length - 1]
    if (last && last.label === k) last.items.push(c)
    else acc.push({ label: k, items: [c] })
    return acc
  }, [])
  const letter = (s) => {
    const ch = s.trim()[0]?.toUpperCase() ?? '#'
    return /[A-Z]/.test(ch) ? ch : '#'
  }
  switch (sort) {
    case 'name-asc':
    case 'name-desc':
    case 'short-name':
    case 'long-name':
      return sort.startsWith('name') ? keyed((c) => letter(c.name)) : [{ label: '', items: list }]
    case 'last-name':
      return keyed((c) => letter(lastName(c.name)))
    case 'category':
      return keyed((c) => CATEGORY_LABELS[c.imported ? 'imported' : c.category] ?? c.category)
    case 'gender':
      return keyed((c) => GENDERS.find(([g]) => g === c.gender)?.[1] ?? c.gender)
    case 'mood':
      return keyed((c) => statsOf(c).mood || '—')
    case 'favorites':
      return keyed((c) => (c.favorite ? '★' : letter(c.name)))
    case 'recent': {
      const now = Date.now()
      return keyed((c) => {
        const t = statsOf(c).last
        if (!t) return 'Never'
        const d = (now - t) / 864e5
        return d < 1 ? 'Today' : d < 7 ? 'This week' : d < 31 ? 'This month' : 'Earlier'
      })
    }
    default:
      return [{ label: '', items: list }]
  }
}

export function ContactsScreen() {
  const app = useApp()
  const stats = useStats(app)
  const statsOf = (c) => stats.get(c.id) ?? { messages: 0, last: 0, unread: 0, group: false, chats: 0, pinned: 0, mood: '' }
  const [query, setQuery] = useState('')
  const [panel, setPanel] = useState(false)
  const [shuffle, setShuffle] = useState(() => Math.floor(Math.random() * 1e9))
  const sort = app.settings.contactSort ?? 'name-asc'
  const filters = app.settings.contactFilters ?? []
  const listRef = useRef(null)

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = app.characters.filter(
      (c) => (!q || `${c.name} ${c.description}`.toLowerCase().includes(q)) && passes(c, statsOf(c), filters),
    )
    const byName = (a, b) => a.name.localeCompare(b.name)
    const cmp = {
      'name-asc': byName,
      'name-desc': (a, b) => b.name.localeCompare(a.name),
      'last-name': (a, b) => lastName(a.name).localeCompare(lastName(b.name)) || byName(a, b),
      recent: (a, b) => statsOf(b).last - statsOf(a).last || byName(a, b),
      'most-messages': (a, b) => statsOf(b).messages - statsOf(a).messages || byName(a, b),
      'least-messages': (a, b) => statsOf(a).messages - statsOf(b).messages || byName(a, b),
      newest: (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || byName(a, b),
      oldest: (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || byName(a, b),
      favorites: (a, b) => Number(!!b.favorite) - Number(!!a.favorite) || byName(a, b),
      category: (a, b) => (a.imported ? 'imported' : a.category).localeCompare(b.imported ? 'imported' : b.category) || byName(a, b),
      gender: (a, b) => a.gender.localeCompare(b.gender) || byName(a, b),
      mood: (a, b) => (statsOf(a).mood || '~').localeCompare(statsOf(b).mood || '~') || byName(a, b),
      unread: (a, b) => statsOf(b).unread - statsOf(a).unread || statsOf(b).last - statsOf(a).last || byName(a, b),
      detail: (a, b) => (b.persona?.length ?? 0) - (a.persona?.length ?? 0),
      'short-name': (a, b) => a.name.length - b.name.length || byName(a, b),
      'long-name': (a, b) => b.name.length - a.name.length || byName(a, b),
      random: (a, b) => seeded(a.id, shuffle) - seeded(b.id, shuffle),
    }
    return list.sort(cmp[sort] ?? byName)
  }, [app.characters, query, sort, filters.join(','), stats, shuffle])

  const sections = sectionsFor(sorted, sort, statsOf)
  const favorites = app.characters.filter((c) => c.favorite).sort((a, b) => a.name.localeCompare(b.name))
  const sortLabel = SORTS.find(([v]) => v === sort)?.[1] ?? 'Name'

  function toggleFilter(f) {
    app.updateSettings({ contactFilters: filters.includes(f) ? filters.filter((x) => x !== f) : [...filters, f] })
  }

  return (
    <div className="screen new-screen contacts-screen" data-testid="contacts">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">Contacts</h1>
        <button type="button" className="text-action" data-testid="open-import" onClick={() => app.go({ name: 'import' })}>
          📥 Import
        </button>
      </header>
      <label className="to-pill">
        <span>Find</span>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search characters" aria-label="Search characters" />
      </label>
      <div className="contact-tools">
        <button type="button" className={`chip ${filters.length ? 'on' : ''}`} data-testid="sort-filter" onClick={() => setPanel(true)}>
          ⇅ {sortLabel}
          {filters.length ? ` · ${filters.length} filter${filters.length > 1 ? 's' : ''}` : ''}
        </button>
        <button type="button" className={`chip ${filters.includes('status:fav') ? 'on' : ''}`} onClick={() => toggleFilter('status:fav')}>
          ★ Favorites
        </button>
        <button type="button" className={`chip ${filters.includes('status:chatted') ? 'on' : ''}`} onClick={() => toggleFilter('status:chatted')}>
          Has chats
        </button>
        <button type="button" className={`chip ${filters.includes('status:custom') ? 'on' : ''}`} onClick={() => toggleFilter('status:custom')}>
          Mine
        </button>
        {sort === 'random' && (
          <button type="button" className="chip" onClick={() => setShuffle(Math.floor(Math.random() * 1e9))}>
            🔀 Again
          </button>
        )}
        {filters.length > 0 && (
          <button type="button" className="chip clear" onClick={() => app.updateSettings({ contactFilters: [] })}>
            ✕ Clear
          </button>
        )}
      </div>
      <div className="cards" ref={listRef} data-testid="contact-list">
        {!query && !filters.length && favorites.length > 0 && sort !== 'favorites' && (
          <div className="fav-strip">
            {favorites.map((c) => (
              <button key={c.id} type="button" className="fav-chip" onClick={() => app.startChat([c.id])}>
                <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={52} />
                <span>{c.name.split(' ')[0]}</span>
              </button>
            ))}
          </div>
        )}
        <div className="count-line">
          {sorted.length} {sorted.length === 1 ? 'contact' : 'contacts'}
        </div>
        {sorted.length === 0 && (
          <div className="empty">
            <p>No characters match.</p>
          </div>
        )}
        {sections.map((sec, si) => (
          <section key={`${sec.label}-${si}`} data-section={sec.label}>
            {sec.label && <h2 className="alpha">{sec.label}</h2>}
            {sec.items.map((c) => {
              const s = statsOf(c)
              return (
                <div key={c.id} className={`card static ${c.blocked ? 'is-blocked' : ''}`} data-testid="contact-card">
                  <button type="button" className="avatar-hit" aria-label={`Edit ${c.name}`} onClick={() => app.go({ name: 'edit', id: c.id })}>
                    <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={48} />
                  </button>
                  <button type="button" className="card-main" onClick={() => app.startChat([c.id])}>
                    <span className="card-copy">
                      <span className="row-name">
                        {c.name}
                        <span className="badges">
                          {c.imported && <span title="Imported">📥</span>}
                          {c.textMe && <span title="Text me">🔔</span>}
                          {c.blocked && <span title="Blocked">⛔</span>}
                          {s.unread > 0 && <span className="badge">{s.unread}</span>}
                        </span>
                      </span>
                      <span className="row-preview">{c.description}</span>
                      {['recent', 'most-messages', 'least-messages', 'unread'].includes(sort) && (
                        <span className="row-meta">
                          {s.messages} messages{s.last ? ` · ${new Date(s.last).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''}
                        </span>
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`fav-btn ${c.favorite ? 'on' : ''}`}
                    aria-label={c.favorite ? `Unfavorite ${c.name}` : `Favorite ${c.name}`}
                    data-testid="fav-toggle"
                    onClick={() => app.toggleFavorite(c.id)}
                  >
                    {c.favorite ? '★' : '☆'}
                  </button>
                </div>
              )
            })}
          </section>
        ))}
      </div>
      <LetterBar listRef={listRef} labels={sections.map((s) => s.label).filter(Boolean)} />
      <button className="fab" aria-label="Create character" onClick={() => app.go({ name: 'edit' })}>
        <IconPencil />
      </button>
      {panel && <SortFilterPanel sort={sort} filters={filters} onClose={() => setPanel(false)} toggleFilter={toggleFilter} />}
    </div>
  )
}

function SortFilterPanel({ sort, filters, onClose, toggleFilter }) {
  const app = useApp()
  const categories = [...new Set(app.characters.map((c) => (c.imported ? 'imported' : c.category)))].sort()
  const chip = (f, label) => (
    <button key={f} type="button" className={`chip ${filters.includes(f) ? 'on' : ''}`} onClick={() => toggleFilter(f)}>
      {label}
    </button>
  )
  return (
    <Floating
      title="Sort & filter"
      onClose={onClose}
      testId="sort-panel"
      footer={
        <>
          <button type="button" className="btn" onClick={() => app.updateSettings({ contactFilters: [], contactSort: 'name-asc' })}>
            Reset
          </button>
          <button type="button" className="btn primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <h3 className="panel-h">Sort by</h3>
      <div className="chip-wrap">
        {SORTS.map(([v, label]) => (
          <button key={v} type="button" className={`chip ${sort === v ? 'on' : ''}`} onClick={() => app.updateSettings({ contactSort: v })}>
            {label}
          </button>
        ))}
      </div>
      <h3 className="panel-h">Show only</h3>
      <div className="chip-wrap">{STATUS_FILTERS.map(([v, l]) => chip(`status:${v}`, l))}</div>
      <h3 className="panel-h">Category</h3>
      <div className="chip-wrap">{categories.map((c) => chip(`cat:${c}`, CATEGORY_LABELS[c] ?? c))}</div>
      <h3 className="panel-h">Gender</h3>
      <div className="chip-wrap">{GENDERS.map(([v, l]) => chip(`gender:${v}`, l))}</div>
      <h3 className="panel-h">Reply length</h3>
      <div className="chip-wrap">{LENGTHS.map(([v, l]) => chip(`len:${v}`, l))}</div>
      <p className="float-hint">Everything under Show only must match. Categories, genders and lengths match any you pick.</p>
    </Floating>
  )
}

// Fast scroll: an invisible strip on the right edge. Touch or drag it and the
// letters appear; the list jumps to the section under your finger.
export function LetterBar({ listRef, labels }) {
  const [active, setActive] = useState(false)
  const [current, setCurrent] = useState(null)
  const barRef = useRef(null)
  const hideTimer = useRef(0)
  if (labels.length < 2) return null

  function pick(clientY) {
    const bar = barRef.current
    const list = listRef.current
    if (!bar || !list) return
    const r = bar.getBoundingClientRect()
    const ratio = Math.min(0.9999, Math.max(0, (clientY - r.top) / r.height))
    const label = labels[Math.floor(ratio * labels.length)]
    if (label === undefined) return
    setCurrent({ label, y: Math.min(r.bottom - 30, Math.max(r.top, clientY)) - r.top })
    const target = [...list.querySelectorAll('section[data-section]')].find((s) => s.dataset.section === label)
    if (target) list.scrollTop = target.offsetTop - list.offsetTop
  }

  return (
    <div
      ref={barRef}
      className={`letter-bar ${active ? 'active' : ''}`}
      data-testid="letter-bar"
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        window.clearTimeout(hideTimer.current)
        setActive(true)
        buzz('swipe')
        pick(e.clientY)
      }}
      onPointerMove={(e) => active && pick(e.clientY)}
      onPointerUp={() => {
        hideTimer.current = window.setTimeout(() => {
          setActive(false)
          setCurrent(null)
        }, 450)
      }}
      onPointerCancel={() => {
        setActive(false)
        setCurrent(null)
      }}
    >
      {active && (
        <div className="letter-col">
          {labels.map((l, i) => (
            <span key={`${l}-${i}`} className={current?.label === l ? 'on' : ''}>
              {l.length > 2 ? l.slice(0, 1) : l}
            </span>
          ))}
        </div>
      )}
      {active && current && (
        <div className="letter-bubble" style={{ top: current.y }}>
          {current.label.length > 3 ? current.label.slice(0, 3) : current.label}
        </div>
      )}
    </div>
  )
}
