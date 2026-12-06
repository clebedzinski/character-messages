// Games with a character inside a chat: the picker window (⋮ → Play a game)
// and the panel above the message box while a game is on.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { DoodlePad } from './Studio.jsx'
import { CHAT_GAMES, gameTitle, tttResult, loadChess, PIECES, MYSTERY_FLAVORS } from '../chatgames.js'
import { TABLE_IDS } from '../tablegames.js'
import { Blackjack, Poker, Eights, DailyWord, WordChain, EmojiRiddles } from './TableGames.jsx'

export function GamesWindow({ conversation, members, onClose }) {
  const app = useApp()
  const free = members.filter((c) => !c.blocked)
  const [who, setWho] = useState(conversation.chatGame?.characterId ?? free[0]?.id ?? '')
  const [kind, setKind] = useState(null)
  const [topic, setTopic] = useState('')
  const first = free.find((c) => c.id === who)?.name.split(' ')[0] ?? 'them'
  async function start(k, opts) {
    onClose()
    if (conversation.chatGame) await app.endChatGame(conversation.id)
    await app.startChatGame(conversation.id, k, who, opts)
  }
  return (
    <Floating title={`Play with ${first}`} onClose={onClose} testId="games-window">
      {conversation.chatGame && conversation.chatGame.status !== 'over' && (
        <p className="float-text">You're in a game of {gameTitle(conversation.chatGame.kind).toLowerCase()}. Starting another ends it.</p>
      )}
      {free.length > 1 && (
        <label className="field">
          Play with
          <select value={who} onChange={(e) => setWho(e.target.value)}>
            {free.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {!kind ? (
        <div className="game-pick">
          {CHAT_GAMES.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => (g.id === 'twenty' || g.id === 'trivia' || g.id === 'quiz' || g.id === 'mystery' ? setKind(g.id) : start(g.id))}
              data-testid={`game-${g.id}`}
            >
              <span className="game-icon">{g.icon}</span>
              <span className="persona-copy">
                <b>{g.title}</b>
                <small>{g.blurb}</small>
              </span>
            </button>
          ))}
        </div>
      ) : kind === 'twenty' ? (
        <div className="game-pick">
          <button type="button" onClick={() => start('twenty', { thinker: 'them' })} data-testid="twenty-them">
            <span className="game-icon">🤔</span>
            <span className="persona-copy">
              <b>{first} thinks of something</b>
              <small>You ask up to 20 yes-or-no questions.</small>
            </span>
          </button>
          <button type="button" onClick={() => start('twenty', { thinker: 'you' })} data-testid="twenty-you">
            <span className="game-icon">🙈</span>
            <span className="persona-copy">
              <b>You think of something</b>
              <small>{first} asks the questions.</small>
            </span>
          </button>
        </div>
      ) : kind === 'mystery' ? (
        <div className="game-pick">
          {MYSTERY_FLAVORS.map((f) => (
            <button key={f.id} type="button" onClick={() => start('mystery', { flavor: f.id })} data-testid={`mystery-${f.id}`}>
              <span className="game-icon">{f.icon}</span>
              <span className="persona-copy">
                <b>{f.label}</b>
                <small>{f.what[0].toUpperCase() + f.what.slice(1)}.</small>
              </span>
            </button>
          ))}
        </div>
      ) : kind === 'quiz' ? (
        <div className="game-pick">
          <button type="button" onClick={() => start('quiz', { about: 'them' })} data-testid="quiz-them">
            <span className="game-icon">🧠</span>
            <span className="persona-copy">
              <b>How well do you know {first}?</b>
              <small>Five questions about them. You answer.</small>
            </span>
          </button>
          <button type="button" onClick={() => start('quiz', { about: 'you' })} data-testid="quiz-you">
            <span className="game-icon">🪞</span>
            <span className="persona-copy">
              <b>How well does {first} know you?</b>
              <small>Five questions about you, from what you've told them. They answer.</small>
            </span>
          </button>
        </div>
      ) : (
        <>
          <label className="field">
            Topic (optional)
            <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Movies, the 90s, space, anything…" data-testid="trivia-topic" />
          </label>
          <button type="button" className="btn primary" onClick={() => start('trivia', { topic: topic.trim() })} data-testid="trivia-go">
            Start trivia
          </button>
        </>
      )}
    </Floating>
  )
}

