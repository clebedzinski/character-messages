import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { Avatar, IconBack, IconVoice, conversationTitle, formatDayStamp, messageText } from '../main.js'
import { Composer } from './Composer.jsx'
import { MessageBubble } from './MessageBubble.jsx'
import { ChatMenu } from './ChatMenu.jsx'
import { Histories } from './Histories.jsx'
import { Storybook } from './Storybook.jsx'
import { themeById } from '../themes.js'
import { isDark } from '../appearance.js'
import { buzz } from '../haptics.js'
import { GameOverlay } from '../games/GameOverlay.jsx'
import { BondRing } from './ContactCard.jsx'
import { StoryLine, ChapterDivider, RecapCard } from './StoryLines.jsx'
import { DateBar } from './StoryWindows.jsx'
import { ChatGamePanel } from './ChatGames.jsx'
import { LivingPhoto } from './LivingPhoto.jsx'
import { takeOff, useLanding } from '../flyin.js'
import { WallpaperLayer } from './ArtWindows.jsx'
import { AMBIENCES, sceneOfChat, startAmbience, stopAmbience, setAmbienceVolume } from '../ambience.js'
import { CountdownPill, CountdownWindow } from './WorldWindows.jsx'
import { ChoiceCards, GoalPill, GoalWindow } from './StoryTools.jsx'
import { CameoPill } from './Cast.jsx'
import { groupColor } from '../cast.js'
import { timeIn, zoneOf, zoneOffset } from '../schedule.js'
import { cachedWeather, usesFahrenheit } from '../weather.js'
import { useTint, tintVars } from '../tint.js'

function IconPhone() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1L6.6 10.8Z" />
    </svg>
  )
}
function IconVideo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4Z" />
    </svg>
  )
}

