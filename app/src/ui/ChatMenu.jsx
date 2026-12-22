// The ⋮ menu at the top right of a chat, and every window it opens.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { MemoryBudgetWindow } from './Budget.jsx'
import { Avatar, IconMore, messageText, stripHiddenTags, conversationTitle, isRealPerson } from '../main.js'
import { Floating, Confirm, PromptDialog, PointMenu } from './Floating.jsx'
import { THEMES, themeById } from '../themes.js'
import { WallpaperWindow } from './ArtWindows.jsx'
import { exportChat } from '../exporters.js'
import { MemoryWindow } from './Memory.jsx'
import { PersonaWindow } from './Personas.jsx'
import { ScenarioWindow, DateWindow, StoryMapWindow } from './StoryWindows.jsx'
import { GamesWindow } from './ChatGames.jsx'
import { TimeSkipWindow, PlotTwistWindow, CountdownWindow } from './WorldWindows.jsx'
import { WrappedWindow } from './Wrapped.jsx'
import { GoalWindow, ListsWindow } from './StoryTools.jsx'
import { DiaryWindow, MoodWindow } from './Lives.jsx'
import { BringInWindow, PollWindow, JokesSection, WorldBookWindow } from './Cast.jsx'
import { WakeCallsWindow } from './Calls.jsx'
import { RecapWindow } from './Recap.jsx'
import { lookText } from '../adultimages.js'
import { adultGenerationProblem, isClearlyAdult, isMinorCharacter } from '../minors.js'
import { adultImagesReady } from '../images.js'

function snippet(text, term, size = 120) {
  const t = stripHiddenTags(text).replace(/\s+/g, ' ')
  if (!term) return t.length > size ? `${t.slice(0, size - 1)}…` : t
  const i = t.toLowerCase().indexOf(term.toLowerCase())
  if (i < 0) return t.slice(0, size)
  const start = Math.max(0, i - 40)
  return `${start ? '…' : ''}${t.slice(start, start + size)}${start + size < t.length ? '…' : ''}`
}

