// The conversation list: pinned chats on top, muted bells, drafts, folders,
// swipe a row to archive (with Undo), long-press a row for its menu.
import { useMemo, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { takeOff, useLandingAny } from '../flyin.js'
import { Avatar, IconSearch, IconPeople, IconPencil, conversationTitle, formatListDate } from '../main.js'
import { useBackHandler } from '../backstack.js'
import { PointMenu, Confirm, PromptDialog } from './Floating.jsx'
import { BackupReminder } from './Backup.jsx'
import { buzz } from '../haptics.js'
import { readDraft } from './drafts.js'
import { StoriesRow, IconFeed } from './Social.jsx'
import { WrappedWindow } from './Wrapped.jsx'
import { SeasonalLayer, HolidayChip } from './WorldWindows.jsx'
import { claimPress, armReleaseGuard } from '../pressgate.js'

const COLORS = ['#4285f4', '#ea4335', '#fbbc05', '#4285f4', '#34a853', '#ea4335', '#fbbc05', '#4285f4']

export function ConversationList() {
  const app = useApp()
  useLandingAny()
  const { conversations, characters, settings } = app
  const [menuOpen, setMenuOpen] = useState(false)
  const [wrapped, setWrapped] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [folder, setFolder] = useState(() => {
    try {
      return sessionStorage.getItem('list-folder') || 'all'
    } catch {
      return 'all'
    }
  })
  const [rowMenu, setRowMenu] = useState(null)
  const [folderPick, setFolderPick] = useState(null)
  const [newFolderFor, setNewFolderFor] = useState(null)
  const [chipMenu, setChipMenu] = useState(null)
  const [renaming, setRenaming] = useState(null)
  const [deleting, setDeleting] = useState(null)
  useBackHandler(menuOpen, () => setMenuOpen(false))
  useBackHandler(showArchived, () => setShowArchived(false))

  const folders = settings.folders ?? []
  const archivedCount = conversations.filter((c) => c.archived).length
  const unreadCount = conversations.filter((c) => !c.archived && c.unread > 0).length

  function pickFolder(f) {
    setFolder(f)
    try {
      sessionStorage.setItem('list-folder', f)
    } catch {}
  }

  const rows = useMemo(() => {
    const list = conversations.filter((c) => {
      if (!!c.archived !== showArchived) return false
      if (showArchived) return true
      if (folder === 'unread') return c.unread > 0
      if (folder !== 'all') return c.folder === folder
      return true
    })
    return list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.pinned && a.pinned ? (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0) : 0) || b.updatedAt - a.updatedAt)
  }, [conversations, showArchived, folder])

  const menuConv = rowMenu && conversations.find((c) => c.id === rowMenu.id)

  return (
    <div className="screen list-screen" data-testid="conversation-list">
      <SeasonalLayer />
      {wrapped && <WrappedWindow onClose={() => setWrapped(false)} />}
      <header className="topbar list-top">
        <h1 className="wordmark" aria-label="Messages">
          {'Messages'.split('').map((ch, i) => (
            <span key={i} style={{ color: COLORS[i] }}>
              {ch}
            </span>
          ))}
        </h1>
        <button className="icon-btn" aria-label="Search" data-testid="open-search" onClick={() => app.go({ name: 'search' })}>
          <IconSearch />
        </button>
        {settings.feed !== false && (
          <button className="icon-btn feed-btn" aria-label="Feed" data-testid="open-feed" onClick={() => app.go({ name: 'feed' })}>
            <IconFeed />
            {(app.feed?.posts ?? []).some((p) => p.authorId !== 'user' && p.at > (settings.feedSeenAt ?? 0)) && <i className="feed-dot" />}
          </button>
        )}
        <button className="icon-btn" aria-label="Contacts" onClick={() => app.go({ name: 'contacts' })}>
          <IconPeople />
        </button>
        <button className="avatar-btn" aria-label="Account menu" onClick={() => setMenuOpen((v) => !v)}>
          <span className="letter-avatar">{(settings.displayName || 'Y').slice(0, 1).toUpperCase()}</span>
        </button>
        {menuOpen && <button type="button" className="backdrop" aria-label="Close" onClick={() => setMenuOpen(false)} />}
        {menuOpen && (
          <div className="pop account-pop" role="menu" data-testid="account-menu">
            {[
              ['👥', 'Contacts', () => app.go({ name: 'contacts' }), 'menu-contacts'],
              ['🖼️', 'Photos', () => app.go({ name: 'gallery' }), 'menu-gallery'],
              ['🗂️', 'Collection', () => app.go({ name: 'collection' }), 'menu-collection'],
              ['📞', 'Calls', () => app.go({ name: 'calls' }), 'menu-calls'],
              settings.feed !== false && ['📰', 'Feed', () => app.go({ name: 'feed' }), 'menu-feed'],
              '-',
              ['🗄️', 'Archived', () => setShowArchived(true), 'menu-archived', archivedCount],
              ['🏆', 'Achievements', () => app.go({ name: 'achievements' }), 'open-achievements'],
              ['🎁', 'Your year', () => setWrapped(true), 'menu-your-year'],
              '-',
              ['⚙️', 'Settings', () => app.go({ name: 'settings' }), 'open-settings'],
            ]
              .filter(Boolean)
              .map((row, i) =>
                row === '-' ? (
                  <i key={`sep${i}`} className="pop-sep" />
                ) : (
                  <button
                    key={row[3]}
                    type="button"
                    role="menuitem"
                    data-testid={row[3]}
                    onPointerDown={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setMenuOpen(false)
                      row[2]()
                    }}
                  >
                    <span aria-hidden="true">{row[0]}</span>
                    {row[1]}
                    {row[4] > 0 && <small className="pop-count">{row[4]}</small>}
                  </button>
                ),
              )}
          </div>
        )}
      </header>
      <div className="list" data-testid="conv-list">
        <BackupReminder />
        {!showArchived && <MorningCard />}
        {!showArchived && <HolidayChip />}
        {!showArchived && <StoriesRow />}
        {!showArchived && (folders.length > 0 || unreadCount > 0) && (
          <div className="folder-chips" data-testid="folder-chips">
            {[['all', 'All'], ...(unreadCount ? [['unread', `Unread · ${unreadCount}`]] : []), ...folders.map((f) => [f, f])].map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`chip ${folder === id ? 'on' : ''}`}
                onClick={() => pickFolder(id)}
                onContextMenu={(e) => {
                  if (id === 'all' || id === 'unread') return
                  e.preventDefault()
                  setChipMenu({ name: id, x: e.clientX, y: e.clientY })
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {(archivedCount > 0 || showArchived) && (
          <button type="button" className="archived-row" data-testid="archived-toggle" onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? (
              '← Back to chats'
            ) : (
              <>
                🗄️ Archived<span>{archivedCount}</span>
              </>
            )}
          </button>
        )}
        {rows.length === 0 && (
          <div className="empty">
            <p>{folder !== 'all' && !showArchived ? 'Nothing in here yet' : 'No conversations yet'}</p>
            <button className="text-action" onClick={() => app.go({ name: 'new' })}>
              Start a chat
            </button>
          </div>
        )}
        {rows.map((conv) => (
          <ConversationRow key={conv.id} conv={conv} characters={characters} onMenu={(x, y) => setRowMenu({ id: conv.id, x, y })} />
        ))}
      </div>
      <button className="fab" aria-label="Start chat" onClick={() => app.go({ name: 'new' })}>
        <IconPencil />
      </button>

      {menuConv && (
        <PointMenu x={rowMenu.x} y={rowMenu.y} onClose={() => setRowMenu(null)} className="row-menu">
          {[
            [menuConv.pinned ? '📌 Unpin' : '📌 Pin to top', () => app.togglePinConversation(menuConv.id), 'row-pin'],
            [menuConv.muted ? '🔔 Unmute' : '🔕 Mute', () => app.toggleMuteConversation(menuConv.id), 'row-mute'],
            [menuConv.unread > 0 ? '✓ Mark as read' : '● Mark as unread', () => app.setUnread(menuConv.id, !(menuConv.unread > 0)), 'row-read'],
            ['📁 Move to folder…', () => setFolderPick(menuConv.id), 'row-folder'],
            [menuConv.archived ? '↩️ Unarchive' : '🗄️ Archive', () => app.archiveWithUndo(menuConv.id), 'row-archive'],
            '-',
            ['🗑️ Delete', () => setDeleting(menuConv.id), 'row-delete', 'danger-text'],
          ].map((row, i) =>
            row === '-' ? (
              <div key={`sep${i}`} className="menu-sep" />
            ) : (
              <button
                key={row[2]}
                type="button"
                role="menuitem"
                className={row[3]}
                data-testid={row[2]}
                onClick={() => {
                  setRowMenu(null)
                  row[1]()
                }}
              >
                {row[0]}
              </button>
            ),
          )}
        </PointMenu>
      )}
      {folderPick && (
        <PointMenu x={window.innerWidth / 2} y={window.innerHeight / 3} onClose={() => setFolderPick(null)} className="row-menu">
          {folders.map((f) => (
            <button
              key={f}
              type="button"
              role="menuitem"
              onClick={() => {
                app.moveToFolder(folderPick, f)
                setFolderPick(null)
              }}
            >
              📁 {f}
              {conversations.find((c) => c.id === folderPick)?.folder === f ? ' ✓' : ''}
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            data-testid="new-folder"
            onClick={() => {
              setNewFolderFor(folderPick)
              setFolderPick(null)
            }}
          >
            ➕ New folder…
          </button>
          {conversations.find((c) => c.id === folderPick)?.folder && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                app.moveToFolder(folderPick, '')
                setFolderPick(null)
              }}
            >
              ✕ Take out of folder
            </button>
          )}
        </PointMenu>
      )}
      {newFolderFor && (
        <PromptDialog
          title="New folder"
          placeholder="Family, Work, Story…"
          confirmLabel="Create"
          onCancel={() => setNewFolderFor(null)}
          onSubmit={(name) => {
            if (name.trim()) app.moveToFolder(newFolderFor, name)
            setNewFolderFor(null)
          }}
        />
      )}
      {chipMenu && (
        <PointMenu x={chipMenu.x} y={chipMenu.y} onClose={() => setChipMenu(null)} className="row-menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setRenaming(chipMenu.name)
              setChipMenu(null)
            }}
          >
            ✏️ Rename folder
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              app.deleteFolder(chipMenu.name)
              if (folder === chipMenu.name) pickFolder('all')
              setChipMenu(null)
            }}
          >
            🗑️ Delete folder (keeps the chats)
          </button>
        </PointMenu>
      )}
      {renaming && (
        <PromptDialog
          title="Rename folder"
          initial={renaming}
          onCancel={() => setRenaming(null)}
          onSubmit={(name) => {
            app.renameFolder(renaming, name)
            if (folder === renaming && name.trim()) pickFolder(name.trim())
            setRenaming(null)
          }}
        />
      )}
      {deleting && (
        <Confirm
          title="Delete this conversation?"
          text="All its messages and photos will be gone for good."
          confirmLabel="Delete"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            app.trashConversation(deleting, { leave: false })
            setDeleting(null)
          }}
        />
      )}
    </div>
  )
}

