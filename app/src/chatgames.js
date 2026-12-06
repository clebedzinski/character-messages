// Games you play with a character inside a chat: truth or dare, 20 questions,
// trivia, tic-tac-toe and chess. The rules and the computer players live
// here; life.js keeps the game state on the conversation and has the
// character talk about it.

import { TABLE_GAMES } from './tablegames.js'

export const CHAT_GAMES = [
  { id: 'truth', icon: '🎭', title: 'Truth or dare', blurb: 'Take turns picking truth or dare.' },
  { id: 'twenty', icon: '❓', title: '20 questions', blurb: 'One of you thinks of something, the other has 20 yes-or-no questions.' },
  { id: 'trivia', icon: '🧠', title: 'Trivia', blurb: 'Five questions. You against them, scores kept.' },
  { id: 'ttt', icon: '⭕', title: 'Tic-tac-toe', blurb: "Quick rounds. They'll talk trash." },
  { id: 'chess', icon: '♟️', title: 'Chess', blurb: 'A full game, with commentary on your moves.' },
  { id: 'quiz', icon: '💯', title: 'How well do you know me', blurb: 'Five questions from what you\'ve told each other. Scores are kept.' },
  { id: 'never', icon: '🙋', title: 'Never have I ever', blurb: 'Five fingers each. Confess, or stay innocent.' },
  { id: 'truths', icon: '🤥', title: 'Two truths and a lie', blurb: 'Spot their lie, then try to fool them with yours.' },
  { id: 'mystery', icon: '🔎', title: 'Mystery', blurb: 'They set you a mystery and drop clues as you talk. Solve it.' },
  { id: 'pictionary', icon: '🎨', title: 'Pictionary', blurb: 'Take turns drawing a secret word. Four rounds, points for guessing.' },
  ...TABLE_GAMES,
]

// ---------- pictionary ----------
export const PICTIONARY_WORDS = [
  'cat', 'dog', 'house', 'tree', 'sun', 'moon', 'star', 'fish', 'boat', 'car', 'bicycle', 'pizza', 'ice cream', 'cake', 'apple', 'banana',
  'umbrella', 'snowman', 'rainbow', 'flower', 'mountain', 'volcano', 'castle', 'rocket', 'airplane', 'guitar', 'piano', 'clock', 'glasses',
  'hat', 'shoe', 'key', 'lamp', 'book', 'phone', 'camera', 'balloon', 'kite', 'ghost', 'robot', 'dragon', 'crown', 'sword', 'heart',
  'butterfly', 'snail', 'spider', 'octopus', 'penguin', 'elephant', 'giraffe', 'snake', 'turtle', 'bee', 'cactus', 'mushroom', 'cloud',
  'lightning', 'anchor', 'tent', 'campfire', 'candle', 'cupcake', 'donut', 'burger', 'coffee', 'teapot', 'toothbrush', 'scissors',
  'ladder', 'bridge', 'lighthouse', 'island', 'whale', 'owl', 'frog', 'bear', 'pumpkin', 'carrot', 'sandwich', 'hammer', 'tooth', 'eye',
]
export function pickWord(used = []) {
  const left = PICTIONARY_WORDS.filter((w) => !used.includes(w))
  const pool = left.length ? left : PICTIONARY_WORDS
  return pool[Math.floor(Math.random() * pool.length)]
}
const norm = (t) =>
  ` ${String(t ?? '')
    .toLowerCase()
    .replace(/\[\[[^\]]*\]\]/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `
// Did this text name the word? Plurals and run-together spellings count.
export function pictionaryMatch(text, word) {
  const t = norm(text)
  const w = norm(word).trim()
  if (!w) return false
  const forms = new Set([w, `${w}s`, `${w}es`, w.replace(/s$/, ''), w.replace(/ /g, ''), w.replace(/y$/, 'ies')])
  return [...forms].some((f) => f && t.includes(` ${f} `))
}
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

// ---------- how well do you know me ----------
export function quizPrompt({ aboutThem, name, user, description, notes, chat, invent, platonic }) {
  return `Write 5 multiple-choice questions for a "how well do you know me" quiz. ${aboutThem ? `The questions are about ${name}; ${user} answers them.` : `The questions are about ${user}; ${name} answers them.`}
Use facts from the notes and the chat below${aboutThem ? `, and ${name}'s description` : ''}. ${invent ? `If there aren't enough facts, use details that fit ${name} and would come up between close friends.` : 'Only use facts that are actually stated; if there are fewer than five, write fewer questions (at least two).'}${platonic ? ' Nothing sexual.' : ''}
Each question has 4 short options with exactly one correct, and the wrong ones are believable. Mix the position of the right answer.
Return JSON only: {"questions":[{"q":"question","options":["A","B","C","D"],"answer":0}]}

${aboutThem && description ? `${name}: ${description}\n` : ''}Notes about ${aboutThem ? name : user}:
${notes.length ? notes.map((n) => `- ${n}`).join('\n') : '(none yet)'}

Recent chat:
${chat || '(nothing yet)'}`
}