export function ChatMenu({ conversation, members, messages }) {
  const app = useApp()
  const btn = useRef(null)
  const [open, setOpen] = useState(null)
  const [win, setWin] = useState(null)
  const convId = conversation.id
  const names = members.map((c) => c.name)
  const title = conversationTitle(conversation.title ?? '', names)
  const single = members.length === 1 ? members[0] : null
  const close = () => setWin(null)
  // Arriving from a contact card's Date / Play / Scenario button.
  useEffect(() => {
    const w = app.takePendingOpen(convId)
    if (w) setWin(w)
    const onOpen = (e) => e.detail?.convId === convId && setWin(e.detail.win)
    window.addEventListener('chat-window', onOpen)
    return () => window.removeEventListener('chat-window', onOpen)
  }, [convId])
  const persona = app.personaFor(convId)

  // Which folding group of the ⋮ menu is open; remembered so the one used last opens again.
  const [group, setGroup] = useState(() => {
    try {
      return localStorage.getItem('chat-menu-group') || ''
    } catch {
      return ''
    }
  })
  function toggleGroup(id) {
    const next = group === id ? '' : id
    setGroup(next)
    try {
      localStorage.setItem('chat-menu-group', next)
    } catch {
      /* optional */
    }
  }

  function item(icon, label, onClick, extra = {}) {
    return (
      <button
        key={extra.testId ?? label}
        type="button"
        role="menuitem"
        data-testid={extra.testId}
        className={extra.className}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(null)
          onClick()
        }}
      >
        <span>{icon}</span> {label}
        {extra.state != null && <b className={`state ${extra.state ? 'on' : ''}`}>{extra.state ? 'On' : 'Off'}</b>}
      </button>
    )
  }
  function tile(icon, label, onClick, testId, count) {
    return (
      <button
        type="button"
        role="menuitem"
        data-testid={testId}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(null)
          onClick()
        }}
      >
        <span>{icon}</span>
        <small>{label}</small>
        {count > 0 && <i className="cm-count">{count}</i>}
      </button>
    )
  }

  function jump(messageId, term) {
    close()
    app.go({ name: 'chat', id: convId, tab: 'chat' })
    app.setFocus({ messageId, term, at: Date.now() })
  }

  const ambienceOn = !!(conversation.ambience ?? app.settings.ambience === 'auto')
  const cameoHere = conversation.cameo && members.some((m) => m.id === conversation.cameo.id)
  // The ⋮ menu, folded into groups so it stays short: what you do most sits on top.
  const groups = open
    ? [
        {
          id: 'story',
          icon: '🎬',
          label: 'Story',
          hint: 'Scenarios, twists, time skips…',
          items: [
            item('🎬', 'New scenario', () => setWin('scenario'), { testId: 'menu-scenario' }),
            app.settings.storyChoices !== false && item('🔀', 'What now?', () => app.askChoices(convId), { testId: 'menu-what-now' }),
            item('🌀', 'Plot twist', () => setWin('twist'), { testId: 'menu-plot-twist' }),
            item('⏩', 'Time skip', () => setWin('skip'), { testId: 'menu-time-skip' }),
            item('🎯', conversation.goal ? `Goal · ${conversation.goal.done ? 'done' : `${conversation.goal.progress}%`}` : 'Story goal', () => setWin('goal'), { testId: 'menu-goal' }),
            item('🗺️', 'Story map', () => setWin('map'), { testId: 'menu-map' }),
            item('📜', 'Narrator', () => app.toggleNarrator(convId), { state: !!conversation.narrator, testId: 'menu-narrator' }),
            cameoHere
              ? item('👋', 'Send them off', () => app.sendOff(convId), { testId: 'menu-send-off' })
              : item('🚪', 'Bring someone in', () => setWin('bring-in'), { testId: 'menu-bring-in' }),
            item('🎭', persona ? `You as ${persona.name}` : 'You as…', () => setWin('persona'), { testId: 'menu-persona' }),
            item('📚', 'World book', () => setWin('world-book'), { testId: 'menu-world-book' }),
          ],
        },
        {
          id: 'together',
          icon: '🎲',
          label: 'Together',
          hint: 'Games, dates, polls, lists…',
          items: [
            item('🎲', 'Play a game', () => setWin('games'), { testId: 'menu-games' }),
            !(single && isMinorCharacter(single)) && item('💘', conversation.activeDate ? 'On a date…' : 'Plan a date', () => setWin('date'), { testId: 'menu-date' }),
            single && !isRealPerson(single) && app.settings.photos !== false && item('📸', 'Photo of us', () => app.askTogether(convId), { testId: 'menu-together' }),
            item('📊', 'Poll', () => setWin('poll'), { testId: 'menu-poll' }),
            item('📝', 'Shared lists', () => setWin('lists'), { testId: 'menu-lists' }),
            item('⏳', 'Countdowns', () => setWin('countdowns'), { testId: 'menu-countdowns' }),
            single && !single.blocked && item('⏰', 'Wake-up call', () => setWin('wake'), { testId: 'menu-wake-call' }),
            single && !single.blocked && app.settings.news !== false && item('📰', "What's happening", () => app.bringUpNews(convId, single.id), { testId: 'menu-news' }),
          ],
        },
        single && {
          id: 'life',
          icon: '📔',
          label: `${single.name.split(' ')[0]}'s life`,
          hint: 'Diary, mood calendar, Wrapped',
          items: [
            item('📔', 'Their diary', () => setWin('diary'), { testId: 'menu-diary' }),
            item('📅', 'Mood calendar', () => setWin('moods'), { testId: 'menu-moods' }),
            item('🎁', 'Wrapped', () => setWin('wrapped'), { testId: 'menu-wrapped' }),
          ],
        },
        {
          id: 'look',
          icon: '🎨',
          label: 'Look & sound',
          hint: 'Theme, wallpaper, sounds…',
          items: [
            item('🎨', 'Chat theme', () => setWin('theme'), { testId: 'menu-theme' }),
            item('🖼️', 'Wallpaper', () => setWin('wallpaper'), { testId: 'menu-wallpaper' }),
            item('🎨', 'Imagine chat', () => app.imagineChat(convId), { testId: 'menu-imagine-chat' }),
            item('✨', 'Smart Imagine', () => app.smartImagineChat(convId), { testId: 'menu-smart-imagine-chat' }),
            single && !isRealPerson(single) && isClearlyAdult(single) && item('🔞', 'Generate image (18+)', () => setWin('gen-image'), { testId: 'menu-gen-image' }),
            item('🔊', 'Read replies aloud', () => app.updateSettings({ ttsEnabled: !app.settings.ttsEnabled }), { state: app.settings.ttsEnabled, testId: 'menu-read-aloud' }),
            members.length === 1 && item('🎧', 'Hands-free', app.toggleVoiceSession, { state: !!app.voiceSession, testId: 'menu-handsfree' }),
            (app.settings.ambience ?? 'menu') !== 'off' &&
              item('🌧️', 'Ambient sound', () => app.patchConversation(convId, { ambience: !ambienceOn }), { state: ambienceOn, testId: 'menu-ambience' }),
          ],
        },
        {
          id: 'replies',
          icon: '🤖',
          label: 'How they reply',
          hint: 'Texting pace, banter, memory…',
          items: [
            item('📱', 'Simulated texting', () => app.setSimulatedTexting(!app.settings.simulatedTexting), { state: !!app.settings.simulatedTexting, testId: 'menu-simulated' }),
            item('💬', 'Auto banter', () => app.updateSettings({ autoBanter: !app.settings.autoBanter }), { state: app.settings.autoBanter, testId: 'menu-banter' }),
            item('🧮', 'Memory budget', () => setWin('budget'), { testId: 'menu-budget' }),
          ],
        },
        {
          id: 'details',
          icon: '👥',
          label: 'Chat details',
          hint: members.length > 1 ? 'People, rename, export…' : 'Rename, export, block…',
          items: [
            item('👥', members.length > 1 ? 'Add or remove people' : 'Add people', () => setWin('people'), { testId: 'open-people' }),
            item('✏️', 'Rename', () => setWin('rename'), { testId: 'menu-rename' }),
            item('📤', 'Export chat', () => setWin('export'), { testId: 'menu-export' }),
            conversation.unsubscribed
              ? item('🔔', 'Resubscribe', () => app.send(convId, 'START'), { testId: 'menu-unsubscribe' })
              : item('🔕', 'Unsubscribe', () => app.unsubscribe(convId), { testId: 'menu-unsubscribe' }),
            single
              ? item('⛔', single.blocked ? `Unblock ${single.name.split(' ')[0]}` : `Block ${single.name.split(' ')[0]}`, () => (single.blocked ? app.toggleBlock(single.id) : setWin('block')), { testId: 'menu-block' })
              : item('⛔', 'Block…', () => setWin('block-group'), { testId: 'menu-block' }),
            item('🧹', 'Clear chat', () => setWin('clear'), { testId: 'clear-chat' }),
          ],
        },
      ]
        .filter(Boolean)
        .map((g) => ({ ...g, items: g.items.filter(Boolean) }))
    : []
  const pinnedCount = open ? messages.filter((m) => m.pinned).length : 0
  const starredCount = open ? messages.filter((m) => m.starred).length : 0

  return (
    <>
      <button
        ref={btn}
        className="icon-btn"
        aria-label="More"
        data-testid="chat-menu-button"
        onClick={() => {
          const r = btn.current.getBoundingClientRect()
          setOpen({ x: r.right - 130, y: r.bottom - 4 })
        }}
      >
        <IconMore />
      </button>
      {open && (
        <PointMenu x={open.x} y={open.y} width={268} onClose={() => setOpen(null)} className="chat-menu">
          <div data-testid="chat-menu">
            <div className="cm-quick">
              {tile('🔍', 'Search', () => setWin('search'), 'menu-search')}
              {tile('📌', 'Pinned', () => setWin('pinned'), 'menu-pinned', pinnedCount)}
              {tile('⭐', 'Starred', () => setWin('starred'), 'menu-starred', starredCount)}
              {tile('🧠', 'Memory', () => setWin('memory'), 'menu-memory')}
            </div>
            {groups.map((g) => {
              const on = group === g.id
              return (
                <div key={g.id} className={`cm-group ${on ? 'open' : ''}`}>
                  <button
                    type="button"
                    className="cm-group-head"
                    aria-expanded={on}
                    data-testid={`menu-group-${g.id}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleGroup(g.id)
                    }}
                  >
                    <span>{g.icon}</span>
                    <span className="cm-group-text">
                      <b>{g.label}</b>
                      {!on && <small>{g.hint}</small>}
                    </span>
                    <b className="chev">{on ? '▾' : '▸'}</b>
                  </button>
                  {on && <div className="cm-items">{g.items}</div>}
                </div>
              )
            })}
            <div className="menu-sep" />
            {item('🗄️', 'Archive', () => app.archiveConversation(convId), { testId: 'menu-archive' })}
            {item('🗑️', 'Delete chat', () => setWin('trash'), { testId: 'menu-trash', className: 'danger-text' })}
            <div className="menu-sep" />
            {item('⚙️', 'Settings', () => app.go({ name: 'settings' }), { testId: 'menu-settings' })}
          </div>
        </PointMenu>
      )}

      {win === 'memory' && <MemoryWindow conversation={conversation} members={members} onClose={close} />}
      {win === 'budget' && <MemoryBudgetWindow conversation={conversation} members={members} onClose={close} />}
      {win === 'persona' && <PersonaWindow conversation={conversation} onClose={close} />}
      {win === 'scenario' && <ScenarioWindow conversation={conversation} onClose={close} />}
      {win === 'date' && <DateWindow conversation={conversation} members={members} onClose={close} />}
      {win === 'games' && <GamesWindow conversation={conversation} members={members} onClose={close} />}
      {win === 'map' && <StoryMapWindow conversation={conversation} onClose={close} />}
      {win === 'skip' && <TimeSkipWindow conversation={conversation} onClose={close} />}
      {win === 'twist' && <PlotTwistWindow conversation={conversation} onClose={close} />}
      {win === 'countdowns' && <CountdownWindow conversation={conversation} onClose={close} />}
      {win === 'goal' && <GoalWindow conversation={conversation} onClose={close} />}
      {win === 'lists' && <ListsWindow conversation={conversation} members={members} onClose={close} />}
      {win === 'bring-in' && <BringInWindow conversation={conversation} onClose={close} />}
      {win === 'poll' && <PollWindow conversation={conversation} onClose={close} />}
      {win === 'world-book' && <WorldBookWindow onClose={close} />}
      {win === 'wake' && single && <WakeCallsWindow characterId={single.id} onClose={close} />}
      {win === 'wrapped' && single && <WrappedWindow characterId={single.id} onClose={close} />}
      {win === 'diary' && single && <DiaryWindow character={single} onClose={close} />}
      {win === 'moods' && single && <MoodWindow character={single} onClose={close} />}
      {win === 'export' && <ExportWindow conversation={conversation} title={title} members={members} messages={messages} onClose={close} />}
      {win === 'people' && <PeopleWindow conversation={conversation} members={members} onClose={close} />}
      {win === 'pinned' && <MessageListWindow kind="pinned" messages={messages} onJump={jump} onClose={close} />}
      {win === 'starred' && <MessageListWindow kind="starred" messages={messages} onJump={jump} onClose={close} />}
      {win === 'search' && <SearchWindow messages={messages} onJump={jump} onClose={close} />}
      {win === 'theme' && <ThemeWindow conversation={conversation} onClose={close} />}
      {win === 'wallpaper' && <WallpaperWindow conversation={conversation} onClose={close} />}
      {win === 'trash' && (
        <Confirm
          title="Delete conversation"
          text="Are you sure you wanna delete this conversation? This can't be undone."
          confirmLabel="Delete"
          danger
          onCancel={close}
          onConfirm={() => {
            close()
            app.trashConversation(convId)
          }}
        />
      )}
      {win === 'block' && single && (
        <Confirm
          title={`Block ${single.name}?`}
          text={`${single.name} won't be able to text you or reply in any chat until you unblock them.`}
          confirmLabel="Block"
          danger
          onCancel={close}
          onConfirm={() => {
            close()
            app.toggleBlock(single.id)
          }}
        />
      )}
      {win === 'block-group' && (
        <Floating title="Block" onClose={close}>
          <div className="people-rows">
            {members.map((c) => (
              <div key={c.id} className="person-row">
                <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={36} />
                <span className="grow">{c.name}</span>
                <button type="button" className={`link ${c.blocked ? '' : 'danger-text'}`} onClick={() => app.toggleBlock(c.id)}>
                  {c.blocked ? 'Unblock' : 'Block'}
                </button>
              </div>
            ))}
          </div>
        </Floating>
      )}
      {win === 'gen-image' && single && <GenerateImageWindow character={single} convId={convId} onClose={close} />}
      {win === 'rename' && (
        <PromptDialog
          title="Rename"
          label="Conversation name"
          initial={conversation.title || title}
          onCancel={close}
          onSubmit={(v) => {
            close()
            app.renameConversation(convId, v.trim())
          }}
        />
      )}
      {win === 'clear' && (
        <Confirm
          title="Clear this chat?"
          text="Messages will be deleted. The people and the name stay."
          confirmLabel="Clear chat"
          danger
          onCancel={close}
          onConfirm={() => {
            close()
            app.clearChat(convId)
          }}
        />
      )}
    </>
  )
}

function ExportWindow({ conversation, title, members, messages, onClose }) {
  const app = useApp()
  const [working, setWorking] = useState('')
  const [sensory, setSensory] = useState(true)
  const [recap, setRecap] = useState(null)
  if (recap) return <RecapWindow conversation={conversation} kind={recap} onClose={onClose} />
  async function run(format) {
    setWorking(format)
    try {
      await exportChat(format, {
        title,
        conversation,
        members,
        messages: messages.filter((m) => m.sender !== 'sensory'),
        characters: app.characters,
        userName: app.settings.displayName || 'You',
        includeSensory: sensory,
        images: app.images.filter((i) => i.conversationId === conversation.id),
      })
      if (format === 'epub') app.noteEvent?.('book')
      app.showToast(format === 'epub' ? 'Book ready: open it in Apple Books, Google Play Books or any e-reader.' : `Exported ${format.toUpperCase()}`, format === 'epub' ? 4000 : undefined)
      onClose()
    } catch (err) {
      app.setNotice(`Export failed: ${err instanceof Error ? err.message : err}`)
    } finally {
      setWorking('')
    }
  }
  return (
    <Floating title="Export chat" onClose={onClose} testId="export-window">
      <p className="float-text">Choose a format. The file downloads to your device.</p>
      <div className="format-grid">
        {[
          ['txt', '📄', 'Plain text'],
          ['xml', '🧾', 'XML'],
          ['html', '🌐', 'Web page'],
          ['pdf', '📕', 'PDF'],
          ['epub', '📚', 'Illustrated book'],
        ].map(([f, icon, label]) => (
          <button key={f} type="button" className="format" disabled={!!working} onClick={() => run(f)} data-testid={`export-${f}`}>
            <span className="big">{icon}</span>
            <b>{f.toUpperCase()}</b>
            <small>{working === f ? 'Working…' : label}</small>
          </button>
        ))}
      </div>
      <label className="checkline">
        <input type="checkbox" checked={sensory} onChange={(e) => setSensory(e.target.checked)} /> Include sensory notes
      </label>
      <h4 className="float-sub">Make something from it</h4>
      <div className="format-grid">
        <button type="button" className="format" disabled={!!working} onClick={() => setRecap('audio')} data-testid="export-audio-drama">
          <span className="big">🎧</span>
          <b>Audio drama</b>
          <small>Voices + narrator</small>
        </button>
        <button type="button" className="format" disabled={!!working} onClick={() => setRecap('video')} data-testid="export-video-recap">
          <span className="big">🎬</span>
          <b>Video recap</b>
          <small>Photos + best lines</small>
        </button>
      </div>
    </Floating>
  )
}

function PeopleWindow({ conversation, members, onClose }) {
  const app = useApp()
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState([])
  const [query, setQuery] = useState('')
  const [confirm, setConfirm] = useState(null)
  const [wand, setWand] = useState(null)
  const candidates = app.characters
    .filter((c) => !conversation.characterIds.includes(c.id))
    .filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name))
  return (
    <Floating
      title={adding ? 'Add people' : 'People'}
      onClose={onClose}
      testId="people-sheet"
      footer={
        adding ? (
          <>
            <button type="button" className="btn" onClick={() => setAdding(false)}>
              Back
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!picked.length}
              onClick={() => {
                app.addCharacters(conversation.id, picked)
                setPicked([])
                setAdding(false)
              }}
            >
              Add {picked.length ? `(${picked.length})` : ''}
            </button>
          </>
        ) : (
          <button type="button" className="btn primary wide" data-testid="add-people" onClick={() => setAdding(true)}>
            ＋ Add people
          </button>
        )
      }
    >
      {adding ? (
        <>
          <input className="float-input" placeholder="Search contacts" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="pick-list">
            {candidates.map((c) => (
              <label key={c.id} className={picked.includes(c.id) ? 'on' : ''}>
                <input
                  type="checkbox"
                  checked={picked.includes(c.id)}
                  onChange={() => setPicked((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]))}
                />
                <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={32} />
                <span>
                  {c.favorite ? '★ ' : ''}
                  {c.name}
                </span>
              </label>
            ))}
          </div>
        </>
      ) : (
        <div className="people-rows">
          {members.map((c) => (
            <div key={c.id} className="person-row">
              <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={36} />
              <span className="grow">
                {c.name}
                {c.blocked ? ' (blocked)' : ''}
              </span>
              <button
                type="button"
                className="wand-btn"
                aria-label={`Write ${c.name} out of the story`}
                title="Remove with a story event"
                disabled={members.length < 2}
                data-testid={`wand-${c.id}`}
                onClick={() => setWand(c)}
              >
                🪄
              </button>
              <button
                type="button"
                className="link danger-text"
                data-testid={`remove-${c.id}`}
                disabled={members.length < 2}
                onClick={() => setConfirm(c)}
              >
                Remove
              </button>
            </div>
          ))}
          {members.length < 2 && <p className="float-hint">At least one character stays in the chat.</p>}
          <p className="float-hint">🪄 plays out a story event over a few messages that takes the person out of the scene.</p>
          <JokesSection conversation={conversation} />
        </div>
      )}
      {confirm && (
        <Confirm
          title={`Remove ${confirm.name}?`}
          text="They stop replying in this chat. You can add them again."
          confirmLabel="Remove"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const id = confirm.id
            setConfirm(null)
            app.removeParticipant(conversation.id, id)
          }}
        />
      )}
      {wand && (
        <PromptDialog
          title={`Write ${wand.name} out`}
          label="What happens to them? Leave empty and the story decides."
          placeholder="e.g. a dragon swoops in and carries them off"
          multiline
          confirmLabel="🪄 Make it happen"
          onCancel={() => setWand(null)}
          onSubmit={(idea) => {
            const id = wand.id
            setWand(null)
            onClose()
            app.orchestrateRemoval(conversation.id, id, idea)
          }}
        />
      )}
    </Floating>
  )
}

