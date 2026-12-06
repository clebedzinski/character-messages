// Batch 10: the game panels for card games and word games.
import { useState } from 'react'
import { useApp } from '../store.js'
import { bjValue, rankOf, suitOf, isRed, SUIT_ICON, SUITS, eightsPlayable, pokerName, chainLetter } from '../cardgames.js'

function Card({ card, hidden, small, on, onClick, disabled, testId }) {
  if (hidden)
    return (
      <span className={`pcard back ${small ? 'small' : ''}`} aria-label="Face-down card">
        <i />
      </span>
    )
  const label = `${rankOf(card)}${SUIT_ICON[suitOf(card)]}`
  const body = (
    <>
      <b>{rankOf(card)}</b>
      <span>{SUIT_ICON[suitOf(card)]}</span>
    </>
  )
  const cls = `pcard ${isRed(card) ? 'red' : ''} ${small ? 'small' : ''} ${on ? 'on' : ''}`
  return onClick ? (
    <button type="button" className={cls} onClick={onClick} disabled={disabled} aria-label={label} aria-pressed={on} data-testid={testId}>
      {body}
    </button>
  ) : (
    <span className={cls} aria-label={label} data-testid={testId}>
      {body}
    </span>
  )
}
function Hand({ cards, hidden = [], label, testId }) {
  return (
    <div className="phand" data-testid={testId}>
      {label && <span className="phand-label">{label}</span>}
      <div className="phand-cards">
        {cards.map((c, i) => (
          <Card key={`${c}${i}`} card={c} hidden={hidden.includes(i)} />
        ))}
      </div>
    </div>
  )
}