export function ChatScreen({ id, tab }) {
  const app = useApp()
  const conv = app.conversations.find((c) => c.id === id)
  const members = (conv?.characterIds ?? []).map((cid) => app.characters.find((c) => c.id === cid)).filter(Boolean)
  // A one-on-one chat in the plain theme takes on their colors.
  const tinted = members.length === 1 && (!conv?.theme || conv.theme === 'default') && app.settings.chatColors !== false
  const tint = useTint(members[0], app.profilePictureOf, tinted)
  const names = members.map((c) => c?.name ?? 'Someone')
  const title = conversationTitle(conv?.title ?? '', names)
  useLanding(conv && members.length ? conv.id : null)
  const messages = app.messages.filter((m) => m.conversationId === id).sort((a, b) => a.createdAt - b.createdAt)
  const endRef = useRef(null)
  const sheetRef = useRef(null)
  const focusAt = useRef(0)
  const [flash, setFlash] = useState(null)
  const [highlight, setHighlight] = useState('')

  // Unread texts when you opened the chat: a "New messages" line marks where they start.
  const unreadMark = useRef(undefined)
  if (unreadMark.current === undefined && conv && messages.length) {
    const theirs = messages.filter((m) => m.sender === 'character')
    unreadMark.current = conv.unread > 0 ? theirs[Math.max(0, theirs.length - conv.unread)]?.id ?? null : null
  }
  const mountedAt = useRef(Date.now())
  const firstScroll = useRef(true)
  const lastCount = useRef(messages.length)
  const [away, setAway] = useState(false)
  const [newCount, setNewCount] = useState(0)
  const [countdowns, setCountdowns] = useState(false)
  const [goalOpen, setGoalOpen] = useState(false)
  const [, setWeatherIn] = useState(0)
  // Real weather for you and them, fetched ahead of the next reply; the header redraws when it lands.
  useEffect(() => {
    let alive = true
    if (conv) app.warmWeather(conv.id).then(() => alive && setWeatherIn((n) => n + 1))
    return () => {
      alive = false
    }
  }, [id, app.settings.weather, app.settings.tempUnit])

  // Ambient sound for where the story is: the newest scene card, or what was said lately.
  const ambientMode = app.settings.ambience ?? 'menu'
  const ambientOn = !!conv && ambientMode !== 'off' && (conv.ambience ?? ambientMode === 'auto')
  const sceneKey = ambientOn ? (sceneOfChat(messages)?.key ?? (conv.ambience ? 'room' : null)) : null
  const [ambientFresh, setAmbientFresh] = useState(false)
  useEffect(() => {
    if (!sceneKey || app.call) return stopAmbience()
    startAmbience(sceneKey, app.settings)
    setAmbientFresh(true)
    const t = window.setTimeout(() => setAmbientFresh(false), 5000)
    return () => window.clearTimeout(t)
  }, [sceneKey, !!app.call])
  useEffect(() => setAmbienceVolume(app.settings), [app.settings.ambienceVolume])
  useEffect(() => () => stopAmbience(), [])

  useEffect(() => {
    app.markRead(id)
    if (tab !== 'chat') {
      firstScroll.current = true
      return
    }
    if (Date.now() - focusAt.current < 2500) return
    const sheet = sheetRef.current
    const grew = messages.length > lastCount.current
    lastCount.current = messages.length
    if (firstScroll.current) {
      firstScroll.current = false
      const mark = sheet?.querySelector('.unread-divider')
      if (mark) mark.scrollIntoView({ block: 'start' })
      else endRef.current?.scrollIntoView({ block: 'end' })
      return
    }
    // Stay put if you scrolled up to read; count what arrives instead.
    const dist = sheet ? sheet.scrollHeight - sheet.scrollTop - sheet.clientHeight : 0
    const mineLast = messages[messages.length - 1]?.sender === 'user'
    if (grew && messages[messages.length - 1]?.sender === 'character') buzz('tap')
    if (dist < 280 || (grew && mineLast)) {
      endRef.current?.scrollIntoView({ block: 'end' })
      setNewCount(0)
    } else if (grew) setNewCount((n) => n + 1)
  }, [id, messages.length, app.typing, tab])

  function onSheetScroll(e) {
    const el = e.currentTarget
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight
    const far = dist > 420
    if (far !== away) setAway(far)
    if (dist < 80 && newCount) setNewCount(0)
  }
  function jumpToEnd() {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
    setNewCount(0)
  }

  // Drag the chat sideways to peek at each message's time.
  const reveal = useRef(null)
  function revealDown(e) {
    if (e.button > 0) return
    if (e.target.closest('.bubble.in, button, a, img, input, textarea, .sensory, .game-chip')) return
    reveal.current = { x: e.clientX, y: e.clientY, on: false }
  }
  function revealMove(e) {
    const r = reveal.current
    if (!r) return
    const dx = e.clientX - r.x
    const dy = e.clientY - r.y
    if (!r.on) {
      if (Math.abs(dy) > 12) return (reveal.current = null)
      if (dx < -14 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        r.on = true
        sheetRef.current?.classList.add('revealing')
      } else return
    }
    const px = Math.min(72, Math.max(0, -dx * 0.8))
    sheetRef.current?.style.setProperty('--reveal', `${px}px`)
    sheetRef.current?.style.setProperty('--reveal-o', String(Math.min(1, px / 56)))
  }
  function revealUp() {
    const r = reveal.current
    reveal.current = null
    if (!r?.on) return
    const el = sheetRef.current
    el?.classList.remove('revealing')
    el?.style.setProperty('--reveal', '0px')
    el?.style.setProperty('--reveal-o', '0')
  }

  useEffect(() => {
    const f = app.focus
    if (!f || tab !== 'chat') return
    focusAt.current = Date.now()
    const t = window.setTimeout(() => {
      const el = sheetRef.current?.querySelector(`[data-mid="${f.messageId}"]`)
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      setFlash(f.messageId)
      setHighlight(f.term ?? '')
      app.setFocus(null)
      window.setTimeout(() => setFlash(null), 1800)
      window.setTimeout(() => setHighlight(''), 6000)
    }, 60)
    return () => window.clearTimeout(t)
  }, [app.focus, tab])

  if (!conv)
    return (
      <div className="screen">
        <header className="topbar">
          <button className="icon-btn" aria-label="Back" onClick={app.back}>
            <IconBack />
          </button>
          <h1 className="title">Chat</h1>
        </header>
        <div className="empty">
          <p>This conversation is gone.</p>
        </div>
      </div>
    )

  const theme = themeById(conv.theme)
  const hasWallpaper = !!conv.wallpaper?.imageId && app.images.some((i) => i.id === conv.wallpaper.imageId && i.src)
  // The plain theme follows the app's dark mode; light chat themes keep their own light colours.
  const appDark = isDark(app.settings)
  const themeClass = theme.dark || (appDark && theme.id === 'default') ? 'dark-theme' : appDark ? 'light-theme' : ''
  const lastUserId = [...messages].reverse().find((m) => m.sender === 'user')?.id
  const blocked = members.length > 0 && members.every((c) => c.blocked)
  const groups = !!app.settings.bubbleGroups
  const animate = app.settings.animations !== false
  const sub = conv.characterIds.length > 1 ? `Texting with ${title} (RCS)` : `Texting with ${title} (SMS/MMS)`
  const chapterAt = new Map((conv.chapters ?? []).map((ch) => [ch.startId, ch]))

  return (
    <div className={`screen chat-screen theme-${theme.id} ${themeClass} ${hasWallpaper && tab === 'chat' ? 'has-wallpaper' : ''}`} style={tint ? tintVars(tint, appDark) : theme.vars} data-tint={tint ? tint[0] : undefined} data-testid="chat-screen">
      <header className="topbar chat-top">
        <button
          className="icon-btn"
          aria-label="Back"
          onClick={(e) => {
            takeOff(conv.id, e.currentTarget.parentElement.querySelector('[data-fly]'), app.settings.animations !== false && tab === 'chat')
            app.back()
          }}
        >
          <IconBack />
        </button>
        {members[0] && (
          <BondRing
            bond={members.length === 1 && app.settings.relationships !== false ? app.bondOf(conv.id, members[0].id) : null}
            size={44}
            hidden={members.length !== 1 || app.settings.relationships === false}
          >
            <span className="fly-spot" data-fly={conv.id}>
              <LivingPhoto character={members[0]} press="view" testId="chat-avatar" size={36} />
            </span>
          </BondRing>
        )}
        <div className="who">
          <button
            type="button"
            className="who-name"
            data-testid="chat-who"
            onClick={() => members.length === 1 && members[0] && app.go({ name: 'contact', id: members[0].id })}
          >
            <strong>{title}</strong>
          </button>
          <StatusLine conv={conv} members={members} />
        </div>
        {members.length === 1 ? (
          <>
            <button className="icon-btn" aria-label="Video call" title="Video call" onClick={() => app.startCall(conv.id, { video: true })} data-testid="video-call-button">
              <IconVideo />
            </button>
            <button className="icon-btn" aria-label="Call" title="Call" onClick={() => app.startCall(conv.id)} data-testid="call-button">
              <IconPhone />
            </button>
          </>
        ) : (
          <button className={`icon-btn ${app.voiceSession ? 'on' : ''}`} aria-label="Voice session" onClick={app.toggleVoiceSession}>
            <IconVoice />
          </button>
        )}
        <ChatMenu conversation={conv} members={members} messages={messages} />
      </header>
      <div className="tabs">
        <button className={tab === 'chat' ? 'on' : ''} onClick={() => app.go({ name: 'chat', id, tab: 'chat' })}>
          Chat
        </button>
        <button className={tab === 'histories' ? 'on' : ''} data-testid="tab-histories" onClick={() => app.go({ name: 'chat', id, tab: 'histories' })}>
          Histories
        </button>
        <button className={tab === 'story' ? 'on' : ''} onClick={() => app.go({ name: 'chat', id, tab: 'story' })}>
          Storybook
        </button>
      </div>
      {tab === 'story' ? (
        <Storybook id={id} conv={conv} names={names} messages={messages} />
      ) : tab === 'histories' ? (
        <Histories conversation={conv} members={members} />
      ) : (
        <>
          <div className="sheet-wrap">
            <WallpaperLayer conv={conv} />
            <div className="pill-row">
              <CountdownPill conversation={conv} onOpen={() => setCountdowns(true)} />
              <GoalPill conversation={conv} onOpen={() => setGoalOpen(true)} />
              <CameoPill conversation={conv} />
            </div>
            {sceneKey && !app.call && (
              <div className={`ambience-pill ${ambientFresh ? 'fresh' : ''}`} data-testid="ambience-pill" data-scene={sceneKey}>
                <span className="bars" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                {AMBIENCES[sceneKey]?.icon}
                {ambientFresh && <span>{AMBIENCES[sceneKey]?.label}</span>}
                <button type="button" aria-label="Turn off ambient sound" onClick={() => app.patchConversation(conv.id, { ambience: false })} data-testid="ambience-off">
                  ✕
                </button>
              </div>
            )}
            <div
              className={`sheet ${app.settings.bubbleGroups ? 'grouped' : ''}`}
              ref={sheetRef}
              onScroll={onSheetScroll}
              onPointerDown={revealDown}
              onPointerMove={revealMove}
              onPointerUp={revealUp}
              onPointerCancel={revealUp}
              data-testid="sheet"
            >
              {messages[0] && <div className="day">{formatDayStamp(messages[0].createdAt)}</div>}
              <div className="sub">{sub}</div>
              {messages.map((m, i) => {
                const prev = messages[i - 1]
                const next = messages[i + 1]
                const newDay = prev && new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString()
                const speaker = app.characters.find((c) => c.id === m.characterId)
                const pos = groups ? groupPos(prev, m, next) : 'single'
                const fresh = animate && m.createdAt >= mountedAt.current - 300 && Date.now() - m.createdAt < 2500
                const showAvatar = !groups || pos === 'last' || pos === 'single'
                return (
                  <div key={m.id}>
                    {chapterAt.has(m.id) && <ChapterDivider chapter={chapterAt.get(m.id)} />}
                    {newDay && <div className="day">{formatDayStamp(m.createdAt)}</div>}
                    {m.id === unreadMark.current && (
                      <div className="unread-divider" data-testid="unread-divider">
                        <span>New messages</span>
                      </div>
                    )}
                    {m.sender === 'system' ? (
                      <StoryLine m={m} />
                    ) : (
                      <div className={`msg-row ${m.sender === 'user' ? 'mine' : ''} grp-${pos} ${fresh ? 'fresh' : ''}`}>
                        {m.sender === 'character' &&
                          speaker &&
                          (showAvatar ? (
                            <Avatar
                              press="view"
                              testId="thread-avatar"
                              id={speaker.id}
                              name={speaker.name}
                              description={speaker.description}
                              category={speaker.category}
                              gender={speaker.gender}
                              override={speaker.avatarOverride}
                              size={28}
                            />
                          ) : (
                            <span className="avatar-gap" />
                          ))}
                        <MessageBubble
                          receipt={m.id === lastUserId && (app.simulating(id) || conv.seen) ? receiptFor(conv, m) : null}
                          message={m}
                          mine={m.sender === 'user'}
                          speaker={speaker?.name}
                          showSpeaker={conv.characterIds.length > 1 && m.sender === 'character' && prev?.characterId !== m.characterId}
                          who={conv.characterIds.length > 1 && m.sender === 'character' && app.settings.groupColors !== false ? groupColor(conv, m.characterId) : null}
                          highlight={highlight}
                          flash={flash === m.id}
                        />
                        <span className="msg-time" aria-hidden>
                          {new Date(m.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                        </span>
                      </div>
                    )}
                  </div>
                )
              })}
              <RecapCard key={`recap-${id}`} conv={conv} messages={messages} />
              {app.typing?.convId === id && <TypingRow conv={conv} members={members} typing={app.typing} group={members.length > 1} />}
              {(conv.scheduled ?? []).map((item) => (
                <ScheduledRow key={item.id} convId={id} item={item} />
              ))}
              <div ref={endRef} />
            </div>
            {(away || newCount > 0) && (
              <button type="button" className={`jump-fab ${newCount ? 'has-new' : ''}`} onClick={jumpToEnd} data-testid="jump-fab" aria-label="Jump to newest">
                {newCount ? `${newCount} new message${newCount > 1 ? 's' : ''} ↓` : '↓'}
              </button>
            )}
          </div>
          {blocked ? (
            <div className="blocked-bar">
              <span>You blocked {names.join(', ')}.</span>
              <button type="button" className="text-action" onClick={() => members.forEach((c) => c.blocked && app.toggleBlock(c.id))}>
                Unblock
              </button>
            </div>
          ) : (
            <>
              <DateBar conversation={conv} />
              <ChatGamePanel conversation={conv} />
              <ChoiceCards conversation={conv} messages={messages} />
              {app.suggestions?.convId === id && <Suggestions convId={id} data={app.suggestions} />}
              <Composer conversationId={id} />
            </>
          )}
        </>
      )}
      {countdowns && <CountdownWindow conversation={conv} onClose={() => setCountdowns(false)} />}
      {goalOpen && <GoalWindow conversation={conv} onClose={() => setGoalOpen(false)} />}
      {(() => {
        const gm = app.activeGame && messages.find((m) => m.id === app.activeGame.messageId)
        if (!gm?.game) return null
        return (
          <GameOverlay
            key={gm.id}
            game={gm.game}
            character={app.characters.find((c) => c.id === gm.characterId)}
            settings={app.settings}
            onSkip={app.closeGame}
            onFinish={(r) => app.finishGame(gm.id, r)}
          />
        )
      })()}
    </div>
  )
}

// Where a message sits in a run from the same person (for grouped bubbles).
function sameRun(a, b) {
  if (!a || !b || a.sender === 'system' || b.sender === 'system') return false
  if (a.sender !== b.sender || a.characterId !== b.characterId) return false
  if (new Date(a.createdAt).toDateString() !== new Date(b.createdAt).toDateString()) return false
  return Math.abs(b.createdAt - a.createdAt) < 3 * 60_000
}
function groupPos(prev, m, next) {
  const before = sameRun(prev, m)
  const after = sameRun(m, next)
  return before && after ? 'mid' : before ? 'last' : after ? 'first' : 'single'
}

// Typing dots that move with the mood: quick when excited or angry, slow and
// hesitant when sad or sleepy. In group chats the name shows too.
const FAST = /[😍🥰😘🔥😂🤣😡🤬😤🤩😳😱💋😈🥵🎉]/u
const SLOW = /[😢😭😔😞😴🥱😪😩😕🫠😶]/u
function TypingRow({ conv, members, typing, group }) {
  const who = members.find((c) => c.name === typing.name) ?? members[0]
  const mood = conv?.mood ?? ''
  const speed = FAST.test(mood) ? 0.62 : SLOW.test(mood) ? 1.7 : 1.05
  return (
    <div className={`typing-row ${SLOW.test(mood) ? 'hesitant' : ''}`} data-testid="typing" style={{ '--dot-speed': `${speed}s` }}>
      {who && <Avatar id={who.id} name={who.name} description={who.description} category={who.category} gender={who.gender} override={who.avatarOverride} size={28} />}
      <div className="bubble in typing">
        <i />
        <i />
        <i />
      </div>
      {group && who && !typing.label && <span className="typing-name">{who.name.split(' ')[0]} is typing…</span>}
      {typing.label && (
        <span className="attempt-label" data-testid="attempt-label">
          {typing.label}
        </span>
      )}
    </div>
  )
}

function receiptFor(conv, m) {
  if (conv.readAt && conv.readAt >= m.createdAt)
    return `Read ${new Date(conv.readAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  return 'Delivered'
}

// Under the name: mood, whether you are texting or together, and what they
// are doing right now when simulated texting is on. Tap to switch.
function StatusLine({ conv, members }) {
  const app = useApp()
  const single = members.length === 1 ? members[0] : null
  const sim = app.settings.simulatedTexting
  // Private mode: replies come from the model on this device.
  const priv = app.settings.localOnly && app.settings.localModel ? ' · 🔒 on-device' : ''
  if (!single) return conv.mood || priv ? <small className="who-mood">{conv.mood} {conv.events}{priv}</small> : null
  const where = app.situationOf(conv.id, single.id)
  const a = sim && where === 'texting' ? app.availabilityOf(single.id) : null
  const until = a?.until ? ` until ${a.until.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''
  const p = where === 'texting' && app.settings.showPresence !== false ? app.presenceOf(single.id) : null
  const seen = p && !p.online && p.lastSeen ? `last seen ${lastSeenLabel(p.lastSeen)}` : ''
  const status = single.status?.text && Date.now() - (single.status.at ?? 0) < 8 * 3600_000 ? single.status.text : ''
  const tz = zoneOf(single)
  const theirTime = tz && Math.abs(zoneOffset(tz)) >= 60 ? `🕐 ${timeIn(tz)} there` : ''
  const wx = app.settings.weather && single.place ? cachedWeather(single.place, usesFahrenheit(app.settings)) : null
  const doing = [
    status ? `💭 ${status}` : '',
    p?.online ? '🟢 Online' : seen,
    a ? (a.state === 'asleep' ? `😴 asleep${until}` : a.state === 'free' ? (p?.online ? '' : '🟢 free') : `🕒 ${a.label}${until}`) : '',
    theirTime,
    wx ? `${wx.emoji} ${wx.temp}${wx.unit}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <button
      type="button"
      className="who-mood status-line"
      data-testid="status-line"
      title="Tap to switch between texting and in person"
      onClick={() => app.setSituation(conv.id, single.id, where === 'texting' ? 'in_person' : 'texting')}
    >
      {conv.mood ? `${conv.mood}${conv.events ? ` ${conv.events}` : ''} · ` : ''}
      {where === 'in_person' ? '🤝 together' : '💬 texting'}
      {doing ? ` · ${doing}` : ''}
      {priv}
    </button>
  )
}

function lastSeenLabel(t) {
  const d = new Date(t)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === new Date().toDateString()) return time
  const y = new Date()
  y.setDate(y.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return `yesterday ${time}`
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

// Smart replies above the message bar; tap one to put it in the box.
function Suggestions({ convId, data }) {
  // Nothing while they load, so the chat doesn't jump around.
  if (data.loading || !data.list?.length) return null
  return (
    <div className="suggestions" data-testid="suggestions">
      {data.list.map((s) => (
        <button
          key={s.key}
          type="button"
          className="suggestion"
          data-testid="suggestion"
          title={s.text}
          onClick={() => window.dispatchEvent(new CustomEvent('composer-fill', { detail: { convId, text: s.text } }))}
        >
          <span>{s.icon}</span> {s.text}
        </button>
      ))}
    </div>
  )
}

// A text waiting to go out at its scheduled time.
function ScheduledRow({ convId, item }) {
  const app = useApp()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(item.text)
  const when = new Date(item.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
  return (
    <div className="msg-row mine scheduled-row" data-testid="scheduled">
      <div className="bubble-wrap mine">
        <div className="bubble out scheduled">
          {editing ? (
            <textarea className="float-input" value={value} rows={3} onChange={(e) => setValue(e.target.value)} autoFocus />
          ) : (
            <p>{item.text}</p>
          )}
        </div>
        <div className="scheduled-meta">
          <span>🕒 {when}</span>
          {editing ? (
            <button
              type="button"
              onClick={() => {
                setEditing(false)
                if (value.trim()) app.editScheduled(convId, item.id, { text: value.trim() })
              }}
            >
              Save
            </button>
          ) : (
            <>
              <button type="button" data-testid="scheduled-send-now" onClick={() => app.sendScheduledNow(convId, item.id)}>
                Send now
              </button>
              <button type="button" onClick={() => setEditing(true)}>
                Edit
              </button>
              <button type="button" className="danger-text" data-testid="scheduled-delete" onClick={() => app.cancelScheduled(convId, item.id)}>
                Delete
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