function speakerName(app, m) {
  return m.sender === 'user' ? app.settings.displayName || 'You' : app.characters.find((c) => c.id === m.characterId)?.name ?? 'Someone'
}

function MessageListWindow({ kind, messages, onJump, onClose }) {
  const app = useApp()
  const pinned = kind === 'pinned'
  const list = messages
    .filter((m) => (pinned ? m.pinned : m.starred))
    .sort((a, b) => (pinned ? (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0) : (b.starredAt ?? 0) - (a.starredAt ?? 0)))
  return (
    <Floating title={pinned ? 'Pinned messages' : 'Starred'} onClose={onClose} testId={`${kind}-window`}>
      {pinned && <p className="float-hint">Pinned messages are fed into every reply so they are never forgotten. Up to 5 per person.</p>}
      {list.length === 0 && <p className="float-text">{pinned ? 'Nothing pinned yet. Long-press a message and choose Pin.' : 'Nothing starred yet. Long-press a message and choose Star.'}</p>}
      <div className="msg-list">
        {list.map((m) => (
          <div key={m.id} className="msg-item">
            <button type="button" className="msg-item-main" onClick={() => onJump(m.id)}>
              <b>{speakerName(app, m)}</b>
              <span>{snippet(messageText(m), '', 160)}</span>
              <small>{new Date(m.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>
            </button>
            <div className="msg-item-actions">
              <button type="button" className="link" onClick={() => onJump(m.id)}>
                Jump to
              </button>
              <button type="button" className="link danger-text" onClick={() => (pinned ? app.togglePin(m.id) : app.toggleStar(m.id))}>
                Remove
              </button>
            </div>
          </div>
        ))}
      </div>
    </Floating>
  )
}

function SearchWindow({ messages, onJump, onClose }) {
  const app = useApp()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const results = useMemo(
    () =>
      q
        ? messages.filter((m) => {
            const all = [messageText(m), m.forward?.text ?? '', ...(m.sensory ?? []).map((s) => (s.versions ? s.versions.map((v) => v.text).join(' ') : s.text))].join(' ')
            return all.toLowerCase().includes(q)
          })
        : [],
    [messages, q],
  )
  return (
    <Floating title="Search" onClose={onClose} testId="search-window">
      <input
        className="float-input"
        autoFocus
        placeholder="Search this chat"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        data-testid="search-input"
      />
      {q && <p className="float-hint">{results.length} {results.length === 1 ? 'match' : 'matches'}</p>}
      <div className="msg-list">
        {results.map((m) => (
          <button key={m.id} type="button" className="msg-item-main boxed" onClick={() => onJump(m.id, query.trim())}>
            <b>{speakerName(app, m)}</b>
            <span>{highlighted(snippet(messageText(m) || m.forward?.text || '', query.trim(), 160), query.trim())}</span>
            <small>{new Date(m.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>
          </button>
        ))}
      </div>
    </Floating>
  )
}

function highlighted(text, term) {
  if (!term) return text
  const i = text.toLowerCase().indexOf(term.toLowerCase())
  if (i < 0) return text
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  )
}

function ThemeWindow({ conversation, onClose }) {
  const app = useApp()
  const current = themeById(conversation.theme).id
  return (
    <Floating title="Chat theme" onClose={onClose} testId="theme-window">
      <div className="theme-grid">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`theme-swatch ${current === t.id ? 'on' : ''}`}
            onClick={() => app.setTheme(conversation.id, t.id)}
            data-testid={`theme-${t.id}`}
          >
            <span className="swatch" style={{ background: t.vars['--sheet-bg'] ?? '#fff' }}>
              <i style={{ background: t.vars['--incoming'] ?? '#f0f0f2' }} />
              <i className="out" style={{ background: t.vars['--outgoing'] ?? '#d3e3fd' }} />
            </span>
            {t.name}
          </button>
        ))}
      </div>
    </Floating>
  )
}