export function Blackjack({ conv, game, first }) {
  const app = useApp()
  const done = game.phase === 'done'
  const mine = bjValue(game.mine).total
  const theirs = bjValue(done ? game.dealer : game.dealer.slice(0, 1)).total
  return (
    <div className="ptable" data-testid="bj-table">
      <Hand cards={game.dealer} hidden={done ? [] : [1]} label={`${first} (dealer) · ${done ? theirs : `${theirs} + ?`}`} testId="bj-dealer" />
      <Hand cards={game.mine} label={`You · ${mine}`} testId="bj-mine" />
      <div className="game-side">
        <span className="game-score">
          Hands: you {game.you} · {first} {game.them} <small>(first to 5)</small>
        </span>
        <span className="game-status" data-testid="bj-status">
          {done ? (game.last?.who === 'you' ? `You win: ${game.last.why}` : game.last?.who === 'them' ? `${first} wins: ${game.last.why}` : `Push: ${game.last?.why ?? ''}`) : game.phase === 'dealer' ? `${first} is drawing…` : 'Hit or stand?'}
        </span>
        <div className="game-talk">
          {game.phase === 'you' && (
            <>
              <button type="button" className="chip" onClick={() => app.bjHit(conv.id)} data-testid="bj-hit">
                Hit
              </button>
              <button type="button" className="chip" onClick={() => app.bjStand(conv.id)} data-testid="bj-stand">
                Stand
              </button>
            </>
          )}
          {done && (
            <button type="button" className="chip" onClick={() => app.bjNext(conv.id)} data-testid="bj-next">
              Deal again
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function Poker({ conv, game, first }) {
  const app = useApp()
  const [pick, setPick] = useState([])
  const done = game.phase === 'done'
  const show = done && game.last?.shown
  const toggle = (c) => setPick((p) => (p.includes(c) ? p.filter((x) => x !== c) : p.length >= 3 ? p : [...p, c]))
  const status = {
    draw: 'Tap up to 3 cards to swap, then draw.',
    acting: `${first} is thinking…`,
    respond: `${first} bets 10. Call or fold?`,
    bet: `${first} checks. Check or bet 10?`,
  }[game.phase]
  return (
    <div className="ptable" data-testid="poker-table">
      <Hand cards={game.theirs} hidden={show ? [] : [0, 1, 2, 3, 4]} label={`${first} · ${game.chips.them} chips${game.swapped ? ` · drew ${game.swapped.them}` : ''}${show ? ` · ${pokerName(game.theirs)}` : ''}`} testId="poker-theirs" />
      <div className="phand" data-testid="poker-mine">
        <span className="phand-label">
          You · {game.chips.you} chips · {pokerName(game.mine)}
        </span>
        <div className="phand-cards">
          {game.mine.map((c) => (
            <Card key={c} card={c} on={pick.includes(c)} onClick={game.phase === 'draw' ? () => toggle(c) : undefined} testId="poker-card" />
          ))}
        </div>
      </div>
      <div className="game-side">
        <span className="game-score" data-testid="poker-pot">
          Pot {game.pot}
        </span>
        <span className="game-status" data-testid="poker-status">
          {done
            ? game.last.folded
              ? game.last.folded === 'you'
                ? `You folded. ${first} takes ${game.last.pot}.`
                : `${first} folded. You take ${game.last.pot}.`
              : game.last.who === 'split'
                ? `Split pot: ${game.last.yours} each`
                : `${game.last.who === 'you' ? 'You win' : `${first} wins`} ${game.last.pot} with ${game.last.who === 'you' ? game.last.yours : game.last.theirs}${game.last.bluff ? ` (${first} was bluffing!)` : ''}`
            : status}
        </span>
        <div className="game-talk">
          {game.phase === 'draw' && (
            <button
              type="button"
              className="chip"
              onClick={() => {
                app.pokerSwap(conv.id, pick)
                setPick([])
              }}
              data-testid="poker-draw"
            >
              {pick.length ? `Swap ${pick.length}` : 'Keep all'}
            </button>
          )}
          {game.phase === 'respond' && (
            <>
              <button type="button" className="chip" onClick={() => app.pokerCall(conv.id)} data-testid="poker-call">
                Call 10
              </button>
              <button type="button" className="chip" onClick={() => app.pokerFold(conv.id)} data-testid="poker-fold">
                Fold
              </button>
            </>
          )}
          {game.phase === 'bet' && (
            <>
              <button type="button" className="chip" onClick={() => app.pokerCheck(conv.id)} data-testid="poker-check">
                Check
              </button>
              <button type="button" className="chip" onClick={() => app.pokerBet(conv.id)} data-testid="poker-bet">
                Bet 10
              </button>
            </>
          )}
          {done && (
            <button type="button" className="chip" onClick={() => app.pokerNext(conv.id)} data-testid="poker-next">
              Next hand
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function Eights({ conv, game, first }) {
  const app = useApp()
  const [eight, setEight] = useState(null)
  const top = game.pile.at(-1)
  const mine = game.turn === 'you'
  const canPlay = game.mine.some((c) => eightsPlayable(c, top, game.suit))
  return (
    <div className="ptable" data-testid="eights-table">
      <div className="eights-mid">
        <span className="phand-label">
          {first}: {game.theirs.length} cards
        </span>
        <div className="eights-pile">
          <Card card={top} testId="eights-top" />
          <span className={`eights-suit ${game.suit === 'H' || game.suit === 'D' ? 'red' : ''}`} title="Suit to match" data-testid="eights-suit">
            {SUIT_ICON[game.suit]}
          </span>
          <button type="button" className="pcard back" disabled={!mine || game.drew} onClick={() => app.eightsDraw(conv.id)} aria-label="Draw a card" data-testid="eights-draw">
            <i />
          </button>
        </div>
      </div>
      <div className="phand" data-testid="eights-mine">
        <span className="phand-label">You · {game.mine.length} cards</span>
        <div className="phand-cards wrap">
          {game.mine.map((c) => (
            <Card
              key={c}
              card={c}
              small={game.mine.length > 9}
              disabled={!mine || !eightsPlayable(c, top, game.suit)}
              onClick={() => (rankOf(c) === '8' ? setEight(c) : app.eightsPlay(conv.id, c))}
              testId="eights-card"
            />
          ))}
        </div>
      </div>
      {eight && (
        <div className="game-talk" data-testid="eights-pick-suit">
          <span className="game-status">Pick a suit:</span>
          {SUITS.map((s) => (
            <button
              key={s}
              type="button"
              className={`chip ${s === 'H' || s === 'D' ? 'red' : ''}`}
              onClick={() => {
                app.eightsPlay(conv.id, eight, s)
                setEight(null)
              }}
            >
              {SUIT_ICON[s]}
            </button>
          ))}
        </div>
      )}
      <div className="game-side">
        <span className="game-status" data-testid="eights-status">
          {mine ? (canPlay ? 'Your turn: play a matching card' : game.drew ? "Still nothing: pass" : 'Nothing to play: draw a card') : `${first} is playing…`}
          {game.said ? ` · ${first} ${game.said}` : ''}
        </span>
        {mine && game.drew && !canPlay && (
          <button type="button" className="chip" onClick={() => app.eightsPass(conv.id)} data-testid="eights-pass">
            Pass
          </button>
        )}
      </div>
    </div>
  )
}

function WordInput({ onSubmit, max, placeholder, testId, disabled }) {
  const [v, setV] = useState('')
  const [err, setErr] = useState('')
  return (
    <form
      className="word-input"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!v.trim()) return
        const out = await onSubmit(v.trim())
        if (out && out !== 'right' && out !== 'skipped') setErr(out === 'wrong' ? 'Not quite. Try again' : out)
        else {
          setErr('')
          setV('')
        }
      }}
    >
      <input value={v} maxLength={max} disabled={disabled} onChange={(e) => (setV(e.target.value), setErr(''))} placeholder={placeholder} autoCapitalize="none" autoComplete="off" data-testid={testId} />
      <button type="submit" className="chip" disabled={disabled || !v.trim()}>
        Go
      </button>
      {err && <span className="word-err">{err}</span>}
    </form>
  )
}

export function DailyWord({ conv, game, first }) {
  const app = useApp()
  const rows = [...game.rows, ...Array(Math.max(0, 6 - game.rows.length)).fill(null)]
  return (
    <div className="daily" data-testid="daily-board">
      <div className="daily-grid">
        {rows.map((r, i) => (
          <div key={i} className="daily-row" data-testid={r ? 'daily-row' : undefined}>
            {Array.from({ length: 5 }, (_, j) => (
              <span key={j} className={`daily-tile ${r ? { g: 'green', y: 'yellow', '.': 'gray' }[r.marks[j]] : ''}`}>
                {r?.guess[j]?.toUpperCase() ?? ''}
              </span>
            ))}
            {r && <small className="daily-by">{r.by === 'you' ? 'you' : first}</small>}
          </div>
        ))}
      </div>
      <div className="game-side">
        <span className="game-status" data-testid="daily-status">
          {game.turn === 'you' ? 'Your guess' : `${first} is guessing…`}
        </span>
        <WordInput onSubmit={(w) => app.dailyGuess(conv.id, w)} max={5} placeholder="5 letters" testId="daily-input" disabled={game.turn !== 'you'} />
      </div>
    </div>
  )
}

export function WordChain({ conv, game, first }) {
  const app = useApp()
  const last = game.chain.at(-1)
  return (
    <div className="chain" data-testid="chain-board">
      <div className="chain-words" data-testid="chain-words">
        {game.chain.length ? (
          game.chain.slice(-8).map((x, i) => (
            <span key={`${x.word}${i}`} className={`chain-word ${x.by}`}>
              {x.word}
            </span>
          ))
        ) : (
          <span className="hint">Any word to start</span>
        )}
      </div>
      <div className="game-side">
        <span className="game-score">{game.chain.length} words</span>
        <span className="game-status" data-testid="chain-status">
          {game.turn === 'you' ? (last ? `A word starting with ${chainLetter(last.word).toUpperCase()}` : 'Your word') : `${first} is thinking…`}
        </span>
        <WordInput onSubmit={(w) => app.chainPlay(conv.id, w)} placeholder={last ? `${chainLetter(last.word).toUpperCase()}…` : 'a word'} testId="chain-input" disabled={game.turn !== 'you'} />
        {game.turn === 'you' && last && (
          <button type="button" className="chip" onClick={() => app.chainStuck(conv.id)} data-testid="chain-stuck">
            I'm stuck
          </button>
        )}
      </div>
    </div>
  )
}

export function EmojiRiddles({ conv, game, first }) {
  const app = useApp()
  if (game.status === 'loading') return <p className="game-status">{first} is thinking up riddles…</p>
  if (game.status === 'failed')
    return (
      <button type="button" className="chip" onClick={() => app.loadRiddles(conv.id)}>
        Try again
      </button>
    )
  const r = game.riddles[game.i]
  if (!r) return null
  return (
    <div className="riddle" data-testid="riddle">
      <div className="riddle-emoji" data-testid="riddle-emoji">
        {r.emoji}
      </div>
      <span className="hint">
        {r.category && `A ${r.category} · `}
        {game.i + 1} of {game.riddles.length} · score {game.you}
      </span>
      {game.reveal ? (
        <p className="game-status" data-testid="riddle-reveal">
          {game.reveal.got ? '✅ ' : '👉 It was '}
          <b>{game.reveal.answer}</b>
        </p>
      ) : (
        <>
          {game.hint && <p className="hint">💡 {r.hint}</p>}
          <WordInput onSubmit={(g) => app.riddleGuess(conv.id, g)} placeholder="Your guess" testId="riddle-input" />
          <div className="game-talk">
            {!game.hint && r.hint && (
              <button type="button" className="chip" onClick={() => app.riddleHint(conv.id)} data-testid="riddle-hint">
                Hint
              </button>
            )}
            <button type="button" className="chip" onClick={() => app.riddleSkip(conv.id)} data-testid="riddle-skip">
              Skip
            </button>
            {game.tries > 0 && <span className="hint">{3 - game.tries} tries left</span>}
          </div>
        </>
      )}
    </div>
  )
}