// ---------- two truths and a lie ----------
export function truthsPrompt({ name, description, notes, invent, platonic, used = [] }) {
  return `Write a round of "two truths and a lie" for ${name}: three short first-person statements (under 15 words each) about ${name}'s life, two true and one believable lie.${invent ? '' : ' The two truths must come from the notes below; only the lie is made up.'}${platonic ? ' Nothing sexual.' : ''} Mix where the lie goes.
Return JSON only: {"statements":["…","…","…"],"lie":0} where lie is the index of the false one.
${used.length ? `\nAlready used in earlier rounds, don't repeat or rephrase these:\n${used.map((u) => `- ${u}`).join('\n')}\n` : ''}
${description ? `${name}: ${description}\n` : ''}What's known about ${name}:
${notes.length ? notes.map((n) => `- ${n}`).join('\n') : '(nothing yet)'}`
}
export function parseTruths(out) {
  const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
  const statements = (j.statements ?? []).map((x) => String(x).trim()).filter(Boolean)
  if (statements.length !== 3 || !Number.isInteger(j.lie) || j.lie < 0 || j.lie > 2) throw new Error('bad round')
  return { statements, lie: j.lie }
}

// ---------- mystery ----------
export const MYSTERY_FLAVORS = [
  { id: 'cozy', icon: '🫖', label: 'Cozy', what: 'a cozy, low-stakes puzzle: something missing, a strange note, a prank, a secret admirer' },
  { id: 'classic', icon: '🕵️', label: 'Whodunit', what: 'a classic whodunit with a handful of suspects, a theft or a disappearance, nothing gory' },
  { id: 'spooky', icon: '🕯️', label: 'Spooky', what: 'an eerie mystery with a rational explanation in the end: odd noises, a locked room, a vanished guest' },
]
export function mysteryPrompt({ name, user, description, flavor, real, platonic, place }) {
  const f = MYSTERY_FLAVORS.find((x) => x.id === flavor) ?? MYSTERY_FLAVORS[0]
  return `Design a short mystery that ${name} sets for ${user} in a texting game. ${name} knows the answer and drops clues while they talk; ${user} has to work it out.
Kind: ${f.what}.${real ? ` ${name} is a real person: keep it everyday and light, nothing criminal.` : ''}${platonic ? ' Nothing sexual or romantic.' : ''} No graphic violence.
It should fit ${name}'s world${place ? ` (${place})` : ''}${description ? `: ${description}` : ''}.
Make it fair: the clues, taken together, point to one answer, and the answer can be said in a sentence.
Return JSON only: {"title":"a short title","setup":"2 or 3 sentences ${name} would text to start it, in their voice","suspects":["name: a few words"],"solution":"who or what, how and why, in one or two sentences","clues":["5 clues, from vague to telling, each under 20 words"]}
Suspects are optional (use 3 or 4 for a whodunit, none if it isn't that kind).`
}
export function parseMystery(out) {
  const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
  const clues = (j.clues ?? []).map((x) => String(x).trim()).filter(Boolean)
  if (!j.title || !j.setup || !j.solution || clues.length < 3) throw new Error('bad mystery')
  return {
    title: String(j.title).slice(0, 80),
    setup: String(j.setup).slice(0, 600),
    suspects: (j.suspects ?? []).map((x) => String(x).trim()).filter(Boolean).slice(0, 5),
    solution: String(j.solution).slice(0, 400),
    plan: clues.slice(0, 6),
  }
}

// ---------- what the character knows about the game ----------
export function gamePrompt(game, user, name, platonic = false) {
  if (game?.kind === 'mystery' && game.status === 'over' && game.solution && Date.now() - (game.endedAt ?? 0) < 180000)
    return game.result === 'you'
      ? `${user} just solved your mystery "${game.title}" (the answer: ${game.solution}). React in character: impressed, a sore loser, or proud of them, and say which clue gave it away.`
      : `${user} gave up on your mystery "${game.title}". The answer: ${game.solution}. Reveal it in your own words and walk them through how the clues fit together.`
  if (!game || game.status === 'over') return null
  switch (game.kind) {
    case 'quiz':
      return game.about === 'you'
        ? `You're taking ${user}'s "how well do you know me" quiz in the app (question ${Math.min((game.i ?? 0) + 1, game.questions?.length || 5)}, ${game.score ?? 0} right so far). Be playful about how well you know them.`
        : `${user} is taking your "how well do you know me" quiz in the app (question ${Math.min((game.i ?? 0) + 1, game.questions?.length || 5)}, ${game.score ?? 0} right so far). Tease or cheer them on, in character. Never give away answers.`
    case 'never':
      if (!game.fingers) return `${user} just put down their last finger in never have I ever, so you won the game. React to their confession and to winning, in character.`
      return `You and ${user} are playing never have I ever by text, five fingers each (${user} has ${game.fingers ?? 5} left, you have ${game.theirs ?? 5}). Take turns. On your turn, say one "Never have I ever…" that's fun and a little revealing${platonic ? ', nothing sexual' : ''}. When ${user} says one, answer honestly in character; if you HAVE done it, add [[FINGER]] (you put a finger down) and tell the story in a line. Be curious about their answers.`
    case 'truths':
      if (game.turn === 'them' && game.statements?.length === 3 && game.guess != null)
        return game.guess === game.lie
          ? `Two truths and a lie: ${user} guessed number ${game.guess + 1} ("${game.statements[game.guess]}") and they're right, that was your lie. React, then tell the real story behind one of your truths in a line or two.`
          : `Two truths and a lie: ${user} guessed number ${game.guess + 1}, but that one's true! Your lie was number ${game.lie + 1} ("${game.statements[game.lie]}"). Gloat a little, then tell the story behind the truth they doubted.`
      if (game.turn === 'you' && game.scored)
        return game.fooled ? `Two truths and a lie: you guessed ${user}'s lie wrong, they fooled you. React in character and ask about the one you got wrong.` : `Two truths and a lie: you spotted ${user}'s lie. React in character and ask about one of their truths.`
      if (game.turn === 'them' && game.statements?.length === 3)
        return `You and ${user} are playing two truths and a lie (score: ${user} ${game.you ?? 0}, you ${game.them ?? 0}). Your three statements are: 1) ${game.statements[0]} 2) ${game.statements[1]} 3) ${game.statements[2]}. The lie is number ${game.lie + 1}. Never reveal or hint which one until ${user} guesses.`
      return `You and ${user} are playing two truths and a lie (score: ${user} ${game.you ?? 0}, you ${game.them ?? 0}). It's ${user}'s turn: when they give three statements, guess which one is the lie, with your reasoning, in character, and commit to one number.`
    case 'mystery': {
      if (!game.solution) return null
      const given = game.clues ?? []
      const left = (game.plan ?? []).filter((p) => !given.some((g) => g.plan === p))
      const last = game.guesses?.at(-1)
      const lastLine = last && Date.now() - last.at < 120000 ? ` ${user} just guessed "${last.text}": ${last.verdict === 'close' ? `that's close but not all of it (${last.why}). Say so, warmly, without giving the rest away.` : `that's wrong (${last.why}). Tease them a little and nudge them.`}` : ''
      return `You're running a mystery for ${user} by text: "${game.title}". The setup you gave: ${game.setup}${game.suspects?.length ? ` Suspects: ${game.suspects.join('; ')}.` : ''}
The secret answer: ${game.solution}. Never say it or hint at it directly unless ${user} solves it or gives up.
Answer their questions in character, as the one who knows. When it helps (when they ask for a clue, seem stuck, or every few messages), work the next clue into your text in your own words and add [[CLUE: the clue in a few words]] so it goes on their clue board.${left.length ? ` Clues still to give, in order: ${left.map((c, i) => `${i + 1}) ${c}`).join(' ')}` : ' You have given every planned clue; you may improvise a small, fair one if they are stuck.'}${given.length ? ` Already given: ${given.map((c) => c.text).join('; ')}.` : ''}${lastLine}`
    }
    case 'pictionary': {
      const score = `round ${game.round ?? 1} of ${game.rounds ?? 4}; score: ${user} ${game.you ?? 0}, you ${game.them ?? 0}`
      const last = game.last && Date.now() - game.last.at < 180000 ? ` Last round: ${game.last.by === 'you' ? `${user} guessed your drawing of "${game.last.word}"` : game.last.by === 'them' ? `you guessed ${user}'s drawing ("${game.last.word}")` : `nobody got "${game.last.word}"`}.` : ''
      if (game.phase === 'between' || game.phase === 'sketching') return `You and ${user} are playing pictionary by text (${score}).${last} React to that in one short text; the next round starts in a moment.`
      if (game.drawer === 'you')
        return game.phase === 'guessing'
          ? `You and ${user} are playing pictionary by text (${score}).${last} ${user} drew something and sent it as a doodle. Look at their latest drawing and guess what it is: one clear guess per text, naming the thing plainly ("is it a …?"), with a playful comment about their art. If they say no, guess something different.`
          : `You and ${user} are playing pictionary by text (${score}).${last} It's ${user}'s turn to draw; they're working on it now. Chat or tease while you wait. Don't guess until you see the drawing.`
      return `You and ${user} are playing pictionary by text (${score}).${last} You drew "${game.word}" (the doodle you sent) and ${user} is guessing. Never say, spell or rhyme the word unless they guess it or give up. React to each guess: warmer, colder, close, way off, and give a small hint if they ask or are stuck.`
    }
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