function ConversationRow({ conv, characters, onMenu }) {
  const app = useApp()
  const members = conv.characterIds.map((id) => characters.find((c) => c.id === id)).filter(Boolean)
  const title = conversationTitle(conv.title, members.map((c) => c.name))
  const first = members[0]
  const draft = readDraft(conv.id)
  const typing = app.typing?.convId === conv.id
  const [dx, setDx] = useState(0)
  const [leaving, setLeaving] = useState(0)
  const drag = useRef(null)
  const pressTimer = useRef(0)
  const longPressed = useRef(false)
  const swiped = useRef(false)

  const unread = conv.unread > 0
  const preview = typing ? (
    <span className="row-typing">typing…</span>
  ) : draft ? (
    <>
      <span className="row-draft">Draft:</span> {draft}
    </>
  ) : (
    conv.preview || 'Say hello'
  )

  function down(e) {
    if (e.button > 0) return
    drag.current = { x: e.clientX, y: e.clientY, active: false, id: e.pointerId }
    longPressed.current = false
    swiped.current = false
    window.clearTimeout(pressTimer.current)
    pressTimer.current = window.setTimeout(() => {
      if (drag.current && !drag.current.active) {
        if (!claimPress(`row:${conv.id}`)) return
        longPressed.current = true
        armReleaseGuard(550)
        if (app.settings.vibrate !== false) buzz('menu')
        onMenu(drag.current.x, drag.current.y + 10)
        drag.current = null
      }
    }, app.settings.longPressMs ?? 450)
  }
  function move(e) {
    const d = drag.current
    if (!d) return
    const mx = e.clientX - d.x
    const my = e.clientY - d.y
    if (!d.active) {
      if (Math.abs(my) > 10) {
        window.clearTimeout(pressTimer.current)
        drag.current = null
        return
      }
      if (Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.5) {
        d.active = true
        swiped.current = true
        window.clearTimeout(pressTimer.current)
        e.currentTarget.setPointerCapture?.(e.pointerId)
      } else return
    }
    setDx(mx)
  }
  function up(e) {
    window.clearTimeout(pressTimer.current)
    const d = drag.current
    drag.current = null
    if (!d?.active) return
    const width = e.currentTarget.offsetWidth || 360
    if (Math.abs(dx) > width * 0.33) {
      buzz('swipe')
      setLeaving(dx > 0 ? 1 : -1)
      window.setTimeout(() => {
        app.archiveWithUndo(conv.id)
        setLeaving(0)
        setDx(0)
      }, 180)
    } else setDx(0)
  }

  const offset = leaving ? leaving * 520 : dx
  return (
    <div className={`row-shell ${dx || leaving ? 'swiping' : ''}`} data-testid="conv-row" data-conv={conv.id}>
      <div className={`row-under ${offset > 0 ? 'left' : 'right'}`} aria-hidden>
        <span>{conv.archived ? '↩️ Unarchive' : '🗄️ Archive'}</span>
      </div>
      <button
        className={`row ${unread ? 'unread' : ''} ${conv.pinned ? 'pinned' : ''} ${app.route.name === 'chat' && app.route.id === conv.id ? 'active' : ''}`}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined, transition: drag.current?.active ? 'none' : undefined }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          window.clearTimeout(pressTimer.current)
          drag.current = null
          setDx(0)
        }}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          if (longPressed.current || swiped.current) {
            e.preventDefault()
            longPressed.current = false
            swiped.current = false
            return
          }
          takeOff(conv.id, e.currentTarget.querySelector('[data-fly]'), app.settings.animations !== false)
          app.go({ name: 'chat', id: conv.id, tab: 'chat' })
        }}
      >
        {first ? (
          <span className="row-avatar" data-fly={conv.id}>
            <Avatar id={first.id} name={first.name} description={first.description} category={first.category} gender={first.gender} override={first.avatarOverride} size={48} />
            {conv.characterIds.length === 1 && app.settings.showPresence !== false && app.presenceOf(first.id)?.online && <i className="online-dot" data-testid="online-dot" />}
          </span>
        ) : (
          <span className="letter-avatar lg">{title.slice(0, 1)}</span>
        )}
        <span className="row-copy">
          <span className="row-name">
            <span className="row-title">{title}</span>
            {conv.muted && (
              <span className="row-flag" title="Muted" data-testid="muted-flag">
                🔕
              </span>
            )}
          </span>
          <span className="row-preview">{preview}</span>
        </span>
        <span className="row-side">
          <span className="row-date">{formatListDate(conv.updatedAt)}</span>
          <span className="row-badges">
            {conv.pinned && (
              <span className="row-pin" title="Pinned" data-testid="pinned-flag">
                📌
              </span>
            )}
            {unread && <span className={`badge ${conv.muted ? 'quiet' : ''}`}>{conv.unread}</span>}
          </span>
        </span>
      </button>
    </div>
  )
}