function Score({ game, first }) {
  return (
    <span className="game-score">
      You {game.you ?? 0} · {first} {game.them ?? 0}
    </span>
  )
}

function TicTacToe({ conv, game, first }) {
  const app = useApp()
  const r = game.roundOver ?? tttResult(game.board)
  return (
    <div className="ttt">
      <div className="ttt-board" data-testid="ttt-board">
        {game.board.map((v, i) => (
          <button
            key={i}
            type="button"
            className={`${v ? `mark-${v}` : ''} ${r?.line?.includes(i) ? 'win' : ''}`}
            disabled={!!v || !!r || game.turn !== 'X'}
            onClick={() => app.tttPlay(conv.id, i)}
            data-testid="ttt-cell"
            aria-label={v ? `${v} at ${i + 1}` : `Square ${i + 1}`}
          >
            {v === 'X' ? '✕' : v === 'O' ? '◯' : ''}
          </button>
        ))}
      </div>
      <div className="game-side">
        <Score game={game} first={first} />
        <span className="game-status" data-testid="ttt-status">
          {r ? (r.who === 'X' ? 'You win this round!' : r.who === 'O' ? `${first} wins this round` : 'Draw') : game.turn === 'X' ? 'Your move' : `${first} is thinking…`}
        </span>
        {r && (
          <button type="button" className="chip" onClick={() => app.tttNextRound(conv.id)} data-testid="ttt-again">
            Next round
          </button>
        )}
      </div>
    </div>
  )
}

function Chess({ conv, game, first }) {
  const app = useApp()
  const [Lib, setLib] = useState(null)
  const [sel, setSel] = useState(null)
  useEffect(() => {
    loadChess().then((C) => setLib(() => C))
  }, [])
  if (!Lib) return <p className="hint">Setting up the board…</p>
  const chess = new Lib(game.fen)
  const board = chess.board()
  const targets = sel ? chess.moves({ square: sel, verbose: true }).map((m) => m.to) : []
  const mine = chess.turn() === 'w' && game.status === 'playing' && !game.thinking
  const files = 'abcdefgh'
  function tap(sq, piece) {
    if (!mine) return
    if (sel && targets.includes(sq)) {
      setSel(null)
      app.chessPlay(conv.id, sel, sq)
      return
    }
    setSel(piece?.color === 'w' ? sq : null)
  }
  const status =
    game.status === 'over'
      ? game.result === 'you'
        ? `You won (${game.detail})`
        : game.result === 'them'
          ? `${first} won (${game.detail})`
          : 'Draw'
      : game.thinking
        ? `${first} is thinking…`
        : chess.inCheck()
          ? 'Check! Your move'
          : 'Your move (white)'
  return (
    <div className="chess">
      <div className="chess-board" data-testid="chess-board">
        {board.map((row, r) =>
          row.map((p, f) => {
            const sq = `${files[f]}${8 - r}`
            const dark = (r + f) % 2 === 1
            return (
              <button
                key={sq}
                type="button"
                className={`sq ${dark ? 'dark' : 'light'} ${sel === sq ? 'sel' : ''} ${targets.includes(sq) ? 'target' : ''} ${game.last && (game.last.from === sq || game.last.to === sq) ? 'last' : ''} ${p ? `piece-${p.color}` : ''}`}
                onClick={() => tap(sq, p)}
                data-sq={sq}
                aria-label={p ? `${p.color === 'w' ? 'White' : 'Black'} ${p.type} on ${sq}` : sq}
              >
                {p ? PIECES[`${p.color}${p.type}`] : ''}
              </button>
            )
          }),
        )}
      </div>
      <div className="game-side">
        <span className="game-status" data-testid="chess-status">
          {status}
        </span>
        <span className="chess-moves">{(game.moves ?? []).slice(-6).join(' ')}</span>
      </div>
    </div>
  )
}

