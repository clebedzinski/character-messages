// Games you play with a character inside a chat: truth or dare, 20 questions,
// trivia, tic-tac-toe and chess. The rules and the computer players live
// here; life.js keeps the game state on the conversation and has the
// character talk about it.

export const CHAT_GAMES = [
  { id: 'truth', icon: '🎭', title: 'Truth or dare', blurb: 'Take turns picking truth or dare.' },
  { id: 'twenty', icon: '❓', title: '20 questions', blurb: 'One of you thinks of something, the other has 20 yes-or-no questions.' },
  { id: 'trivia', icon: '🧠', title: 'Trivia', blurb: 'Five questions. You against them, scores kept.' },
  { id: 'ttt', icon: '⭕', title: 'Tic-tac-toe', blurb: "Quick rounds. They'll talk trash." },
  { id: 'chess', icon: '♟️', title: 'Chess', blurb: 'A full game, with commentary on your moves.' },
]
export const gameTitle = (kind) => CHAT_GAMES.find((g) => g.id === kind)?.title ?? 'a game'

// ---------- tic-tac-toe ----------
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
]
export function tttResult(b) {
  for (const [a, c, d] of LINES) if (b[a] && b[a] === b[c] && b[a] === b[d]) return { who: b[a], line: [a, c, d] }
  return b.every(Boolean) ? { who: 'draw', line: [] } : null
}
function minimax(b, turn, depth = 0) {
  const r = tttResult(b)
  if (r) return r.who === 'O' ? 10 - depth : r.who === 'X' ? depth - 10 : 0
  let best = turn === 'O' ? -Infinity : Infinity
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue
    b[i] = turn
    const v = minimax(b, turn === 'O' ? 'X' : 'O', depth + 1)
    b[i] = null
    best = turn === 'O' ? Math.max(best, v) : Math.min(best, v)
  }
  return best
}
// The character plays O. `skill` is the chance of the best move; otherwise random.
export function tttMove(board, skill = 0.75) {
  const free = board.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0)
  if (!free.length) return -1
  if (Math.random() > skill) return free[Math.floor(Math.random() * free.length)]
  let best = -Infinity
  let picks = []
  for (const i of free) {
    const b = [...board]
    b[i] = 'O'
    const v = minimax(b, 'X', 1)
    if (v > best) {
      best = v
      picks = [i]
    } else if (v === best) picks.push(i)
  }
  return picks[Math.floor(Math.random() * picks.length)]
}
export function tttPicture(b) {
  return [0, 3, 6].map((r) => b.slice(r, r + 3).map((v) => v ?? '·').join(' ')).join(' / ')
}

// ---------- chess ----------
let chessLib = null
export async function loadChess() {
  if (!chessLib) chessLib = (await import('chess.js')).Chess
  return chessLib
}
const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 }
const CENTER = [0, 1, 2, 3, 3, 2, 1, 0]
// White-positive score: material, a little centre control, pawns pushed.
function evaluate(chess) {
  let s = 0
  const board = chess.board()
  for (let r = 0; r < 8; r++)
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f]
      if (!sq) continue
      let v = VALUE[sq.type]
      if (sq.type === 'n' || sq.type === 'b' || sq.type === 'p') v += (CENTER[r] + CENTER[f]) * (sq.type === 'p' ? 3 : 5)
      if (sq.type === 'p') v += (sq.color === 'w' ? 6 - r : r - 1) * 4
      s += sq.color === 'w' ? v : -v
    }
  return s
}
function ordered(chess) {
  return chess.moves({ verbose: true }).sort((a, b) => (b.captured ? VALUE[b.captured] - VALUE[a.piece] / 10 : 0) - (a.captured ? VALUE[a.captured] - VALUE[b.piece] / 10 : 0))
}
function search(chess, depth, alpha, beta) {
  if (chess.isCheckmate()) return chess.turn() === 'w' ? -100000 - depth : 100000 + depth
  if (chess.isDraw() || chess.isStalemate()) return 0
  if (depth === 0) return evaluate(chess)
  const white = chess.turn() === 'w'
  let best = white ? -Infinity : Infinity
  for (const m of ordered(chess)) {
    chess.move(m)
    const v = search(chess, depth - 1, alpha, beta)
    chess.undo()
    if (white) {
      best = Math.max(best, v)
      alpha = Math.max(alpha, v)
    } else {
      best = Math.min(best, v)
      beta = Math.min(beta, v)
    }
    if (beta <= alpha) break
  }
  return best
}
// The character plays black. Lower skill adds noise so they blunder sometimes.
export async function chessMove(fen, skill = 0.7) {
  const Chess = await loadChess()
  const chess = new Chess(fen)
  const moves = ordered(chess)
  if (!moves.length) return null
  const noise = (1 - skill) * 220
  let best = null
  let bestV = Infinity
  for (const m of moves) {
    chess.move(m)
    const v = search(chess, 2, -Infinity, Infinity) + (Math.random() - 0.5) * noise
    chess.undo()
    if (v < bestV) {
      bestV = v
      best = m
    }
  }
  return { from: best.from, to: best.to, promotion: best.promotion ? 'q' : undefined, san: best.san, captured: best.captured }
}
export function material(fen) {
  const pieces = fen.split(' ')[0]
  let s = 0
  for (const ch of pieces) {
    const v = VALUE[ch.toLowerCase()]
    if (v) s += ch === ch.toUpperCase() ? v : -v
  }
  return Math.round(s / 100)
}
export const PIECES = { wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙', bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟' }

// ---------- trivia ----------
export function triviaPrompt(topic) {
  return `Write 5 multiple-choice trivia questions${topic ? ` about ${topic}` : ' on mixed topics (pop culture, science, history, food, geography)'}, from easy to hard. Return JSON only: {"questions":[{"q":"question","options":["A","B","C","D"],"answer":0}]} where answer is the index of the correct option. Facts must be correct and unambiguous.`
}
export function parseTrivia(out) {
  const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
  return (j.questions ?? [])
    .filter((q) => q?.q && Array.isArray(q.options) && q.options.length >= 2 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length)
    .slice(0, 5)
    .map((q) => ({ q: String(q.q), options: q.options.slice(0, 4).map(String), answer: q.answer }))
}

// ---------- what the character knows about the game ----------
export function gamePrompt(game, user, name) {
  if (!game || game.status === 'over') return null
  switch (game.kind) {
    case 'truth':
      return `You and ${user} are playing truth or dare by text, taking turns. When ${user} picks truth, ask one juicy but kind question. When they pick dare, give a fun dare they can do from where they are (send a photo of something, a confession, a voice impression, a song…). On your turn, answer truthfully in character or describe doing the dare, then ask "${user}, truth or dare?". Keep dares safe and never pushy.`
    case 'twenty':
      return game.thinker === 'them'
        ? `You and ${user} are playing 20 questions. You secretly picked: "${game.secret}". ${user} asks yes-or-no questions; answer each honestly (yes, no, sort of, or "depends") with a short playful comment. Never say or hint at the answer itself unless they guess it or give up. They've used ${game.asked ?? 0} of 20 questions. If they guess it (close enough counts), celebrate. If they reach 20 without it, reveal it.`
        : `You and ${user} are playing 20 questions: ${user} is thinking of something and you have to guess it. Ask one yes-or-no question per message, building smartly on the answers so far, and make a guess when you're fairly sure. You've asked ${game.asked ?? 0} of 20.`
    case 'trivia':
      return `You and ${user} are playing trivia in the app (score: ${user} ${game.you ?? 0}, you ${game.them ?? 0}, question ${Math.min((game.i ?? 0) + 1, 5)} of 5). Be competitive and playful about it.`
    case 'ttt':
      return `You and ${user} are playing tic-tac-toe in the app (${user} is X, you are O; board: ${tttPicture(game.board)}; rounds won: ${user} ${game.you ?? 0}, you ${game.them ?? 0}).`
    case 'chess': {
      const m = material(game.fen)
      return `You and ${user} are playing chess in the app (${user} has white, you have black). Moves so far: ${(game.moves ?? []).slice(-12).join(' ') || 'none yet'}. ${m > 1 ? `${user} is ahead on material.` : m < -1 ? "You're ahead on material." : "It's even."} Comment like a confident, trash-talking friend, in character.`
    }
    default:
      return null
  }
}
