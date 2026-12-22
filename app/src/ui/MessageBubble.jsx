import { useEffect, useMemo, useRef, useState } from 'react'
import { buzz } from '../haptics.js'
import { VoiceNote } from './VoiceNote.jsx'
import { DifferentShot } from './MediaWindows.jsx'
import { ComicMaker } from './ArtWindows.jsx'
import { useApp, SENSES } from '../store.js'
import { messageText, ViewableImage, stripHiddenTags, EMOJIS, Avatar, conversationTitle } from '../main.js'
import { Floating, Confirm, PromptDialog, PointMenu } from './Floating.jsx'
import { SensoryNote } from './SensoryNote.jsx'
import { EmojiPicker } from './EmojiPicker.jsx'
import { GAMES } from '../games/engine.js'
import { SongCard, LocationCard, GifView, Sticker, GiftCard } from './Cards.jsx'
import { EFFECTS, playEffect, jumboCount, jumboMotion } from '../effects.js'
import { useBackHandler } from '../backstack.js'
import { openReplyInfo, TeachDown } from './ReplyInfo.jsx'
import { LinkCard, ClueChip, ListChips } from './StoryTools.jsx'
import { OutfitPick } from './Lives.jsx'
import { PollCard } from './Cast.jsx'
import { MemeCard, DumpGrid, ClipView, DoodleView } from './Studio.jsx'
import { CompareModels } from './CompareModels.jsx'
import { PictureItems, pictureIn } from './ImageInfo.jsx'
import { claimPress, armReleaseGuard } from '../pressgate.js'
import { pictureAction } from '../gen.js'

