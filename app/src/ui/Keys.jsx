// Keyboard shortcuts on a computer, and the home-screen shortcuts (long-press
// the app icon) that land on #/shortcut/… links.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'

export const SHORTCUTS = [
  ['Ctrl K', 'Search everything'],
  ['Alt ↑ / Alt ↓', 'Previous / next chat'],
  ['↑', 'In an empty message box: edit your last text'],
  ['Esc', 'Close a window, or go back'],
  ['Ctrl /', 'Show these shortcuts'],
]

// The chat list's order: pinned first, then newest.
function ordered(conversations) {
  return conversations
    .filter((c) => !c.archived)
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.pinned && a.pinned ? (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0) : 0) || b.updatedAt - a.updatedAt)
}

// Where a home-screen shortcut goes.
export function shortcutTarget(name, conversations) {
  const list = ordered(conversations)
  if (name === 'pinned') {
    const c = list.find((x) => x.pinned) ?? list[0]
    return c ? { name: 'chat', id: c.id } : { name: 'list' }
  }
  if (name === 'last') {
    const c = [...conversations].filter((x) => !x.archived).sort((a, b) => b.updatedAt - a.updatedAt)[0]
    return c ? { name: 'chat', id: c.id } : { name: 'list' }
  }
  return { name: 'list' }
}

const START_HASH = typeof window !== 'undefined' ? window.location.hash : ''

export function useShortcuts() {
  const app = useApp()
  const appRef = useRef(app)
  appRef.current = app
  const [help, setHelp] = useState(false)

  // Opened from a home-screen shortcut.
  const handled = useRef(false)
  useEffect(() => {
    if (!app.ready || handled.current) return
    handled.current = true
    const m = /^#\/shortcut\/(\w+)/.exec(START_HASH)
    if (m) app.go(shortcutTarget(m[1], app.conversations))
  }, [app.ready])

  useEffect(() => {
    const onKey = (e) => {
      const a = appRef.current
      const mod = e.ctrlKey || e.metaKey
      if (mod && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        a.go({ name: 'search' })
        return
      }
      if (mod && e.key === '/') {
        e.preventDefault()
        setHelp((v) => !v)
        return
      }
      if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const list = ordered(a.conversations)
        if (!list.length) return
        e.preventDefault()
        const at = a.route.name === 'chat' ? list.findIndex((c) => c.id === a.route.id) : -1
        const next = e.key === 'ArrowDown' ? list[Math.min(list.length - 1, at + 1)] : list[Math.max(0, at < 0 ? 0 : at - 1)]
        if (next && next.id !== a.route.id) a.go({ name: 'chat', id: next.id })
        return
      }
      if (e.key === 'ArrowUp' && !e.altKey && !mod && !e.shiftKey && a.route.name === 'chat' && e.target?.matches?.('textarea[aria-label="Text message"]') && !e.target.value) {
        const mine = a.messages.filter((m) => m.conversationId === a.route.id && m.sender === 'user' && !m.unsent).sort((x, y) => x.createdAt - y.createdAt).at(-1)
        if (mine) {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('edit-message', { detail: { id: mine.id } }))
        }
        return
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return help ? <ShortcutsWindow onClose={() => setHelp(false)} /> : null
}

export function ShortcutsWindow({ onClose }) {
  return (
    <Floating title="Keyboard shortcuts" onClose={onClose} testId="shortcuts-window">
      <dl className="keys-list">
        {SHORTCUTS.map(([k, what]) => (
          <div key={k}>
            <dt>
              {k.split(' ').map((p, i) => (p === '/' ? <span key={i}> / </span> : <kbd key={i}>{p}</kbd>))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <p className="hint">On a Mac, ⌘ works wherever Ctrl is shown.</p>
    </Floating>
  )
}
