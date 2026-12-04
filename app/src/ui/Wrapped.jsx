// Wrapped: your year with one character (⋮ in a chat → Wrapped) or with
// everyone (account menu → Your year), as tap-through cards.
import { useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { Avatar, completeOnce, hasUsableModel, keepsNonSexual, stripHiddenTags, clip } from '../main.js'
import { wrappedStats, startOfYear, hourLabel, texterType } from '../wrapped.js'

const fmt = (n) => Number(n ?? 0).toLocaleString()
const day = (t) => new Date(t).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })

export function WrappedWindow({ characterId = null, onClose }) {
  const app = useApp()
  const c = characterId ? app.characters.find((x) => x.id === characterId) : null
  const first = c?.name.split(' ')[0] ?? ''
  const year = new Date().getFullYear()
  const [span, setSpan] = useState('year')
  const since = span === 'year' ? startOfYear() : 0
  const st = useMemo(
    () => wrappedStats({ messages: app.messages, conversations: app.conversations, characters: app.characters, characterId, since }),
    [app.messages, app.conversations, app.characters, characterId, since],
  )
  const [i, setI] = useState(0)
  const [note, setNote] = useState(() => (c?.wrappedNote?.year === year ? c.wrappedNote.text : ''))
  const [writing, setWriting] = useState(false)
  const type = texterType(st)

  const cards = []
  if (!st.total) {
    cards.push({
      id: 'empty',
      tone: 'a',
      body: (
        <>
          <p className="wr-kicker">{span === 'year' ? year : 'All time'}</p>
          <h3>Nothing to wrap yet</h3>
          <p>{c ? `Text ${first} a little and come back.` : 'Start a chat and come back.'}</p>
        </>
      ),
    })
  } else {
    cards.push({
      id: 'intro',
      tone: 'a',
      body: (
        <>
          <p className="wr-kicker">{span === 'year' ? `${year} wrapped` : 'All time, wrapped'}</p>
          {c && <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={84} />}
          <h3>{c ? `You and ${first}` : 'Your year in texts'}</h3>
          {st.firstEver && <p>{c ? `Since your first text on ${day(st.firstEver)}.` : `Since ${day(st.firstEver)}.`}</p>}
          <p className="wr-hint">Tap to go on</p>
        </>
      ),
    })
    cards.push({
      id: 'count',
      tone: 'b',
      body: (
        <>
          <p className="wr-kicker">You sent each other</p>
          <p className="wr-big" data-testid="wrapped-total">
            {fmt(st.total)}
          </p>
          <p>messages</p>
          <p className="wr-split">
            You {fmt(st.mine)} · {c ? first : 'They'} {fmt(st.theirs)}
          </p>
          <p className="wr-small">
            That's {fmt(st.wordsMine + st.wordsTheirs)} words, over {fmt(st.days)} {st.days === 1 ? 'day' : 'days'}.
          </p>
        </>
      ),
    })
    if (st.people.length)
      cards.push({
        id: 'people',
        tone: 'c',
        body: (
          <>
            <p className="wr-kicker">Your top people</p>
            <ol className="wr-list">
              {st.people.map((p, n) => (
                <li key={p.id}>
                  <b>{n + 1}</b> {p.name} <small>{fmt(p.n)}</small>
                </li>
              ))}
            </ol>
          </>
        ),
      })
    cards.push({
      id: 'when',
      tone: 'c',
      body: (
        <>
          <p className="wr-kicker">When you talk</p>
          <p className="wr-mid">{st.topDay}s</p>
          <p>around {hourLabel(st.topHour)}</p>
          {st.streak > 1 && (
            <p className="wr-small">
              Longest streak: <b>{st.streak} days</b> in a row 🔥
            </p>
          )}
          {st.night > 0 && <p className="wr-small">{fmt(st.night)} texts between midnight and 4 am 🌙</p>}
        </>
      ),
    })
    if (st.emojiMine.length || st.emojiTheirs.length)
      cards.push({
        id: 'emoji',
        tone: 'd',
        body: (
          <>
            <p className="wr-kicker">Your emoji</p>
            <p className="wr-emoji">{st.emojiMine.map((e) => e.emoji).join(' ') || '🙂'}</p>
            {st.emojiTheirs.length > 0 && (
              <>
                <p className="wr-kicker">{c ? `${first}'s` : 'Theirs'}</p>
                <p className="wr-emoji">{st.emojiTheirs.map((e) => e.emoji).join(' ')}</p>
              </>
            )}
          </>
        ),
      })
    if (st.wordsTheirsTop.length)
      cards.push({
        id: 'words',
        tone: 'a',
        body: (
          <>
            <p className="wr-kicker">{c ? `${first} kept saying` : 'Words that kept coming up'}</p>
            <p className="wr-mid">“{st.wordsTheirsTop[0].word}”</p>
            <p className="wr-small">{st.wordsTheirsTop.slice(1).map((w) => w.word).join(' · ')}</p>
          </>
        ),
      })
    const extras = [
      st.photosMine + st.photosTheirs > 0 && `📸 ${fmt(st.photosMine + st.photosTheirs)} photos`,
      st.voiceMine + st.voiceTheirs > 0 && `🎤 ${fmt(st.voiceMine + st.voiceTheirs)} voice notes`,
      st.calls > 0 && `📞 ${fmt(st.calls)} ${st.calls === 1 ? 'call' : 'calls'}, ${fmt(st.callMinutes)} min`,
      st.won + st.lost > 0 && `🎲 ${st.won} ${st.won === 1 ? 'game' : 'games'} won, ${st.lost} lost`,
      st.quizzes.length > 0 && `💯 Best quiz: ${Math.max(...st.quizzes.map((q) => q.score))}/${st.quizzes[0].of}`,
    ].filter(Boolean)
    if (extras.length)
      cards.push({
        id: 'more',
        tone: 'b',
        body: (
          <>
            <p className="wr-kicker">Also</p>
            <ul className="wr-list plain">
              {extras.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </>
        ),
      })
    if (st.pick?.text)
      cards.push({
        id: 'pick',
        tone: 'd',
        body: (
          <>
            <p className="wr-kicker">{st.pick.hearted ? 'A text you loved' : `A text from ${c ? first : 'your chats'}`}</p>
            <blockquote className="wr-quote">{clip(st.pick.text, 260)}</blockquote>
            <p className="wr-small">{day(st.pick.at)}</p>
          </>
        ),
      })
    if (type)
      cards.push({
        id: 'type',
        tone: 'c',
        body: (
          <>
            <p className="wr-kicker">You're</p>
            <p className="wr-emoji">{type.emoji}</p>
            <p className="wr-mid" data-testid="wrapped-type">
              {type.title}
            </p>
            <p>{type.line}</p>
          </>
        ),
      })
    if (c)
      cards.push({
        id: 'note',
        tone: 'a',
        body: (
          <>
            <p className="wr-kicker">A note from {first}</p>
            {note ? (
              <blockquote className="wr-quote" data-testid="wrapped-note">
                {note}
              </blockquote>
            ) : (
              <button
                type="button"
                className="btn primary"
                disabled={writing || !hasUsableModel(app.settings)}
                onClick={(e) => {
                  e.stopPropagation()
                  writeNote()
                }}
                data-testid="wrapped-ask-note"
              >
                {writing ? 'Writing…' : `Ask ${first} to write you one`}
              </button>
            )}
          </>
        ),
      })
  }

  async function writeNote() {
    if (!c) return
    setWriting(true)
    try {
      const user = app.settings.displayName || 'you'
      const facts = `${fmt(st.total)} messages, ${st.days} days of talking, longest streak ${st.streak} days, most often on ${st.topDay}s around ${hourLabel(st.topHour)}${st.wordsTheirsTop[0] ? `, you kept saying "${st.wordsTheirsTop[0].word}"` : ''}`
      const out = await completeOnce(
        app.settings,
        `You are ${c.name}. ${clip(c.description ?? '', 1200)}`,
        `It's the end of the year and ${user} is looking at a recap of your texts together (${facts}). Write them a short note, 2 to 4 sentences, in your own voice, about your time texting this year: specific, warm or wry, the way you would.${keepsNonSexual(c) ? ' Keep it friendly and platonic.' : ''} Just the note.`,
        220,
        { temperature: 0.9, maxAttempts: 3 },
      )
      const text = clip(stripHiddenTags(out).trim().replace(/^["“]|["”]$/g, ''), 600)
      if (text) {
        setNote(text)
        app.patchCharacter?.(c.id, { wrappedNote: { year, text } })
      }
    } catch (err) {
      app.showToast?.("Couldn't write the note just now")
    } finally {
      setWriting(false)
    }
  }

  const at = Math.min(i, cards.length - 1)
  const card = cards[at]
  const go = (d) => setI((v) => Math.max(0, Math.min(cards.length - 1, v + d)))
  async function share() {
    const lines = [c ? `Me and ${c.name}, ${span === 'year' ? year : 'all time'}:` : `My ${span === 'year' ? year : 'all-time'} in texts:`, `${fmt(st.total)} messages over ${st.days} days`, st.streak > 1 ? `${st.streak}-day streak 🔥` : '', type ? `${type.emoji} ${type.title}` : ''].filter(Boolean)
    const text = lines.join('\n')
    try {
      if (navigator.share) await navigator.share({ text })
      else {
        await navigator.clipboard.writeText(text)
        app.showToast?.('Copied')
      }
    } catch {
      /* cancelled */
    }
  }
  return (
    <Floating title={c ? `${first}, wrapped` : 'Your year'} onClose={onClose} testId="wrapped-window" className="wrapped-float">
      <div className="segmented wr-span" role="radiogroup" aria-label="Time span">
        {[
          ['year', String(year)],
          ['all', 'All time'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={span === id}
            className={span === id ? 'on' : ''}
            onClick={() => {
              setSpan(id)
              setI(0)
            }}
            data-testid={`wrapped-${id}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="wr-dots" aria-hidden="true">
        {cards.map((x, n) => (
          <i key={x.id} className={n <= at ? 'on' : ''} />
        ))}
      </div>
      <div
        className={`wr-card tone-${card.tone}`}
        key={`${span}-${card.id}`}
        data-testid="wrapped-card"
        data-card={card.id}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          go(e.clientX - r.left < r.width * 0.3 ? -1 : 1)
        }}
      >
        {card.body}
      </div>
      <div className="wr-nav">
        <button type="button" className="text-action" disabled={at === 0} onClick={() => go(-1)} data-testid="wrapped-prev">
          Back
        </button>
        <span>
          {at + 1} / {cards.length}
        </span>
        {at < cards.length - 1 ? (
          <button type="button" className="text-action" onClick={() => go(1)} data-testid="wrapped-next">
            Next
          </button>
        ) : (
          <button type="button" className="text-action" onClick={share} disabled={!st.total} data-testid="wrapped-share">
            Share
          </button>
        )}
      </div>
    </Floating>
  )
}