function Trivia({ conv, game, first }) {
  const app = useApp()
  if (game.status === 'loading') return <p className="hint game-status">Writing questions…</p>
  if (game.status === 'failed')
    return (
      <p className="hint game-status">
        Couldn't get questions.{' '}
        <button type="button" className="link" onClick={() => app.loadTrivia(conv.id)}>
          Try again
        </button>
      </p>
    )
  const q = game.questions?.[game.i]
  if (!q) return null
  const p = game.picked
  return (
    <div className="trivia" data-testid="trivia">
      <div className="trivia-head">
        <small>
          Question {game.i + 1} of {game.questions.length}
        </small>
        <Score game={game} first={first} />
      </div>
      <p className="trivia-q">{q.q}</p>
      <div className="trivia-options">
        {q.options.map((o, i) => (
          <button
            key={i}
            type="button"
            disabled={!!p}
            className={p ? (i === q.answer ? 'right' : i === p.you ? 'wrong' : '') : ''}
            onClick={() => app.triviaAnswer(conv.id, i)}
            data-testid="trivia-option"
          >
            {o}
            {p && (i === p.you || i === p.them) && (
              <small className="trivia-who">
                {[i === p.you && 'you', i === p.them && first].filter(Boolean).join(' & ')}
              </small>
            )}
          </button>
        ))}
      </div>
      {p && (
        <button type="button" className="chip" onClick={() => app.triviaNext(conv.id)} data-testid="trivia-next">
          {game.i + 1 < game.questions.length ? 'Next question' : 'See who won'}
        </button>
      )}
    </div>
  )
}

function Quiz({ conv, game, first }) {
  const app = useApp()
  if (game.status === 'loading') return <p className="hint game-status">Writing questions from everything you've said…</p>
  if (game.status === 'failed')
    return (
      <p className="hint game-status" data-testid="quiz-failed">
        {game.why || "Couldn't write the questions."}{' '}
        {!game.why && (
          <button type="button" className="link" onClick={() => app.loadQuiz(conv.id)}>
            Try again
          </button>
        )}
      </p>
    )
  const q = game.questions?.[game.i]
  if (!q) return null
  const p = game.picked
  const aboutYou = game.about === 'you'
  return (
    <div className="trivia quiz" data-testid="quiz">
      <div className="trivia-head">
        <small>
          {aboutYou ? `About you · ${first} answers` : `About ${first}`} · {game.i + 1} of {game.questions.length}
        </small>
        <span className="game-score" data-testid="quiz-score">
          {game.score ?? 0} right
        </span>
      </div>
      <p className="trivia-q">{q.q}</p>
      <div className="trivia-options">
        {q.options.map((o, i) => (
          <button
            key={i}
            type="button"
            disabled={!!p || aboutYou}
            className={p ? (i === q.answer ? 'right' : i === p.at ? 'wrong' : '') : aboutYou && i === q.answer ? 'yours' : ''}
            onClick={() => app.quizAnswer(conv.id, i)}
            data-testid="quiz-option"
          >
            {o}
            {p && i === p.at && <small className="trivia-who">{aboutYou ? first : 'you'}</small>}
          </button>
        ))}
      </div>
      {aboutYou && !p && (
        <button type="button" className="chip" onClick={() => app.quizAnswer(conv.id)} data-testid="quiz-reveal">
          See what {first} says
        </button>
      )}
      {p && (
        <button type="button" className="chip" onClick={() => app.quizNext(conv.id)} data-testid="quiz-next">
          {game.i + 1 < game.questions.length ? 'Next question' : 'See the score'}
        </button>
      )}
    </div>
  )
}

function Fingers({ n, label }) {
  return (
    <span className="fingers" aria-label={`${label}: ${n} fingers up`}>
      <small>{label}</small>
      {Array.from({ length: 5 }, (_, i) => (
        <i key={i} className={i < n ? 'up' : 'down'} />
      ))}
    </span>
  )
}

function Never({ conv, game, first }) {
  const app = useApp()
  return (
    <div className="never" data-testid="never">
      <div className="never-hands">
        <Fingers n={game.fingers ?? 5} label="You" />
        <Fingers n={game.theirs ?? 5} label={first} />
      </div>
      <div className="game-talk">
        <button type="button" className="chip" onClick={() => app.neverAnswer(conv.id, true)} data-testid="never-have">
          🙋 I have
        </button>
        <button type="button" className="chip" onClick={() => app.neverAnswer(conv.id, false)} data-testid="never-never">
          😇 Never
        </button>
        <button type="button" className="chip" onClick={() => window.dispatchEvent(new CustomEvent('composer-fill', { detail: { convId: conv.id, text: 'Never have I ever ' } }))} data-testid="never-mine">
          🎯 My turn
        </button>
      </div>
    </div>
  )
}