// "Generate image": a picture of this character made by an adult-content
// service (Venice or your own Stable Diffusion), shown in the chat. What goes
// in is checked first: adults only, fictional characters only.
function GenerateImageWindow({ character, convId, onClose }) {
  const app = useApp()
  const [look, setLook] = useState(() => lookText(character))
  const [ask, setAsk] = useState('')
  const [shape, setShape] = useState('portrait')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = adultImagesReady(app.settings)
  const problem = adultGenerationProblem({ prompt: `${look} ${ask}`, character, look })
  async function go() {
    setBusy(true)
    setError('')
    try {
      await app.generateCharacterImage(convId, { look, ask, shape })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make the picture.')
      setBusy(false)
    }
  }
  return (
    <Floating
      title={`Generate image of ${character.name.split(' ')[0]}`}
      onClose={onClose}
      testId="gen-image"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={busy || !ready || !!problem} data-testid="gen-image-go" onClick={go}>
            {busy ? 'Making it…' : '🎨 Generate'}
          </button>
        </>
      }
    >
      <div className="float-form">
        {!ready && <p className="hint">Not set up yet. In Settings → Images → Adult pictures, confirm you are 18 or older, then add a Venice key (or the address of your own Stable Diffusion).</p>}
        <p className="hint">Adults only: fictional adult characters. Prompts that mention a minor or anything childlike are refused. It is made only by Venice or your own Stable Diffusion, never by the other picture services.</p>
        <label className="float-label">How {character.name.split(' ')[0]} looks (saved for next time; include their adult age)</label>
        <textarea rows={4} value={look} onChange={(e) => setLook(e.target.value)} data-testid="gen-image-look" />
        <label className="float-label">What should the picture show?</label>
        <textarea rows={3} value={ask} placeholder="e.g. in the doorway, smirking, towel over one shoulder" onChange={(e) => setAsk(e.target.value)} data-testid="gen-image-ask" />
        <label className="float-label">Shape</label>
        <select value={shape} onChange={(e) => setShape(e.target.value)}>
          <option value="portrait">Portrait</option>
          <option value="square">Square</option>
          <option value="landscape">Landscape</option>
        </select>
        {problem && <p className="hint danger-text">Can’t use this: {problem}.</p>}
        {error && <p className="hint danger-text">{error}</p>}
      </div>
    </Floating>
  )
}