// "Replied to their story": a small thumbnail of the story above your text.
function StoryReplyThumb({ reply, mine }) {
  const app = useApp()
  const img = reply.imageId ? app.images.find((i) => i.id === reply.imageId) : null
  const who = app.characters.find((c) => c.id === reply.characterId)?.name.split(' ')[0] ?? 'their'
  return (
    <div className="story-reply-thumb" data-testid="story-reply-thumb">
      {img?.src && <img src={img.src} alt="" />}
      <span>
        <small>{mine ? `You replied to ${who === 'their' ? 'their' : `${who}'s`} story` : 'Replied to your story'}</small>
        {reply.caption && <em>{reply.caption}</em>}
      </span>
    </div>
  )
}

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍', '🔥', '🌶️']

// Renders *actions* in italics and highlights a search term.
export function RichText({ text, highlight }) {
  const parts = useMemo(() => {
    const out = []
    const re = /\*([^*\n]+)\*/g
    let last = 0
    let m
    while ((m = re.exec(text))) {
      if (m.index > last) out.push({ t: text.slice(last, m.index) })
      out.push({ t: m[1], em: true })
      last = m.index + m[0].length
    }
    if (last < text.length) out.push({ t: text.slice(last) })
    return out
  }, [text])
  const mark = (t, key) => {
    const q = highlight?.trim()
    if (!q) return t
    const lower = t.toLowerCase()
    const needle = q.toLowerCase()
    const pieces = []
    let i = 0
    let at = lower.indexOf(needle)
    while (at !== -1) {
      pieces.push(t.slice(i, at))
      pieces.push(<mark key={`${key}-${at}`}>{t.slice(at, at + q.length)}</mark>)
      i = at + q.length
      at = lower.indexOf(needle, i)
    }
    pieces.push(t.slice(i))
    return pieces
  }
  return (
    <p>
      {parts.map((p, i) => (p.em ? <em key={i}>{mark(p.t, i)}</em> : <span key={i}>{mark(p.t, i)}</span>))}
    </p>
  )
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

export function MessageBubble({ message, mine, speaker, showSpeaker, highlight, flash, receipt, who }) {
  const app = useApp()
  const { settings, busy } = app
  const version = message.versions[message.versionIndex]
  const text = stripHiddenTags(version?.text ?? '')
  const isLast = message.versionIndex >= message.versions.length - 1
  const canSwipe = !mine && message.sender === 'character' && !message.unsent
  const gif = message.gif ?? version?.gif
  // A voice note shows a player instead of the words (they are a tap away).
  const voice = mine ? (message.voiceNote ? { status: 'ready', ...message.voiceNote } : null) : version?.voice && version.voice.status !== 'failed' ? version.voice : null
  // A text of only one to three emoji shows big, without a bubble.
  const jumbo = !voice && !message.image && !message.forward && !message.replyTo && !version?.photo && !gif && !message.sticker && !message.gift ? jumboCount(text) : 0
  // Stickers, GIFs and gifts stand on their own, without a bubble behind them.
  const bare = jumbo > 0 || (!text && !message.image && !message.forward && !message.replyTo && !version?.photo && (message.sticker || version?.sticker || gif || message.gift) && !version?.meme && !version?.dump && !version?.clip && !version?.doodle)
  const effect = message.effect ?? version?.effect
  const fresh = Date.now() - message.createdAt < 5000
  // Invisible ink: a shimmer until tapped, back again after a while.
  const [revealed, setRevealed] = useState(false)
  const inked = !!(message.hidden || version?.hidden) && !revealed && !message.unsent
  useEffect(() => {
    if (!revealed) return
    const t = window.setTimeout(() => setRevealed(false), 20000)
    return () => window.clearTimeout(t)
  }, [revealed])
  const [heart, setHeart] = useState(0)
  const lastTap = useRef({ at: 0, x: 0, y: 0 })

  const [drag, setDrag] = useState(0)
  const [anim, setAnim] = useState('')
  const [menu, setMenu] = useState(null)
  const [senseOpen, setSenseOpen] = useState(false)
  const [picOpen, setPicOpen] = useState(false)
  const bubbleRef = useRef(null)
  const [allEmoji, setAllEmoji] = useState(false)
  const [dialog, setDialog] = useState(null)
  const wrapRef = useRef(null)
  const g = useRef({ id: null, x: 0, y: 0, dx: 0, dy: 0, timer: 0, long: false, swiping: false })
  // ↑ in an empty message box (or a keyboard shortcut) edits your last text.
  useEffect(() => {
    const on = (e) => e.detail?.id === message.id && setDialog({ kind: 'edit' })
    window.addEventListener('edit-message', on)
    return () => window.removeEventListener('edit-message', on)
  }, [message.id])

  // pic: the AI picture in this bubble, if any (the one pressed comes first).
  function openMenu(x, y, target) {
    if (settings.vibrate !== false) buzz('menu')
    setSenseOpen(false)
    setAllEmoji(false)
    const pic = pictureIn(target, bubbleRef.current)
    setPicOpen(!!pic && !!target?.closest?.('img'))
    setMenu({ x, y, pic })
  }
  function closeMenu() {
    setMenu(null)
  }

  function finishSwipe(dx) {
    const dir = dx < 0 ? 'left' : 'right'
    if (dir === 'right' && message.versionIndex === 0) return setDrag(0)
    setDrag(0)
    buzz('swipe')
    setAnim(`out-${dir}`)
    window.setTimeout(() => {
      if (dir === 'left') app.swipeNext(message.id)
      else app.pageMessage(message.id, -1)
      setAnim(`in-${dir}`)
      requestAnimationFrame(() => requestAnimationFrame(() => setAnim('')))
    }, 150)
  }

  function onPointerDown(e) {
    if (e.button !== 0 || menu) return
    const s = g.current
    s.id = e.pointerId
    s.type = e.pointerType
    s.x = e.clientX
    s.y = e.clientY
    s.dx = 0
    s.dy = 0
    s.long = false
    s.swiping = false
    s.at = Date.now()
    window.clearTimeout(s.timer)
    s.target = e.target
    s.timer = window.setTimeout(() => {
      if (!claimPress(`bubble:${message.id}`)) return
      s.long = true
      armReleaseGuard(550)
      openMenu(s.x, s.y, s.target)
    }, Math.max(150, settings.longPressMs ?? 450))
  }
  function onPointerMove(e) {
    const s = g.current
    if (s.id !== e.pointerId) return
    s.dx = e.clientX - s.x
    s.dy = e.clientY - s.y
    if (Math.hypot(s.dx, s.dy) > 10) window.clearTimeout(s.timer)
    if (!canSwipe || s.long) return
    if (s.swiping || (Math.abs(s.dx) > 14 && Math.abs(s.dx) > Math.abs(s.dy) * 1.3)) {
      s.swiping = true
      setDrag(s.dx)
    }
  }
  function onPointerEnd(e) {
    const s = g.current
    if (s.id !== e.pointerId) return
    window.clearTimeout(s.timer)
    s.id = null
    if (s.swiping && Math.abs(s.dx) > 64) finishSwipe(s.dx)
    else setDrag(0)
    // Double-tap their bubble to ❤️ it.
    const tap = !s.swiping && !s.long && Math.hypot(s.dx, s.dy) < 10 && Date.now() - (s.at ?? 0) < 320
    if (tap && !mine && settings.doubleTapHeart !== false && !e.target.closest?.('button, a, img, input, textarea, .ink-cover, .voice-note')) {
      const t = lastTap.current
      if (Date.now() - t.at < 340 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 30) {
        lastTap.current = { at: 0, x: 0, y: 0 }
        if (message.reaction !== '❤️') app.setReaction(message.id, '❤️')
        buzz('tap')
        setHeart(Date.now())
        window.setTimeout(() => setHeart(0), 800)
      } else lastTap.current = { at: Date.now(), x: e.clientX, y: e.clientY }
    }
    s.swiping = false
  }

  useEffect(() => () => window.clearTimeout(g.current.timer), [])

  const act = (fn) => (e) => {
    e?.preventDefault?.()
    e?.stopPropagation?.()
    closeMenu()
    fn()
  }

  const transform =
    anim === 'out-left'
      ? 'translateX(-110%)'
      : anim === 'out-right'
        ? 'translateX(110%)'
        : anim === 'in-left'
          ? 'translateX(45%)'
          : anim === 'in-right'
            ? 'translateX(-45%)'
            : `translateX(${drag}px)`
  const transition = anim.startsWith('in-') || drag !== 0 ? 'none' : 'transform 0.15s ease, opacity 0.15s ease'
  const opacity = anim.startsWith('out') ? 0 : anim.startsWith('in') ? 0.2 : 1

  const busyLabels = Object.entries(busy)
    .filter(([k]) => k.endsWith(`:${message.id}`))
    .map(([, v]) => v)

  // Your most-used reactions first, then the classics; ＋ opens the full picker.
  const quick = [...new Set([...(settings.recentReactions ?? []), ...QUICK_REACTIONS])].slice(0, 7)
  const reactionBar = (at) => (
    <div
      className="reaction-bar"
      data-testid="reaction-bar"
      style={{
        top: Math.max(8, at.top),
        left: Math.max(8, Math.min(at.left + at.width / 2 - 172, window.innerWidth - 352)),
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {quick.map((emo) => (
        <button key={emo} type="button" className={message.reaction === emo ? 'on' : ''} onClick={act(() => app.setReaction(message.id, emo))}>
          {emo}
        </button>
      ))}
      <button type="button" className="more" aria-label="More reactions" data-testid="more-reactions" onClick={act(() => setDialog({ kind: 'react' }))}>
        ＋
      </button>
    </div>
  )

  return (
    <div
      ref={wrapRef}
      className={`bubble-wrap ${mine ? 'mine' : ''} ${flash ? 'flash' : ''} ${who ? 'who' : ''}`}
      style={who ? { '--who': who } : undefined}
      data-mid={message.id}
    >
      {showSpeaker && speaker && <div className="speaker">{speaker}</div>}
      {message.unsent ? (
        <div className={`bubble unsent ${mine ? 'out' : 'in'}`} data-testid="unsent">
          <p>🚫 {mine ? 'You' : speaker ?? 'They'} unsent a message</p>
        </div>
      ) : (
      <div
        className={`bubble ${mine ? 'out' : 'in'} ${message.pinned ? 'is-pinned' : ''} ${bare ? 'bare' : ''} ${jumbo ? 'jumbo' : ''} ${inked ? 'inked' : ''}`}
        data-testid={mine ? 'bubble-out' : 'bubble-in'}
        style={{ transform, transition, opacity }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onContextMenu={(e) => {
          e.preventDefault()
          // Touch long-presses use the configurable timer, not the browser's own.
          if (g.current.type === 'touch' || g.current.type === 'pen') return
          window.clearTimeout(g.current.timer)
          if (!menu) openMenu(e.clientX, e.clientY, e.target)
        }}
        ref={bubbleRef}
      >
        {message.replyTo && (
          <button
            type="button"
            className="reply-quote"
            data-testid="reply-quote"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              app.setFocus({ messageId: message.replyTo.id, at: Date.now() })
            }}
          >
            <b>{message.replyTo.from}</b>
            <span>{message.replyTo.text}</span>
          </button>
        )}
        {message.storyReply && <StoryReplyThumb reply={message.storyReply} mine={mine} />}
        {message.forward && (
          <div className="fwd">
            <div className="fwd-from">{message.forward.from} said:</div>
            <div className="fwd-box">
              {message.forward.image && <img src={message.forward.image} alt="" className="fwd-img" />}
              <RichText text={message.forward.text} highlight={highlight} />
            </div>
          </div>
        )}
        {message.viewOnce ? (
          <div className={`view-once ${message.viewOnceOpened ? 'opened' : ''}`} data-testid="view-once-mine">
            <span className="vo-badge">1</span> {message.viewOnceOpened ? 'Opened' : 'Photo'}
          </div>
        ) : (
          message.image && <ViewableImage className={`shot ${message.doodle ? 'doodle-shot' : ''}`} src={message.image} name={message.doodle ? 'doodle' : 'photo'} alt="" />
        )}
        {version?.photo && <PhotoAttachment photo={version.photo} message={message} vi={message.versionIndex} speaker={speaker} />}
        {message.gift && <GiftCard gift={message.gift} from={mine ? 'You' : speaker ?? 'They'} />}
        {message.sticker && <Sticker value={message.sticker} />}
        {gif && <GifView gif={gif} onResolve={version?.gif?.status === 'loading' ? () => app.resolveGif(message.id, message.versionIndex) : undefined} />}
        {voice && (
          <VoiceNote
            note={voice}
            mine={mine}
            voicemail={message.voicemail}
            transcript={mine ? message.voiceNote?.transcript : text}
            onNeed={() => app.renderVoiceNote(message.id, message.versionIndex)}
          />
        )}
        {text && !voice && !jumbo && !message.poll && <RichText text={text} highlight={highlight} />}
        {jumbo > 0 && (
          <p className={`jumbo-emoji n${jumbo} ${fresh && settings.animations !== false ? `move-${jumboMotion(text)}` : ''}`} data-testid="jumbo-emoji">
            {text.trim()}
          </p>
        )}
        {version?.song && <SongCard song={version.song} mine={mine} />}
        {version?.location && <LocationCard location={version.location} />}
        {version?.link && <LinkCard link={version.link} />}
        {message.outfitPick && <OutfitPick message={message} />}
        {message.poll && <PollCard message={message} />}
        {version?.sticker && !message.sticker && <Sticker value={version.sticker} />}
        {version?.meme && <MemeCard meme={version.meme} message={message} vi={message.versionIndex} />}
        {version?.dump && <DumpGrid dump={version.dump} message={message} vi={message.versionIndex} />}
        {version?.clip && <ClipView clip={version.clip} message={message} vi={message.versionIndex} />}
        {version?.doodle && <DoodleView doodle={version.doodle} message={message} vi={message.versionIndex} />}
        {version?.clue && <ClueChip clue={version.clue} />}
        {version?.lists?.length > 0 && <ListChips lists={version.lists} convId={message.conversationId} />}
        <div className="meta">
          {!mine && (
            <button
              type="button"
              className="speak"
              aria-label="Play voice"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                app.reread(message.id)
              }}
            >
              🗣
            </button>
          )}
          <span className="meta-right">
            <span>
              {message.pinned && <span title="Pinned"> 📌</span>}
              {message.starred && <span title="Starred"> ⭐</span>}
              {message.rating?.value && (
                <span className="rated" title={message.rating.value === 'up' ? 'You liked this one' : `You didn't like this one${message.rating.why ? `: ${message.rating.why}` : ''}`} data-testid="rated-mark">
                  {' '}
                  {message.rating.value === 'up' ? '👍' : '👎'}
                </span>
              )}
              {effect && EFFECTS[effect] && (
                <button
                  type="button"
                  className="fx-replay"
                  title={`Replay ${EFFECTS[effect].label.toLowerCase()}`}
                  aria-label={`Replay ${EFFECTS[effect].label.toLowerCase()}`}
                  data-testid="fx-replay"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    playEffect(effect)
                  }}
                >
                  {EFFECTS[effect].icon}
                </button>
              )}
              {(version?.edited || version?.redirected) && <span title="Edited"> ✍️</span>}
              {message.versions.length > 1 && <span> 🔁 {message.versions.length}</span>}
            </span>
            {version?.attempt > 1 && <span className="attempt">{version.attempt} attempts</span>}
          </span>
        </div>
        {inked && (
          <button
            type="button"
            className="ink-cover"
            aria-label="Hidden message, tap to reveal"
            data-testid="ink-cover"
            onClick={(e) => {
              e.stopPropagation()
              if (g.current.long) return
              buzz('tap')
              setRevealed(true)
            }}
          >
            <span>Tap to reveal</span>
          </button>
        )}
        {heart > 0 && (
          <span className="heart-pop" aria-hidden="true" data-testid="heart-pop">
            ❤️
          </span>
        )}
        {message.reaction && (
          <button type="button" className="reaction" onClick={() => app.setReaction(message.id, message.reaction)}>
            {message.reaction}
          </button>
        )}
        {mine && message.theirReactions && (
          <span className="reaction their" data-testid="their-reaction">
            {[...new Set(Object.values(message.theirReactions))].join('')}
          </span>
        )}
      </div>
      )}
      {!mine && message.versions.length > 1 && (
        <div className="version-pill" data-testid="version-indicator">
          {message.versionIndex + 1}/{message.versions.length}
          {isLast && message.preload ? ' · next ready' : ''}
        </div>
      )}
      {drag < -36 && <div className="swipe-hint">{isLast ? (message.preload ? 'Release for next' : 'Release to rewrite') : 'Newer'}</div>}
      {receipt && (
        <div className="receipt" data-testid="receipt">
          {receipt}
        </div>
      )}
      {message.game && (
        <button
          type="button"
          className={`game-chip ${message.game.status}`}
          data-testid="game-chip"
          onClick={() => message.game.status !== 'played' && app.startGame(message.id)}
        >
          {GAMES[message.game.type]?.icon} {GAMES[message.game.type]?.name}
          {message.game.status === 'played' ? ` · ${message.game.result?.accuracy}% ${message.game.result?.rating}` : ' · Play'}
        </button>
      )}
      {busyLabels.map((b) => (
        <div key={b} className="busy-chip">
          {b}
        </div>
      ))}
      {(message.sensory ?? []).map((n, i) => (
        <SensoryNote key={n.id ?? i} message={message} note={n} index={i} />
      ))}

      {menu && (
        <PointMenu x={menu.x} y={menu.y + 14} width={304} onClose={closeMenu} above={reactionBar} aboveHeight={50} className="msg-menu">
          <div data-testid="message-menu">
            {menu.pic && (
              <>
                <button
                  type="button"
                  className={`mm-wide ${picOpen ? 'open' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    setPicOpen((v) => !v)
                  }}
                  data-testid="menu-picture"
                >
                  <span>🖼️</span> Picture <b className="chev">{picOpen ? '▾' : '▸'}</b>
                </button>
                {picOpen && (
                  <div className="submenu pic-sub" data-testid="menu-picture-items">
                    <PictureItems info={menu.pic.info} onPick={(k) => (closeMenu(), pictureAction(menu.pic.src, k, menu.pic.info))} />
                  </div>
                )}
              </>
            )}
            <button type="button" onClick={act(() => app.startReply(message.id))} data-testid="menu-reply">
              <span>↩️</span> Reply
            </button>
            <button type="button" onClick={act(async () => app.showToast((await copyText(text || message.forward?.text || '')) ? 'Copied' : 'Could not copy'))} data-testid="menu-copy">
              <span>📋</span> Copy
            </button>
            <button type="button" onClick={act(() => setDialog({ kind: 'forward' }))} data-testid="menu-forward">
              <span>↪️</span> Forward
            </button>
            <button type="button" onClick={act(() => setDialog({ kind: 'edit' }))} data-testid="menu-edit">
              <span>✏️</span> Edit
            </button>
            <button type="button" onClick={act(() => app.toggleStar(message.id))} data-testid="menu-star">
              <span>⭐</span> {message.starred ? 'Unstar' : 'Star'}
            </button>
            <button type="button" onClick={act(() => app.togglePin(message.id))} data-testid="menu-pin">
              <span>📌</span> {message.pinned ? 'Unpin' : 'Pin'}
            </button>
            <button type="button" onClick={act(() => app.reread(message.id))} data-testid="menu-play-voice">
              <span>🔊</span> Play voice
            </button>
            <div className="mm-label">Story from here</div>
            {(app.settings.smartImagineDefault ? ['smart', 'plain'] : ['plain', 'smart']).map((kind) =>
              kind === 'smart' ? (
                <button key="smart" type="button" onClick={act(() => app.smartImagine(message.id))} data-testid="menu-smart-imagine">
                  <span>✨</span> Smart Imagine
                </button>
              ) : (
                <button key="plain" type="button" onClick={act(() => app.imagine(message.id))} data-testid="menu-imagine">
                  <span>🎨</span> Imagine
                </button>
              ),
            )}
            <button type="button" onClick={act(() => setDialog({ kind: 'comic' }))} data-testid="menu-comic">
              <span>💬</span> Comic from here
            </button>
            {!mine && (
              <button type="button" onClick={act(() => setDialog({ kind: 'redirect' }))} data-testid="menu-redirect">
                <span>🧭</span> Redirect
              </button>
            )}
            <button type="button" onClick={act(() => setDialog({ kind: 'rewind' }))} data-testid="menu-rewind">
              <span>⏪</span> Rewind to here
            </button>
            <button type="button" onClick={act(() => setDialog({ kind: 'branch' }))} data-testid="menu-branch">
              <span>🌿</span> New chat from here
            </button>
            {!mine && version?.photo?.status === 'sent' && (
              <button type="button" onClick={act(() => setDialog({ kind: 'shot' }))} data-testid="menu-different-shot">
                <span>📸</span> Ask for a different shot
              </button>
            )}
            {mine && message.image && !message.viewOnce && !message.doodle && (
              <button type="button" onClick={act(() => setDialog({ kind: 'edit-photo' }))} data-testid="menu-edit-photo">
                <span>✨</span> Ask them to edit it
              </button>
            )}
            <button
              type="button"
              className={`mm-wide ${senseOpen ? 'open' : ''}`}
              onClick={(e) => {
                e.stopPropagation()
                setSenseOpen((v) => !v)
              }}
              data-testid="menu-sensory"
            >
              <span>🧠</span> Sensory Controls <b className="chev">{senseOpen ? '▾' : '▸'}</b>
            </button>
            {senseOpen && (
              <div className="submenu">
                {Object.entries(SENSES).map(([key, s]) => (
                  <button key={key} type="button" onClick={act(() => app.sense(message.id, key))}>
                    <span>{s.icon}</span> {s.label}
                  </button>
                ))}
              </div>
            )}
            {!mine && message.sender === 'character' && (
              <>
                <div className="mm-label">This reply</div>
                <div className="menu-pair">
                  <button type="button" className={message.rating?.value === 'up' ? 'on' : ''} onClick={act(() => app.rateReply(message.id, 'up'))} data-testid="menu-rate-up">
                    <span>👍</span> Good one
                  </button>
                  <button type="button" className={message.rating?.value === 'down' ? 'on' : ''} onClick={act(() => (message.rating?.value === 'down' ? app.rateReply(message.id, 'down') : setDialog({ kind: 'teach' })))} data-testid="menu-rate-down">
                    <span>👎</span> Not quite
                  </button>
                </div>
                <button type="button" onClick={act(() => openReplyInfo(message.id, message.versionIndex))} data-testid="menu-reply-info">
                  <span>🔍</span> How it was written
                </button>
                <button type="button" onClick={act(() => setDialog({ kind: 'compare' }))} data-testid="menu-compare">
                  <span>⚖️</span> Compare models
                </button>
              </>
            )}
            <div className="menu-sep mm-wide" />
            <button type="button" className="danger-text mm-wide" onClick={act(() => app.deleteMessage(message.id))} data-testid="menu-delete">
              <span>🗑️</span> Delete
            </button>
          </div>
        </PointMenu>
      )}

      {dialog?.kind === 'react' && (
        <EmojiPicker
          recents={settings.recentReactions ?? []}
          current={message.reaction}
          onClose={() => setDialog(null)}
          onPick={(e) => {
            setDialog(null)
            app.setReaction(message.id, e)
          }}
        />
      )}
      {dialog?.kind === 'forward' && <ForwardDialog message={message} text={text} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && <EditDialog message={message} text={text} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'rewind' && (
        <Confirm
          title="Rewind to here?"
          text="Are you sure you wanna rewind to here? Every message after this one is deleted."
          confirmLabel="Rewind"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null)
            app.rewindTo(message.id)
          }}
        />
      )}
      {dialog?.kind === 'redirect' && (
        <PromptDialog
          title="Redirect"
          label="How should this message go instead?"
          multiline
          confirmLabel="Rewrite"
          onCancel={() => setDialog(null)}
          onSubmit={(note) => {
            setDialog(null)
            if (note.trim()) app.redirect(message.id, note)
          }}
        />
      )}
      {dialog?.kind === 'branch' && (
        <Confirm
          title="New chat from here"
          text="Do you wanna save the current chat to your Histories first? If you don't, the current chat is replaced by the new one."
          confirmLabel="Save it"
          cancelLabel="Cancel"
          onCancel={() => setDialog(null)}
          onConfirm={() => setDialog({ kind: 'branch-name' })}
          extra={
            <button
              type="button"
              className="btn"
              data-testid="branch-discard"
              onClick={() => {
                setDialog(null)
                app.branchFrom(message.id, { keep: false })
              }}
            >
              Don&apos;t save
            </button>
          }
        />
      )}
      {dialog?.kind === 'branch-name' && <BranchName message={message} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'shot' && <DifferentShot message={message} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit-photo' && (
        <PromptDialog
          title="Edit my photo"
          label="What should they change?"
          placeholder="Put me in Paris · add a party hat · make it an oil painting"
          confirmLabel="Ask"
          onCancel={() => setDialog(null)}
          onSubmit={(ask) => {
            setDialog(null)
            if (ask.trim()) app.askEdit(message.conversationId, message.id, ask)
          }}
        />
      )}
      {dialog?.kind === 'compare' && <CompareModels messageId={message.id} name={speaker?.split(' ')[0] ?? 'them'} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'teach' && <TeachDown messageId={message.id} name={speaker?.split(' ')[0] ?? 'them'} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'comic' && <ComicMaker convId={message.conversationId} fromId={message.id} onClose={() => setDialog(null)} />}
    </div>
  )
}

function BranchName({ message, onClose }) {
  const app = useApp()
  const conv = app.conversations.find((c) => c.id === message.conversationId)
  const names = (conv?.characterIds ?? []).map((id) => app.characters.find((c) => c.id === id)?.name ?? '')
  const initial = conv?.title || `${conversationTitle('', names)} · ${new Date(conv?.createdAt ?? Date.now()).toLocaleDateString()}`
  return (
    <PromptDialog
      title="Name this chat"
      label="It will be saved to the Histories tab."
      initial={initial}
      confirmLabel="Save & continue"
      onCancel={onClose}
      onSubmit={(name) => {
        onClose()
        app.branchFrom(message.id, { keep: true, name })
      }}
    />
  )
}

function ForwardDialog({ message, text, onClose }) {
  const app = useApp()
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState([])
  const [comment, setComment] = useState('')
  const list = app.characters
    .filter((c) => !c.blocked && c.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name))
  const from = message.sender === 'user' ? app.settings.displayName || 'You' : app.characters.find((c) => c.id === message.characterId)?.name
  return (
    <Floating
      title="Forward"
      onClose={onClose}
      testId="forward-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!picked.length}
            onClick={() => {
              onClose()
              app.forwardMessage(message.id, picked, comment)
            }}
          >
            Send{picked.length > 1 ? ` (${picked.length})` : ''}
          </button>
        </>
      }
    >
      <div className="fwd preview">
        <div className="fwd-from">{from} said:</div>
        <div className="fwd-box">
          <RichText text={text} />
        </div>
      </div>
      <input className="float-input" placeholder="Add your own text (optional) 😂" value={comment} onChange={(e) => setComment(e.target.value)} />
      <input className="float-input" placeholder="Search contacts" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="pick-list">
        {list.map((c) => (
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
    </Floating>
  )
}

function EditDialog({ message, text, onClose }) {
  const app = useApp()
  const [value, setValue] = useState(text)
  const [instruction, setInstruction] = useState('')
  const [working, setWorking] = useState(false)
  async function wand() {
    setWorking(true)
    try {
      const out = await app.wandWrite({ messageId: message.id, instruction, draft: value })
      if (out) setValue(out)
    } catch (err) {
      app.setNotice(err instanceof Error ? err.message : 'The wand failed.')
    } finally {
      setWorking(false)
    }
  }
  return (
    <Floating
      title="Edit message"
      onClose={onClose}
      testId="edit-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              onClose()
              app.editMessage(message.id, value)
            }}
          >
            Save
          </button>
        </>
      }
    >
      <textarea className="float-input big" value={value} onChange={(e) => setValue(e.target.value)} rows={7} />
      <div className="wand-row">
        <input
          className="float-input"
          placeholder="Tell the wand what to write…"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), wand())}
        />
        <button type="button" className="wand" aria-label="Magic wand" disabled={working} onClick={wand}>
          {working ? '…' : '🪄'}
        </button>
      </div>
      <p className="float-hint">The wand rewrites the message for you. Leave the box empty to just make it better.</p>
    </Floating>
  )
}

function PhotoAttachment({ photo, message, vi, speaker }) {
  const app = useApp()
  const [asking, setAsking] = useState(false)
  const [viewing, setViewing] = useState(false)
  if (photo.viewOnce && photo.status === 'sent') {
    const src = app.images.find((i) => i.id === photo.imageId)?.src
    if (message.viewedOnce || !src)
      return (
        <div className="view-once opened" data-testid="view-once-opened">
          <span className="vo-badge">1</span> Opened
        </div>
      )
    return (
      <>
        <button
          type="button"
          className="view-once"
          data-testid="view-once"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            setViewing(true)
          }}
        >
          <span className="vo-badge">1</span> Photo · tap to view once
        </button>
        {viewing && (
          <ViewOnceViewer
            src={src}
            from={speaker}
            onClose={() => {
              setViewing(false)
              app.openedViewOnce(message.id)
            }}
          />
        )}
      </>
    )
  }
  if (photo.status === 'sent') {
    const src = app.images.find((i) => i.id === photo.imageId)?.src
    if (src)
      return (
        <>
          <ViewableImage
            className="shot photo-shot"
            src={src}
            name={`${speaker ?? 'photo'}-photo`}
            alt={photo.brief}
            actions={[{ label: '📸 Ask for a different shot', testId: 'image-different-shot', run: () => setAsking(true) }]}
          />
          {asking && <DifferentShot message={message} onClose={() => setAsking(false)} />}
        </>
      )
  }
  if (photo.status === 'failed')
    return (
      <button
        type="button"
        className="photo-dev failed"
        data-testid="photo-failed"
        title={photo.error}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          app.developPhoto(message.id, vi)
        }}
      >
        📷 Photo didn&apos;t send · tap to retry
      </button>
    )
  return (
    <div className="photo-dev" data-testid="photo-developing">
      <span>📷</span> {photo.kind === 'selfie' ? 'Taking a selfie…' : 'Taking a photo…'}
    </div>
  )
}

// A view-once photo, full screen. Closing it is the only look you get.
function ViewOnceViewer({ src, from, onClose }) {
  useBackHandler(true, onClose)
  return (
    <div className="view-once-viewer" role="dialog" aria-label="View-once photo" data-testid="view-once-viewer" onContextMenu={(e) => e.preventDefault()}>
      <div className="vov-top">
        <span>
          <span className="vo-badge">1</span> {from ? `${from.split(' ')[0]} · ` : ''}View once
        </span>
        <button type="button" className="btn" onClick={onClose} data-testid="view-once-close">
          Done
        </button>
      </div>
      <img src={src} alt="" draggable={false} />
      <p className="vov-hint">This photo disappears when you close it.</p>
    </div>
  )
}