function Truths({ conv, game, first }) {
  const app = useApp()
  const head = (
    <div className="trivia-head">
      <small>Round {game.round ?? 1}</small>
      <Score game={game} first={first} />
    </div>
  )
  if (game.status === 'loading')
    return (
      <div className="truths">
        {head}
        <p className="hint game-status">{first} is thinking up two truths and a lie…</p>
      </div>
    )
  if (game.status === 'failed')
    return (
      <p className="hint game-status" data-testid="truths-failed">
        {game.why || "Couldn't make a round."}{' '}
        {!game.why && (
          <button type="button" className="link" onClick={() => app.loadTruths(conv.id)}>
            Try again
          </button>
        )}
      </p>
    )
  if (game.turn === 'you')
    return (
      <div className="truths" data-testid="truths">
        {head}
        <p className="game-status">Your turn: send three things about you, one of them a lie. Then tell {first} if they got it.</p>
        {game.scored ? (
          <button type="button" className="chip" onClick={() => app.truthsNext(conv.id)} data-testid="truths-next">
            Next round
          </button>
        ) : (
          <div className="game-talk">
            <button type="button" className="chip" onClick={() => app.truthsScore(conv.id, false)} data-testid="truths-caught">
              😤 They got it
            </button>
            <button type="button" className="chip" onClick={() => app.truthsScore(conv.id, true)} data-testid="truths-fooled">
              😏 Fooled them!
            </button>
          </div>
        )}
      </div>
    )
  const g = game.guess
  return (
    <div className="truths" data-testid="truths">
      {head}
      <p className="game-status">{g == null ? `Which one is ${first}'s lie?` : g === game.lie ? 'You caught the lie!' : `Fooled! The lie was number ${game.lie + 1}.`}</p>
      <div className="trivia-options">
        {(game.statements ?? []).map((st, i) => (
          <button key={i} type="button" disabled={g != null} className={g != null ? (i === game.lie ? 'wrong lie' : i === g ? 'picked' : 'right') : ''} onClick={() => app.truthsGuess(conv.id, i)} data-testid="truths-option">
            <b>{i + 1}.</b> {st}
            {g != null && i === game.lie && <small className="trivia-who">the lie</small>}
          </button>
        ))}
      </div>
      {g != null && (
        <button type="button" className="chip" onClick={() => app.truthsYourTurn(conv.id)} data-testid="truths-your-turn">
          Your turn
        </button>
      )}
    </div>
  )
}

