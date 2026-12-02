import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { Avatar, IconBack, IconVoice, conversationTitle, formatDayStamp, messageText } from '../main.js'
import { Composer } from './Composer.jsx'
import { MessageBubble } from './MessageBubble.jsx'
import { ChatMenu } from './ChatMenu.jsx'
import { Histories } from './Histories.jsx'
import { Storybook } from './Storybook.jsx'
import { themeById } from '../themes.js'
import { GameOverlay } from '../games/GameOverlay.jsx'

export function ChatScreen({ id, tab }) {
  const app = useApp()
  const conv = app.conversations.find((c) => c.id === id)
  const members = (conv?.characterIds ?? []).map((cid) => app.characters.find((c) => c.id === cid)).filter(Boolean)
  const names = members.map((c) => c?.name ?? 'Someone')
  const title = conversationTitle(conv?.title ?? '', names)
  const messages = app.messages.filter((m) => m.conversationId === id).sort((a, b) => a.createdAt - b.createdAt)
  const endRef = useRef(null)
  const sheetRef = useRef(null)
  const focusAt = useRef(0)
  const [flash, setFlash] = useState(null)
  const [highlight, setHighlight] = useState('')

  useEffect(() => {
    app.markRead(id)
    if (Date.now() - focusAt.current < 2500) return
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [id, messages.length, app.typing, tab])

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
  const lastUserId = [...messages].reverse().find((m) => m.sender === 'user')?.id
  const blocked = members.length > 0 && members.every((c) => c.blocked)
  const sub = conv.characterIds.length > 1 ? `Texting with ${title} (RCS)` : `Texting with ${title} (SMS/MMS)`

  return (
    <div className={`screen chat-screen theme-${theme.id} ${theme.dark ? 'dark-theme' : ''}`} style={theme.vars} data-testid="chat-screen">
      <header className="topbar chat-top">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        {members[0] && (
          <Avatar
            press="view"
            testId="chat-avatar"
            id={members[0].id}
            name={members[0].name}
            description={members[0].description}
            category={members[0].category}
            gender={members[0].gender}
            override={members[0].avatarOverride}
            size={40}
          />
        )}
        <div className="who">
          <button type="button" className="who-name" onClick={() => members.length === 1 && members[0] && app.go({ name: 'edit', id: members[0].id })}>
            <strong>{title}</strong>
          </button>
          <StatusLine conv={conv} members={members} />
        </div>
        <button className={`icon-btn ${app.voiceSession ? 'on' : ''}`} aria-label="Voice session" onClick={app.toggleVoiceSession}>
          <IconVoice />
        </button>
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
        <Storybook id={id} names={names} messages={messages} />
      ) : tab === 'histories' ? (
        <Histories conversation={conv} members={members} />
      ) : (
        <>
          <div className="sheet" ref={sheetRef}>
            {messages[0] && <div className="day">{formatDayStamp(messages[0].createdAt)}</div>}
            <div className="sub">{sub}</div>
            {messages.map((m, i) => {
              const prev = messages[i - 1]
              const newDay = prev && new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString()
              const speaker = app.characters.find((c) => c.id === m.characterId)
              return (
                <div key={m.id}>
                  {newDay && <div className="day">{formatDayStamp(m.createdAt)}</div>}
                  {m.sender === 'system' ? (
                    <div className="system-line" data-testid="system-line" data-mid={m.id}>
                      {messageText(m)}
                    </div>
                  ) : (
                    <div className={`msg-row ${m.sender === 'user' ? 'mine' : ''}`}>
                      {m.sender === 'character' && speaker && (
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
                      )}
                      <MessageBubble
                        receipt={m.id === lastUserId && app.simulating(id) ? receiptFor(conv, m) : null}
                        message={m}
                        mine={m.sender === 'user'}
                        speaker={speaker?.name}
                        showSpeaker={conv.characterIds.length > 1 && m.sender === 'character' && prev?.characterId !== m.characterId}
                        highlight={highlight}
                        flash={flash === m.id}
                      />
                    </div>
                  )}
                </div>
              )
            })}
            {app.typing?.convId === id && (
              <div className="typing-row" data-testid="typing">
                <div className="bubble in typing">
                  <i />
                  <i />
                  <i />
                </div>
                {app.typing.label && <span className="attempt-label" data-testid="attempt-label">{app.typing.label}</span>}
              </div>
            )}
            <div ref={endRef} />
          </div>
          {blocked ? (
            <div className="blocked-bar">
              <span>You blocked {names.join(', ')}.</span>
              <button type="button" className="text-action" onClick={() => members.forEach((c) => c.blocked && app.toggleBlock(c.id))}>
                Unblock
              </button>
            </div>
          ) : (
            <Composer conversationId={id} />
          )}
        </>
      )}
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
  if (!single) return conv.mood ? <small className="who-mood">{conv.mood} {conv.events}</small> : null
  const where = app.situationOf(conv.id, single.id)
  const a = sim && where === 'texting' ? app.availabilityOf(single.id) : null
  const until = a?.until ? ` until ${a.until.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''
  const doing = a ? (a.state === 'asleep' ? `😴 asleep${until}` : a.state === 'free' ? '🟢 free' : `🕒 ${a.label}${until}`) : ''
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
    </button>
  )
}
