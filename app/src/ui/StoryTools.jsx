// Batch 7b in the chat: choice cards above the message box, the story goal
// ring and window, shared lists, and the link / clue / list cards that ride
// along with a text.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { Floating, Confirm } from './Floating.jsx'
import { listEmoji } from '../story.js'

export function openChatWindow(convId, win) {
  window.dispatchEvent(new CustomEvent('chat-window', { detail: { convId, win } }))
}

// ---------- choice moments ----------
export function ChoiceCards({ conversation, messages }) {
  const app = useApp()
  const ch = conversation.choices
  const last = messages.filter((m) => m.sender !== 'sensory').at(-1)
  if (!ch || !last || ch.afterId !== last.id || app.settings.storyChoices === false) return null
  const fill = (text) => window.dispatchEvent(new CustomEvent('composer-fill', { detail: { convId: conversation.id, text } }))
  return (
    <div className="choice-cards" data-testid="choice-cards">
      <div className="choice-head">
        <span>{ch.from === 'ask' ? '🔀 What now?' : '🔀 Your move'}</span>
        <button type="button" className="icon-btn small" aria-label="Hide choices" onClick={() => app.dismissChoices(conversation.id)} data-testid="choices-close">
          ✕
        </button>
      </div>
      {ch.loading ? (
        <div className="choice-list">
          {[0, 1, 2].map((i) => (
            <span key={i} className="choice shimmer" aria-hidden="true" />
          ))}
        </div>
      ) : (
        <div className="choice-list">
          {ch.items.map((t, i) => (
            <div key={i} className="choice-wrap">
              <button type="button" className="choice" onClick={() => app.pickChoice(conversation.id, t)} data-testid="choice">
                <span className="choice-n">{String.fromCharCode(65 + i)}</span> {t}
              </button>
              <button type="button" className="choice-edit" aria-label="Edit before sending" onClick={() => (app.dismissChoices(conversation.id), fill(t))}>
                ✏️
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- story goals ----------
function Ring({ value, size = 22, stroke = 3 }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <svg className="goal-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--goal, #34a853)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(100, value)) / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  )
}
export function GoalPill({ conversation, onOpen }) {
  const g = conversation.goal
  if (!g) return null
  return (
    <button type="button" className={`goal-pill ${g.done ? 'done' : ''}`} onClick={onOpen} data-testid="goal-pill" title={g.note || g.text}>
      <Ring value={g.progress} />
      <span className="goal-text">{g.text}</span>
      <b>{g.done ? '✓' : `${g.progress}%`}</b>
    </button>
  )
}
export function GoalWindow({ conversation, onClose }) {
  const app = useApp()
  const g = conversation.goal
  const [editing, setEditing] = useState(!g)
  const [text, setText] = useState('')
  const [ideas, setIdeas] = useState(null)
  const [busy, setBusy] = useState('')
  const set = async (t) => {
    await app.setGoal(conversation.id, t)
    onClose()
  }
  return (
    <Floating title="Story goal" onClose={onClose} testId="goal-window">
      {g && !editing ? (
        <div className="goal-view">
          <div className="goal-big">
            <Ring value={g.progress} size={84} stroke={8} />
            <b data-testid="goal-progress">{g.done ? '🎯' : `${g.progress}%`}</b>
          </div>
          <p className="goal-title" data-testid="goal-text">
            {g.text}
          </p>
          {g.note && <p className="hint">{g.note}</p>}
          {g.done && <p className="goal-done">Reached {new Date(g.doneAt).toLocaleDateString([], { month: 'short', day: 'numeric' })} 🎉</p>}
          {g.history?.length > 1 && (
            <div className="goal-spark" aria-label="Progress over time">
              {g.history.map((h, i) => (
                <i key={i} style={{ height: `${Math.max(4, h.progress)}%` }} title={`${h.progress}%: ${h.note}`} />
              ))}
            </div>
          )}
          <p className="hint">It's checked every few messages. The characters don't know about it: getting there is up to you.</p>
          <div className="row-actions">
            {!g.done && (
              <button
                type="button"
                className="text-action"
                disabled={!!busy}
                data-testid="goal-check"
                onClick={() => {
                  setBusy('check')
                  app.maybeCheckGoal(conversation.id, { force: true }).finally(() => setBusy(''))
                }}
              >
                {busy === 'check' ? 'Checking…' : 'Check now'}
              </button>
            )}
            <button type="button" className="text-action" onClick={() => setEditing(true)} data-testid="goal-change">
              {g.done ? 'New goal' : 'Change goal'}
            </button>
            <button
              type="button"
              className="text-action danger-text"
              onClick={() => {
                app.clearGoal(conversation.id)
                onClose()
              }}
            >
              Remove
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="float-text">Give the story something to aim for. A ring fills as you get closer, and there's confetti when you make it.</p>
          <label className="field">
            Your goal
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Get them to admit they were wrong…" data-testid="goal-input" />
          </label>
          <div className="chip-wrap">
            {(ideas ?? []).map((t) => (
              <button key={t} type="button" className="chip" onClick={() => setText(t)} data-testid="goal-idea">
                {t}
              </button>
            ))}
            {ideas == null && (
              <button
                type="button"
                className="chip"
                disabled={busy === 'ideas'}
                data-testid="goal-suggest"
                onClick={() => {
                  setBusy('ideas')
                  app
                    .suggestGoals(conversation.id)
                    .then((list) => setIdeas(list))
                    .finally(() => setBusy(''))
                }}
              >
                {busy === 'ideas' ? 'Thinking…' : '💡 Suggest some'}
              </button>
            )}
          </div>
          <div className="row-actions end">
            {g && (
              <button type="button" className="btn" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
            <button type="button" className="btn primary" disabled={!text.trim()} onClick={() => set(text)} data-testid="goal-set">
              Set goal
            </button>
          </div>
        </>
      )}
    </Floating>
  )
}

// ---------- shared lists ----------
export function ListsWindow({ conversation, members, onClose }) {
  const app = useApp()
  const lists = conversation.lists ?? []
  const [openId, setOpenId] = useState(lists[0]?.id ?? null)
  const [newList, setNewList] = useState('')
  const [adding, setAdding] = useState({})
  const [confirm, setConfirm] = useState(null)
  const who = (by) => (by === 'you' ? 'you' : members.find((c) => c.id === by)?.name.split(' ')[0] ?? '')
  useEffect(() => {
    if (!openId && lists[0]) setOpenId(lists[0].id)
  }, [lists.length])
  return (
    <Floating title="Shared lists" onClose={onClose} testId="lists-window">
      {!lists.length && <p className="float-text">Lists you keep together: groceries, movies to watch, a packing list. They can add to them and tick things off too.</p>}
      <div className="shared-lists">
        {lists.map((l) => {
          const open = openId === l.id
          const left = l.items.filter((i) => !i.done).length
          return (
            <section key={l.id} className={`shared-list ${open ? 'open' : ''}`} data-testid="shared-list">
              <button type="button" className="shared-list-head" onClick={() => setOpenId(open ? null : l.id)} aria-expanded={open}>
                <span>{l.emoji ?? listEmoji(l.name)}</span>
                <b>{l.name}</b>
                <small>{l.items.length ? `${left} to go · ${l.items.length - left} done` : 'empty'}</small>
              </button>
              {open && (
                <>
                  <ul>
                    {[...l.items.filter((i) => !i.done), ...l.items.filter((i) => i.done)].map((i) => (
                      <li key={i.id} className={i.done ? 'done' : ''} data-testid="list-item">
                        <label>
                          <input type="checkbox" checked={!!i.done} onChange={() => app.toggleListItem(conversation.id, l.id, i.id)} />
                          <span>{i.text}</span>
                        </label>
                        <small>{who(i.done ? i.doneBy ?? i.by : i.by)}</small>
                        <button type="button" className="icon-btn small" aria-label={`Remove ${i.text}`} onClick={() => app.removeListItem(conversation.id, l.id, i.id)}>
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                  <form
                    className="list-add"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const t = (adding[l.id] ?? '').trim()
                      if (!t) return
                      app.addListItem(conversation.id, l.id, t)
                      setAdding({ ...adding, [l.id]: '' })
                    }}
                  >
                    <input value={adding[l.id] ?? ''} onChange={(e) => setAdding({ ...adding, [l.id]: e.target.value })} placeholder="Add an item" data-testid="list-add-input" />
                    <button type="submit" className="chip" data-testid="list-add">
                      Add
                    </button>
                  </form>
                  <button type="button" className="text-action danger-text" onClick={() => setConfirm(l)}>
                    Delete list
                  </button>
                </>
              )}
            </section>
          )
        })}
      </div>
      <form
        className="list-add new"
        onSubmit={async (e) => {
          e.preventDefault()
          const l = await app.addList(conversation.id, newList)
          if (l) setOpenId(l.id)
          setNewList('')
        }}
      >
        <input value={newList} onChange={(e) => setNewList(e.target.value)} placeholder="New list: groceries, movies…" data-testid="list-new-input" />
        <button type="submit" className="chip" disabled={!newList.trim()} data-testid="list-new">
          + New list
        </button>
      </form>
      {confirm && (
        <Confirm
          title={`Delete ${confirm.name}?`}
          text="The list and everything on it goes for both of you."
          confirmLabel="Delete"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            app.deleteList(conversation.id, confirm.id)
            setConfirm(null)
          }}
        />
      )}
    </Floating>
  )
}

// ---------- cards inside a text ----------
const SITE_ICONS = [
  [/youtube|youtu\.be/i, '▶️'],
  [/tiktok/i, '🎵'],
  [/instagram/i, '📸'],
  [/reddit/i, '👽'],
  [/spotify|soundcloud|apple music/i, '🎧'],
  [/twitter|^x$|x\.com/i, '𝕏'],
  [/news|times|bbc|cnn|guardian|post|journal|reuters/i, '📰'],
  [/recipe|food|kitchen|bon app|allrecipes/i, '🍳'],
  [/amazon|etsy|ebay|shop|store/i, '🛍️'],
  [/airbnb|zillow|booking|hotel|realtor/i, '🏠'],
  [/wiki/i, '📖'],
  [/imdb|netflix|letterboxd/i, '🎬'],
  [/maps/i, '🗺️'],
]
const siteIcon = (site, title) => SITE_ICONS.find(([re]) => re.test(site || '') || re.test(title || ''))?.[1] ?? '🔗'
function hash(s) {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0
  return Math.abs(h)
}
export function LinkCard({ link }) {
  const app = useApp()
  const [thumb, setThumb] = useState(app.settings.linkThumbs !== false)
  const q = encodeURIComponent(`${link.title} ${link.site ?? ''}`.trim())
  const src = `https://image.pollinations.ai/prompt/${encodeURIComponent(`${link.title}, ${link.site || 'web'} preview image, no text`)}?width=480&height=252&nologo=true&seed=${hash(link.title)}`
  return (
    <a className="link-card" href={`https://duckduckgo.com/?q=${q}`} target="_blank" rel="noreferrer noopener" onPointerDown={(e) => e.stopPropagation()} data-testid="link-card">
      <div className="link-thumb">
        <span aria-hidden="true">{siteIcon(link.site, link.title)}</span>
        {thumb && <img src={src} alt="" loading="lazy" onError={() => setThumb(false)} />}
      </div>
      <div className="link-copy">
        <b>{link.title}</b>
        {link.desc && <small>{link.desc}</small>}
        {link.site && <i>{link.site}</i>}
      </div>
    </a>
  )
}
export function ClueChip({ clue }) {
  return (
    <div className="clue-chip" data-testid="clue-chip">
      🔎 <b>Clue:</b> {clue}
    </div>
  )
}
export function ListChips({ lists, convId }) {
  return (
    <button type="button" className="list-chips" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), openChatWindow(convId, 'lists'))} data-testid="list-chips">
      {lists.map((l, i) => (
        <span key={i}>
          {l.op === 'add' ? listEmoji(l.list) : '✅'} {l.op === 'add' ? `Added “${l.item}” to ${l.list}` : `Ticked off “${l.item}” on ${l.list}`}
        </span>
      ))}
    </button>
  )
}