function Mystery({ conv, game, first }) {
  const app = useApp()
  const [guess, setGuess] = useState('')
  const [open, setOpen] = useState(false)
  if (game.status === 'loading') return <p className="hint game-status">{first} is dreaming up a mystery…</p>
  if (game.status === 'failed')
    return (
      <p className="hint game-status" data-testid="mystery-failed">
        Couldn't make a mystery.{' '}
        <button type="button" className="link" onClick={() => app.loadMystery(conv.id)}>
          Try again
        </button>
      </p>
    )
  const last = game.guesses?.at(-1)
  return (
    <div className="mystery" data-testid="mystery">
      <button type="button" className="mystery-title" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="mystery-title">
        <b>{game.title}</b> <span className="chev">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="mystery-case">
          <p>{game.setup}</p>
          {game.suspects?.length > 0 && (
            <ul className="mystery-suspects">
              {game.suspects.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="clue-board" data-testid="clue-board">
        <small>
          Clue board · {game.clues?.length ?? 0} found{game.plan?.length ? ` of about ${game.plan.length}` : ''}
        </small>
        {(game.clues ?? []).length ? (
          <ol>
            {game.clues.map((c, i) => (
              <li key={i} data-testid="clue">
                {c.text}
              </li>
            ))}
          </ol>
        ) : (
          <p className="hint">Ask {first} questions. Clues land here as they come up.</p>
        )}
      </div>
      {last && (
        <p className={`game-status mystery-verdict ${last.verdict}`} data-testid="mystery-verdict">
          {last.verdict === 'close' ? '🤏 Close!' : last.verdict === 'right' ? '🎉 Solved!' : '❌ Not it.'} <small>{last.why}</small>
        </p>
      )}
      <form
        className="mystery-guess"
        onSubmit={(e) => {
          e.preventDefault()
          if (!guess.trim() || game.judging) return
          app.mysteryGuess(conv.id, guess)
          setGuess('')
        }}
      >
        <input value={guess} onChange={(e) => setGuess(e.target.value)} placeholder="I think it was…" data-testid="mystery-guess" disabled={game.judging} />
        <button type="submit" className="chip" disabled={!guess.trim() || game.judging} data-testid="mystery-guess-go">
          {game.judging ? '…' : 'Guess'}
        </button>
      </form>
      <TalkButtons conv={conv} items={[['🔎 A clue, please', 'Can I get a clue? 🔎']]} />
    </div>
  )
}

function Pictionary({ conv, game, first }) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  const say = async (text, point) => {
    if (point) await app.pictionaryPoint(conv.id, point)
    app.send(conv.id, text)
  }
  const article = /^[aeiou]/.test(game.word ?? '') ? 'an' : 'a'
  return (
    <div className="pictionary" data-testid="pictionary">
      <p className="game-status">
        Round {game.round ?? 1}/{game.rounds ?? 4} · You <b data-testid="pic-you">{game.you ?? 0}</b> – <b data-testid="pic-them">{game.them ?? 0}</b> {first}
      </p>
      {game.drawer === 'you' && game.phase === 'drawing' && (
        <DoodlePad
          busy={busy}
          prompt={
            <>
              Draw <b data-testid="pic-word">{game.word}</b> for {first} to guess. No letters!
            </>
          }
          sendLabel={`Send to ${first}`}
          onSend={(url) => {
            setBusy(true)
            app.pictionarySend(conv.id, url).finally(() => setBusy(false))
          }}
        />
      )}
      {game.drawer === 'you' && game.phase === 'guessing' && (
        <>
          <p className="hint" data-testid="pic-guessing">
            {first} is guessing your drawing of {article} <b>{game.word}</b>
            {game.tries ? ` · ${game.tries} ${game.tries === 1 ? 'try' : 'tries'}` : ''}.
          </p>
          <div className="game-talk">
            <button type="button" className="chip" onClick={() => say('Nope! Guess again 😄')} data-testid="pic-nope">
              ❌ Nope
            </button>
            <button type="button" className="chip" onClick={() => say('Yes!! You got it 🎉', 'them')} data-testid="pic-yes">
              ✅ They got it
            </button>
            <button type="button" className="chip" onClick={() => say(`It was ${article} ${game.word}! 😂`, 'none')} data-testid="pic-tell">
              🙈 Tell them
            </button>
          </div>
        </>
      )}
      {game.drawer === 'them' && game.phase === 'sketching' && <p className="hint">{first} is drawing…</p>}
      {game.drawer === 'them' && game.phase === 'guessing' && (
        <>
          <p className="hint" data-testid="pic-your-turn">
            Guess {first}&apos;s doodle: type your guess in the chat{game.tries ? ` · ${game.tries} ${game.tries === 1 ? 'guess' : 'guesses'} so far` : ''}.
          </p>
          <div className="game-talk">
            <button type="button" className="chip" onClick={() => say('Hint please? 🙏')} data-testid="pic-hint">
              💡 Hint
            </button>
            <button type="button" className="chip" onClick={() => say('I give up! What is it? 😭', 'none')} data-testid="pic-give-up">
              🏳️ I give up
            </button>
          </div>
        </>
      )}
      {game.phase === 'between' && <p className="hint">Next round in a moment…</p>}
    </div>
  )
}

function TalkButtons({ conv, items }) {
  const app = useApp()
  return (
    <div className="game-talk">
      {items.map(([label, text, after]) => (
        <button
          key={label}
          type="button"
          className="chip"
          onClick={() => {
            app.send(conv.id, text)
            after?.()
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function ChatGamePanel({ conversation }) {
  const app = useApp()
  const [small, setSmall] = useState(false)
  const game = conversation.chatGame
  if (!game) return null
  const c = app.characters.find((x) => x.id === game.characterId)
  const first = c?.name.split(' ')[0] ?? 'them'
  const meta = CHAT_GAMES.find((g) => g.id === game.kind)
  const over = game.status === 'over'
  return (
    <div className={`game-panel ${small ? 'small' : ''}`} data-testid="game-panel">
      <div className="game-bar">
        <button type="button" className="game-name" onClick={() => setSmall(!small)} aria-expanded={!small}>
          {meta?.icon} {meta?.title} <span className="chev">{small ? '▴' : '▾'}</span>
        </button>
        {!over && ['chess', 'ttt', 'trivia', 'never', 'truths', 'mystery', 'pictionary', ...TABLE_IDS].includes(game.kind) && (
          <button type="button" className="link" onClick={() => app.endChatGame(conversation.id, { resign: true })} data-testid="game-resign">
            {game.kind === 'chess' ? 'Resign' : game.kind === 'mystery' || game.kind === 'daily' ? 'Give up' : game.kind === 'never' || game.kind === 'truths' || game.kind === 'pictionary' || TABLE_IDS.includes(game.kind) ? 'End game' : 'Quit'}
          </button>
        )}
        {over && (
          <button type="button" className="link" onClick={() => app.endChatGame(conversation.id).then(() => app.startChatGame(conversation.id, game.kind, game.characterId, { thinker: game.thinker, topic: game.topic, about: game.about, flavor: game.flavor }))}>
            Play again
          </button>
        )}
        <button type="button" className="icon-btn small" aria-label="Close game" onClick={() => app.endChatGame(conversation.id)} data-testid="game-close">
          ✕
        </button>
      </div>
      {!small && (
        <div className="game-body">
          {over && game.kind !== 'chess' && (
            <p className="game-status" data-testid="game-result">
              {game.kind === 'daily' ? (game.result === 'you' ? `🟩 Solved together: ${game.answer.toUpperCase()}` : `The word was ${game.answer.toUpperCase()}`) : game.kind === 'quiz' ? `💯 ${game.about === 'you' ? `${first} got` : 'You got'} ${game.detail}` : game.result === 'you' ? '🏆 You won!' : game.result === 'them' ? `🏁 ${first} won` : '🤝 A draw'}
              {game.kind !== 'quiz' && game.detail ? ` · ${game.detail}` : ''}
            </p>
          )}
          {game.kind === 'ttt' && !over && <TicTacToe conv={conversation} game={game} first={first} />}
          {game.kind === 'chess' && <Chess conv={conversation} game={game} first={first} />}
          {game.kind === 'trivia' && !over && <Trivia conv={conversation} game={game} first={first} />}
          {game.kind === 'quiz' && !over && <Quiz conv={conversation} game={game} first={first} />}
          {game.kind === 'never' && !over && <Never conv={conversation} game={game} first={first} />}
          {game.kind === 'truths' && !over && <Truths conv={conversation} game={game} first={first} />}
          {game.kind === 'mystery' && !over && <Mystery conv={conversation} game={game} first={first} />}
          {game.kind === 'pictionary' && !over && <Pictionary conv={conversation} game={game} first={first} />}
          {game.kind === 'blackjack' && !over && <Blackjack conv={conversation} game={game} first={first} />}
          {game.kind === 'poker' && !over && <Poker conv={conversation} game={game} first={first} />}
          {game.kind === 'eights' && !over && <Eights conv={conversation} game={game} first={first} />}
          {game.kind === 'daily' && <DailyWord conv={conversation} game={over ? { ...game, turn: 'over' } : game} first={first} />}
          {game.kind === 'chain' && !over && <WordChain conv={conversation} game={game} first={first} />}
          {game.kind === 'emoji' && !over && <EmojiRiddles conv={conversation} game={game} first={first} />}
          {game.kind === 'mystery' && over && game.solution && (
            <p className="hint" data-testid="mystery-answer">
              <b>The answer:</b> {game.solution}
            </p>
          )}
          {game.kind === 'truth' && !over && (
            <TalkButtons
              conv={conversation}
              items={[
                ['😇 Truth', 'Truth!'],
                ['😈 Dare', 'Dare!'],
                [`🎯 ${first}'s turn`, `Your turn! Truth or dare?`],
              ]}
            />
          )}
          {game.kind === 'twenty' && !over && (
            <>
              <p className="game-status">
                {game.thinker === 'them' ? `${first} is thinking of something. Ask yes-or-no questions.` : `${first} is guessing. Answer with the buttons or type.`}{' '}
                <b data-testid="twenty-count">{game.asked ?? 0}/20</b>
              </p>
              {game.thinker === 'them' ? (
                <TalkButtons
                  conv={conversation}
                  items={[
                    ['🏳️ I give up', 'I give up! What was it?', () => app.endChatGame(conversation.id)],
                    ['🎉 I got it', 'I got it!', () => app.twentyGuessed(conversation.id)],
                  ]}
                />
              ) : (
                <TalkButtons
                  conv={conversation}
                  items={[
                    ['Yes', 'Yes'],
                    ['No', 'No'],
                    ['Sort of', 'Sort of'],
                    ['🎉 You got it!', 'Yes! You got it! 🎉', () => app.twentyGuessed(conversation.id)],
                  ]}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