// The morning summary on the chat list: who texted overnight, until those
// chats are read or you put it away.
function MorningCard() {
  const app = useApp()
  const card = app.morning
  if (!card || Date.now() - card.at > 14 * 3600e3) return null
  const rows = card.groups.filter((g) => (app.conversations.find((c) => c.id === g.convId)?.unread ?? 0) > 0)
  if (!rows.length) return null
  const texts = rows.reduce((n, g) => n + g.count, 0)
  return (
    <div className="morning-card" data-testid="morning-card">
      <div className="morning-head">
        <b>☀️ While you were asleep</b>
        <span>
          {texts} text{texts === 1 ? '' : 's'} from {rows.length === 1 ? rows[0].name.split(' ')[0] : `${rows.length} people`}
        </span>
        <button type="button" className="text-action dim" onClick={app.dismissMorning} data-testid="morning-dismiss">
          Got it
        </button>
      </div>
      {rows.slice(0, 5).map((g) => {
        const ch = app.characters.find((c) => c.id === g.characterId)
        return (
          <button key={g.convId} type="button" className="morning-row" onClick={() => app.go({ name: 'chat', id: g.convId, tab: 'chat' })} data-testid="morning-row">
            {ch && <Avatar id={ch.id} name={ch.name} description={ch.description} category={ch.category} gender={ch.gender} override={ch.avatarOverride} size={32} />}
            <span className="morning-text">
              <b>
                {g.name}
                {g.count > 1 && <small> · {g.count}</small>}
              </b>
              <span>{g.text}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
