// Games with a character inside a chat: the picker window (⋮ → Play a game)
// and the panel above the message box while a game is on.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { CHAT_GAMES, gameTitle, tttResult, loadChess, PIECES } from '../chatgames.js'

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
              onClick={() => (g.id === 'twenty' || g.id === 'trivia' ? setKind(g.id) : start(g.id))}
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
        {!over && ['chess', 'ttt', 'trivia'].includes(game.kind) && (
          <button type="button" className="link" onClick={() => app.endChatGame(conversation.id, { resign: true })} data-testid="game-resign">
            {game.kind === 'chess' ? 'Resign' : 'Quit'}
          </button>
        )}
        {over && (
          <button type="button" className="link" onClick={() => app.endChatGame(conversation.id).then(() => app.startChatGame(conversation.id, game.kind, game.characterId, { thinker: game.thinker, topic: game.topic }))}>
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
              {game.result === 'you' ? '🏆 You won!' : game.result === 'them' ? `🏁 ${first} won` : '🤝 A draw'}
              {game.detail ? ` · ${game.detail}` : ''}
            </p>
          )}
          {game.kind === 'ttt' && !over && <TicTacToe conv={conversation} game={game} first={first} />}
          {game.kind === 'chess' && <Chess conv={conversation} game={game} first={first} />}
          {game.kind === 'trivia' && !over && <Trivia conv={conversation} game={game} first={first} />}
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
