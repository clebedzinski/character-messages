// Histories tab: every saved conversation with the same people.
import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { conversationTitle, messageText, stripHiddenTags } from '../main.js'
import { Confirm, PromptDialog, PointMenu } from './Floating.jsx'
import { guessMood } from '../mood.js'
import { RecapWindow } from './Recap.jsx'

const SORTS = [
  ['recent', 'Last message'],
  ['started-new', 'Newest started'],
  ['started-old', 'Oldest started'],
  ['name', 'Name A–Z'],
  ['longest', 'Most messages'],
]

function sameMembers(a, b) {
  if (a.length !== b.length) return false
  const s = new Set(a)
  return b.every((x) => s.has(x))
}

function fmtDate(t) {
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}
function fmtWhen(t) {
  const d = new Date(t)
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export function Histories({ conversation, members }) {
  const app = useApp()
  const [menu, setMenu] = useState(null)
  const [dialog, setDialog] = useState(null)
  const sort = app.settings.historySort ?? 'recent'
  const names = members.map((m) => m.name)

  const rows = useMemo(() => {
    const list = app.conversations
      .filter((c) => sameMembers(c.characterIds, conversation.characterIds))
      .map((c) => {
        const msgs = app.messages.filter((m) => m.conversationId === c.id).sort((a, b) => a.createdAt - b.createdAt)
        const lastReal = [...msgs].reverse().find((m) => m.sender !== 'system')
        const lastChar = [...msgs].reverse().find((m) => m.sender === 'character')
        const v = lastChar?.versions[lastChar.versionIndex]
        const guessed = !c.mood && !v?.mood ? guessMood(msgs.slice(-6).map((m) => messageText(m)).join(' ')) : null
        return {
          conv: c,
          count: msgs.length,
          started: c.createdAt ?? msgs[0]?.createdAt ?? c.updatedAt,
          last: lastReal ? { text: stripHiddenTags(messageText(lastReal)) || (lastReal.forward ? `Forwarded: ${lastReal.forward.text}` : 'Photo'), at: lastReal.createdAt, mine: lastReal.sender === 'user' } : null,
          mood: c.mood || v?.mood || guessed?.mood || '💬',
          events: c.events || v?.events || guessed?.events || '',
          title: c.title || c.autoTitle || `${conversationTitle('', names)} · ${fmtDate(c.createdAt ?? msgs[0]?.createdAt ?? c.updatedAt)}`,
        }
      })
    const by = {
      recent: (a, b) => (b.last?.at ?? b.conv.updatedAt) - (a.last?.at ?? a.conv.updatedAt),
      'started-new': (a, b) => b.started - a.started,
      'started-old': (a, b) => a.started - b.started,
      name: (a, b) => a.title.localeCompare(b.title),
      longest: (a, b) => b.count - a.count,
    }
    return list.sort(by[sort] ?? by.recent)
  }, [app.conversations, app.messages, conversation.characterIds, sort, names.join('|')])

  return (
    <div className="histories" data-testid="histories">
      <div className="hist-bar">
        <button type="button" className="btn primary" onClick={() => setDialog({ kind: 'new' })} data-testid="new-history">
          ＋ New history
        </button>
        <label className="sort-select">
          <span>Sort</span>
          <select value={sort} onChange={(e) => app.updateSettings({ historySort: e.target.value })}>
            {SORTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="hist-list">
        {rows.map((r) => (
          <div key={r.conv.id} className={`hist-row ${r.conv.id === conversation.id ? 'current' : ''}`} data-testid="history-row">
            <button type="button" className="hist-main" onClick={() => app.openHistory(r.conv.id)}>
              <span className="hist-mood" title="How they feel">
                {r.mood}
              </span>
              <span className="hist-copy">
                <span className="hist-title">
                  {r.title}
                  {r.events && <span className="hist-events">{r.events}</span>}
                </span>
                <span className="hist-sub">
                  Started {fmtDate(r.started)} · {r.count} messages{r.conv.id === conversation.id ? ' · open now' : r.conv.archived ? ' · archived' : ''}
                </span>
                {r.last && (
                  <span className="hist-last">
                    {r.last.mine ? 'You: ' : ''}
                    {r.last.text}
                  </span>
                )}
              </span>
              <span className="hist-when">{r.last ? fmtWhen(r.last.at) : ''}</span>
            </button>
            <button
              type="button"
              className="icon-btn small"
              aria-label="History options"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                setMenu({ x: rect.left - 60, y: rect.bottom, row: r })
              }}
            >
              ⋮
            </button>
          </div>
        ))}
      </div>
      {menu && (
        <PointMenu x={menu.x} y={menu.y} width={190} onClose={() => setMenu(null)}>
          <button type="button" onClick={() => (setMenu(null), app.openHistory(menu.row.conv.id))}>
            <span>💬</span> Open
          </button>
          <button type="button" onClick={() => (setMenu(null), setDialog({ kind: 'rename', row: menu.row }))}>
            <span>✏️</span> Rename
          </button>
          <button type="button" onClick={() => (setMenu(null), setDialog({ kind: 'copy', row: menu.row }))}>
            <span>📑</span> Copy
          </button>
          <button type="button" onClick={() => (setMenu(null), setDialog({ kind: 'audio', row: menu.row }))} data-testid="history-audio-drama">
            <span>🎧</span> Audio drama
          </button>
          <button type="button" onClick={() => (setMenu(null), setDialog({ kind: 'video', row: menu.row }))} data-testid="history-video-recap">
            <span>🎬</span> Video recap
          </button>
          <button type="button" className="danger-text" onClick={() => (setMenu(null), setDialog({ kind: 'delete', row: menu.row }))}>
            <span>🗑️</span> Delete
          </button>
        </PointMenu>
      )}
      {(dialog?.kind === 'audio' || dialog?.kind === 'video') && <RecapWindow conversation={dialog.row.conv} kind={dialog.kind} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'new' && (
        <PromptDialog
          title="New history"
          label="Name it (optional). It starts fresh with the same people."
          confirmLabel="Start"
          onCancel={() => setDialog(null)}
          onSubmit={(name) => {
            setDialog(null)
            app.newHistory(conversation.id, name.trim())
          }}
        />
      )}
      {dialog?.kind === 'rename' && (
        <PromptDialog
          title="Rename history"
          initial={dialog.row.conv.title || dialog.row.title}
          onCancel={() => setDialog(null)}
          onSubmit={(name) => {
            setDialog(null)
            app.renameConversation(dialog.row.conv.id, name.trim())
          }}
        />
      )}
      {dialog?.kind === 'copy' && (
        <PromptDialog
          title="Copy history"
          label="Name for the copy"
          initial={`${dialog.row.title} (copy)`}
          confirmLabel="Copy"
          onCancel={() => setDialog(null)}
          onSubmit={(name) => {
            setDialog(null)
            app.duplicateConversation(dialog.row.conv.id, name.trim())
          }}
        />
      )}
      {dialog?.kind === 'delete' && (
        <Confirm
          title="Delete history?"
          text={`Are you sure you wanna delete "${dialog.row.title}"? This can't be undone.`}
          confirmLabel="Delete"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const id = dialog.row.conv.id
            setDialog(null)
            app.trashConversation(id, { leave: id === conversation.id })
          }}
        />
      )}
    </div>
  )
}
