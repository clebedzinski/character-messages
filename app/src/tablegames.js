// Batch 10: card games (blackjack, poker, crazy eights) and word games (the
// daily word, word chain, emoji riddles). The moves are made here; the game
// itself lives on the conversation (conv.chatGame) like the other chat games,
// and the character talks about it through gameTalk.
import { completeOnce } from './main.js'
import {
  newDeck,
  bjDeal,
  bjValue,
  bjDealerPlay,
  bjOutcome,
  isBlackjack,
  cardLabel,
  pokerDraw,
  pokerDiscards,
  pokerTheyAct,
  pokerTheyCall,
  pokerCompare,
  pokerName,
  pokerStrength,
  eightsDeal,
  eightsPlayable,
  eightsTheirMove,
  eightsDrawOne,
  suitOf,
  rankOf,
  SUIT_ICON,
  dailyWord,
  wordMarks,
  wordTheirGuess,
  chainCheck,
  chainTheirWord,
  chainLetter,
  riddlePrompt,
  parseRiddles,
  riddleMatch,
} from './cardgames.js'

export const TABLE_GAMES = [
  { id: 'blackjack', icon: '🃏', title: 'Blackjack', blurb: 'They deal. First to 5 hands wins.' },
  { id: 'poker', icon: '♠️', title: 'Poker', blurb: 'Five-card draw for chips. They might be bluffing.' },
  { id: 'eights', icon: '🎴', title: 'Crazy eights', blurb: 'Match the suit or number, eights are wild. Empty your hand first.' },
  { id: 'daily', icon: '🟩', title: 'Daily word', blurb: "Today's five-letter word. Solve it together, taking turns." },
  { id: 'chain', icon: '🔗', title: 'Word chain', blurb: 'Each word starts with the last letter of theirs. First one stuck loses.' },
  { id: 'emoji', icon: '🤔', title: 'Emoji riddles', blurb: 'They spell a film, song or saying in emoji. You guess.' },
]
export const TABLE_IDS = TABLE_GAMES.map((g) => g.id)

const ANTE = 5
const BET = 10
const BJ_TO = 5
const localDay = (t = Date.now()) => new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString().slice(0, 10)
const hand = (cards) => cards.map(cardLabel).join(' ')

// Fresh state for a new game of this kind.
export function tableGameStart(kind) {
  if (kind === 'blackjack') return { ...bjHand(newDeck()), hand: 1, you: 0, them: 0 }
  if (kind === 'poker') return { ...pokerHand(newDeck()), chips: { you: 100 - ANTE, them: 100 - ANTE }, n: 1 }
  if (kind === 'eights') {
    const e = eightsDeal()
    return { deck: e.deck, mine: e.you, theirs: e.them, pile: e.pile, suit: e.suit, turn: 'you', drew: false }
  }
  if (kind === 'daily') return { answer: dailyWord(), day: localDay(), rows: [], turn: 'you' }
  if (kind === 'chain') return { chain: [], turn: 'you' }
  if (kind === 'emoji') return { status: 'loading', riddles: [], i: 0, you: 0, tries: 0, hint: false, used: [] }
  return {}
}
function bjHand(deck) {
  const d = bjDeal(deck)
  // A natural blackjack goes straight to the reveal.
  return { deck: d.deck, mine: d.you, dealer: d.dealer, phase: d.phase === 'done' ? 'dealer' : d.phase, last: null }
}
function pokerHand(deck) {
  const d = [...deck]
  return { deck: d, mine: d.splice(-5), theirs: d.splice(-5), pot: ANTE * 2, phase: 'draw', last: null, theyBet: false, bluff: false }
}

export const OPENERS = {
  blackjack: (u) => `You're dealing blackjack for ${u} (first to ${BJ_TO} hands). Deal them in with one short, playful dealer line.`,
  poker: (u) => `You and ${u} just sat down to five-card draw poker, 100 chips each. One short line of table talk: confident, a little cocky.`,
  eights: (u) => `You're playing crazy eights with ${u}. They go first. One short playful text.`,
  daily: (u) => `You and ${u} are solving today's five-letter word puzzle together, taking turns guessing. You don't know the word either. One short excited text; ${u} guesses first.`,
  chain: (u) => `You and ${u} are playing word chain: each word has to start with the last letter of the one before. ${u} starts. One short text: game on.`,
  emoji: (u) => `You're about to give ${u} emoji riddles to solve (films, songs, sayings). One short teasing text while you think of them.`,
}

export function useTableGames({ core, s, setGame, gameTalk, finishGame, systemLine, sleep }) {
  const game = (convId, kind) => {
    const g = core.findConversation(convId)?.chatGame
    return g && g.kind === kind && g.status !== 'over' ? g : null
  }
  const nameOf = (g) => core.findCharacter(g.characterId)?.name.split(' ')[0] ?? 'They'
  const sometimes = (p) => Math.random() < p

  // ---------- blackjack ----------
  async function bjSettle(convId) {
    const g = game(convId, 'blackjack')
    // Each hand is settled once.
    if (!g || g.phase === 'done') return
    let { dealer, deck } = g
    if (bjValue(g.mine).total <= 21 && !isBlackjack(g.mine)) ({ dealer, deck } = bjDealerPlay(dealer, deck))
    const r = bjOutcome(g.mine, dealer)
    const you = g.you + Number(r.who === 'you')
    const them = g.them + Number(r.who === 'them')
    await setGame(convId, { dealer, deck, phase: 'done', last: r, you, them })
    const u = core.userNameFor(convId)
    if (you >= BJ_TO || them >= BJ_TO) return finishGame(convId, you > them ? 'you' : 'them', `${you}–${them}`)
    const big = r.why === 'blackjack' || r.why === 'bust' || r.why === 'dealer bust'
    if (big || sometimes(0.45))
      gameTalk(
        convId,
        g.characterId,
        `You're dealing blackjack for ${u}. That hand: ${u} had ${hand(g.mine)} (${bjValue(g.mine).total}), you had ${hand(dealer)} (${bjValue(dealer).total}). ${r.who === 'you' ? `${u} won it (${r.why})` : r.who === 'them' ? `The house won (${r.why})` : 'A push'}. Hands: ${u} ${you}, you ${them}. One short dealer text, in character.`,
      )
  }
  async function bjHit(convId) {
    const g = game(convId, 'blackjack')
    if (!g || g.phase !== 'you') return
    const deck = [...g.deck]
    const mine = [...g.mine, deck.pop()]
    const over = bjValue(mine).total >= 21
    await setGame(convId, { deck, mine, ...(over ? { phase: 'dealer' } : {}) })
    if (over) {
      await sleep(400)
      await bjSettle(convId)
    }
  }
  async function bjStand(convId) {
    const g = game(convId, 'blackjack')
    if (!g || g.phase !== 'you') return
    await setGame(convId, { phase: 'dealer' })
    await sleep(500)
    await bjSettle(convId)
  }
  async function bjNext(convId) {
    const g = game(convId, 'blackjack')
    if (!g || g.phase !== 'done') return
    const d = bjHand(g.deck.length > 15 ? g.deck : newDeck())
    await setGame(convId, { ...d, hand: g.hand + 1 })
    if (d.phase === 'dealer') await bjSettle(convId)
  }

  // ---------- poker ----------
  async function pokerShowdown(convId) {
    const g = game(convId, 'poker')
    if (!g) return
    const cmp = pokerCompare(g.mine, g.theirs)
    const who = cmp > 0 ? 'you' : cmp < 0 ? 'them' : 'split'
    const chips = { ...g.chips }
    if (who === 'split') {
      chips.you += g.pot / 2
      chips.them += g.pot / 2
    } else chips[who] += g.pot
    const last = { who, pot: g.pot, yours: pokerName(g.mine), theirs: pokerName(g.theirs), shown: true, bluff: g.bluff }
    await setGame(convId, { chips, pot: 0, phase: 'done', last })
    const u = core.userNameFor(convId)
    gameTalk(
      convId,
      g.characterId,
      `Poker showdown with ${u}: they had ${pokerName(g.mine)} (${hand(g.mine)}), you had ${pokerName(g.theirs)} (${hand(g.theirs)})${g.bluff ? ', and you were bluffing' : ''}. ${who === 'you' ? `${u} takes the ${g.pot}-chip pot` : who === 'them' ? `You take the ${g.pot}-chip pot` : 'Split pot'}. Chips: ${u} ${chips.you}, you ${chips.them}. One short text at the table, in character${g.bluff && who === 'them' ? ' (gloat that the bluff worked, or just smirk)' : g.bluff ? ' (caught bluffing: own it with style)' : ''}.`,
    )
    if (chips.you < ANTE + BET || chips.them < ANTE + BET) return finishGame(convId, chips.you > chips.them ? 'you' : 'them', `${chips.you}–${chips.them} chips`, { quiet: true })
  }
  async function pokerFold(convId, who) {
    const g = game(convId, 'poker')
    if (!g) return
    const winner = who === 'you' ? 'them' : 'you'
    const chips = { ...g.chips, [winner]: g.chips[winner] + g.pot }
    await setGame(convId, { chips, pot: 0, phase: 'done', last: { who: winner, pot: g.pot, folded: who, shown: false, bluff: g.bluff } })
    const u = core.userNameFor(convId)
    gameTalk(
      convId,
      g.characterId,
      who === 'you'
        ? `${u} folded to your bet in poker. You take ${g.pot} chips${g.bluff ? ' and you were bluffing with a weak hand. Keep a poker face: don’t admit it, just tease' : ' with a real hand'}. One short text.`
        : `You folded in poker, so ${u} takes ${g.pot} chips. One short text: grumble, or pretend you had nothing anyway.`,
    )
    if (chips.you < ANTE + BET || chips.them < ANTE + BET) return finishGame(convId, chips.you > chips.them ? 'you' : 'them', `${chips.you}–${chips.them} chips`, { quiet: true })
  }
  // You swap the cards you picked; they swap theirs and act first.
  async function pokerSwap(convId, discards) {
    const g = game(convId, 'poker')
    if (!g || g.phase !== 'draw') return
    const me = pokerDraw(g.mine, discards.slice(0, 3), g.deck)
    const theirDiscards = pokerDiscards(g.theirs)
    const them = pokerDraw(g.theirs, theirDiscards, me.deck)
    await setGame(convId, { mine: me.hand, theirs: them.hand, deck: them.deck, phase: 'acting', swapped: { you: discards.length, them: theirDiscards.length } })
    await sleep(700)
    const c = core.findCharacter(g.characterId)
    const act = pokerTheyAct(them.hand, { bold: /bold|cocky|reckless|wild|confident|risk/i.test(`${c?.description} ${c?.persona}`.slice(0, 2000)) ? 0.8 : 0.3 })
    const u = core.userNameFor(convId)
    if (act.act === 'bet') {
      await setGame(convId, { phase: 'respond', theyBet: true, bluff: act.bluff, pot: g.pot + BET, chips: { ...g.chips, them: g.chips.them - BET } })
      gameTalk(
        convId,
        g.characterId,
        `Poker with ${u}: you drew ${theirDiscards.length} and now you bet ${BET} chips. ${act.bluff ? 'Your hand is weak: you are bluffing. Sell it with confidence; never admit it.' : `Your hand is strong (${pokerName(them.hand)}). Play it cool so they call.`} One short line of table talk; don't say what you hold.`,
      )
    } else await setGame(convId, { phase: 'bet', theyBet: false, bluff: false })
  }
  async function pokerCall(convId) {
    const g = game(convId, 'poker')
    if (!g || g.phase !== 'respond') return
    await setGame(convId, { chips: { ...g.chips, you: g.chips.you - BET }, pot: g.pot + BET })
    await pokerShowdown(convId)
  }
  async function pokerCheck(convId) {
    const g = game(convId, 'poker')
    if (!g || g.phase !== 'bet') return
    await pokerShowdown(convId)
  }
  async function pokerBet(convId) {
    const g = game(convId, 'poker')
    if (!g || g.phase !== 'bet') return
    const chips = { ...g.chips, you: g.chips.you - BET }
    await setGame(convId, { chips, pot: g.pot + BET, phase: 'acting' })
    await sleep(700)
    if (pokerTheyCall(g.theirs)) {
      await setGame(convId, { chips: { ...chips, them: chips.them - BET }, pot: g.pot + BET * 2 })
      await pokerShowdown(convId)
    } else {
      await setGame(convId, { pot: g.pot + BET })
      await pokerFold(convId, 'them')
    }
  }
  async function pokerNext(convId) {
    const g = game(convId, 'poker')
    if (!g || g.phase !== 'done') return
    await setGame(convId, { ...pokerHand(newDeck()), chips: { you: g.chips.you - ANTE, them: g.chips.them - ANTE }, n: (g.n ?? 1) + 1, swapped: null })
  }

  // ---------- crazy eights ----------
  async function eightsWin(convId, who) {
    const g = core.findConversation(convId)?.chatGame
    await finishGame(convId, who, who === 'you' ? `${nameOf(g)} had ${g.theirs.length} left` : `you had ${g.mine.length} left`)
  }
  async function eightsTheirTurn(convId) {
    await sleep(700)
    let g = game(convId, 'eights')
    if (!g || g.turn !== 'them') return
    let { deck, pile, theirs } = g
    let move = eightsTheirMove(theirs, pile.at(-1), g.suit)
    let drew = 0
    // They draw up to three, playing as soon as they can.
    while (move.draw && drew < 3) {
      const d = eightsDrawOne(deck, pile)
      if (!d.card) break
      deck = d.deck
      pile = d.pile
      theirs = [...theirs, d.card]
      drew += 1
      move = eightsTheirMove(theirs, pile.at(-1), g.suit)
    }
    if (move.play) {
      theirs = theirs.filter((c) => c !== move.play)
      pile = [...pile, move.play]
      await setGame(convId, { deck, pile, theirs, suit: move.suit, turn: 'you', drew: false, said: `${drew ? `drew ${drew}, ` : ''}played ${cardLabel(move.play)}${rankOf(move.play) === '8' ? `, called ${SUIT_ICON[move.suit]}` : ''}` })
      const u = core.userNameFor(convId)
      if (!theirs.length) return eightsWin(convId, 'them')
      if (theirs.length === 1) gameTalk(convId, g.characterId, `Crazy eights with ${u}: you're down to your last card! One short gloating text.`)
      else if (rankOf(move.play) === '8' && sometimes(0.6)) gameTalk(convId, g.characterId, `Crazy eights with ${u}: you just played a wild 8 and changed the suit to ${{ S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' }[move.suit]}. One short smug text.`)
      else if (g.mine.length === 1 && sometimes(0.7)) gameTalk(convId, g.characterId, `Crazy eights: ${u} has one card left. One short text: nervous, or trying to rattle them.`)
    } else await setGame(convId, { deck, pile, theirs, turn: 'you', drew: false, said: `drew ${drew} and passed` })
  }
  async function eightsPlay(convId, card, suit) {
    const g = game(convId, 'eights')
    if (!g || g.turn !== 'you' || !g.mine.includes(card) || !eightsPlayable(card, g.pile.at(-1), g.suit)) return
    const mine = g.mine.filter((c) => c !== card)
    await setGame(convId, { mine, pile: [...g.pile, card], suit: rankOf(card) === '8' ? suit || suitOf(card) : suitOf(card), turn: 'them', said: '' })
    if (!mine.length) return eightsWin(convId, 'you')
    await eightsTheirTurn(convId)
  }
  async function eightsDraw(convId) {
    const g = game(convId, 'eights')
    if (!g || g.turn !== 'you' || g.drew) return
    const d = eightsDrawOne(g.deck, g.pile)
    if (!d.card) return eightsPass(convId)
    await setGame(convId, { deck: d.deck, pile: d.pile, mine: [...g.mine, d.card], drew: true })
  }
  async function eightsPass(convId) {
    const g = game(convId, 'eights')
    if (!g || g.turn !== 'you') return
    await setGame(convId, { turn: 'them', drew: false })
    await eightsTheirTurn(convId)
  }

  // ---------- daily word ----------
  async function dailyEnd(convId, solved) {
    const g = core.findConversation(convId)?.chatGame
    if (!g) return
    const n = g.rows.length
    await setGame(convId, { status: 'over', result: solved ? 'you' : 'draw', detail: solved ? `${n}/6` : 'missed' })
    const first = nameOf(g)
    const board = g.rows.map((r) => r.marks.replace(/g/g, '🟩').replace(/y/g, '🟨').replace(/\./g, '⬜')).join('\n')
    await systemLine(convId, `🟩 Daily word ${g.day}: ${solved ? `you and ${first} got ${g.answer.toUpperCase()} in ${n}/6` : `the word was ${g.answer.toUpperCase()}`}\n${board}`, { gameLine: true })
    const days = { ...(s().dailyWords ?? {}), [g.day]: { solved, tries: n } }
    core.commitSettings({ ...s(), dailyWords: Object.fromEntries(Object.entries(days).slice(-60)) })
    const u = core.userNameFor(convId)
    const solver = g.rows.at(-1)?.by
    gameTalk(convId, g.characterId, solved ? `You and ${u} solved today's word, ${g.answer.toUpperCase()}, in ${n}/6 (${solver === 'them' ? 'you got the final guess' : `${u} got the final guess`}). One short happy text.` : `You and ${u} didn't get today's word: it was ${g.answer.toUpperCase()}. One short text: groan, or blame the puzzle.`)
    if (solved) core.noteEvent?.('game-win')
  }
  async function dailyGuess(convId, word) {
    const g = game(convId, 'daily')
    const w = String(word ?? '').toLowerCase().trim()
    if (!g || g.turn !== 'you' || !/^[a-z]{5}$/.test(w)) return 'Five letters'
    if (g.rows.some((r) => r.guess === w)) return 'Already tried'
    let rows = [...g.rows, { guess: w, marks: wordMarks(w, g.answer), by: 'you' }]
    await setGame(convId, { rows, turn: 'them' })
    if (w === g.answer) return dailyEnd(convId, true)
    if (rows.length >= 6) return dailyEnd(convId, false)
    await sleep(900)
    if (!game(convId, 'daily')) return ''
    const theirs = wordTheirGuess(rows)
    rows = [...rows, { guess: theirs, marks: wordMarks(theirs, g.answer), by: 'them' }]
    await setGame(convId, { rows, turn: 'you' })
    if (theirs === g.answer) return dailyEnd(convId, true)
    if (rows.length >= 6) return dailyEnd(convId, false)
    const u = core.userNameFor(convId)
    const greens = rows.at(-1).marks.split('').filter((m) => m === 'g').length
    if (sometimes(0.7)) gameTalk(convId, g.characterId, `Solving today's five-letter word with ${u}: you just guessed ${theirs.toUpperCase()} (${greens} letters in the right spot; colors so far: ${rows.map((r) => `${r.guess.toUpperCase()} ${r.marks}`).join(', ')}; g = right spot, y = in the word). You don't know the answer. One short text about your guess or what letters you think are left. Never claim to know the word.`)
    return ''
  }

  // ---------- word chain ----------
  async function chainPlay(convId, word) {
    const g = game(convId, 'chain')
    if (!g || g.turn !== 'you') return 'Wait for them'
    const err = chainCheck(word, g.chain)
    if (err) return err
    const chain = [...g.chain, { word: word.toLowerCase().trim(), by: 'you' }]
    await setGame(convId, { chain, turn: 'them' })
    await sleep(800 + Math.random() * 700)
    if (!game(convId, 'chain')) return ''
    const theirs = chainTheirWord(chain)
    const u = core.userNameFor(convId)
    if (!theirs) {
      await setGame(convId, { chain })
      await finishGame(convId, 'you', `${chain.length} words`)
      return ''
    }
    const next = [...chain, { word: theirs, by: 'them' }]
    await setGame(convId, { chain: next, turn: 'you' })
    if (next.length % 6 === 0 || sometimes(0.15)) gameTalk(convId, g.characterId, `Word chain with ${u}: you just played "${theirs}" (${next.length} words so far). ${u} needs a word starting with "${chainLetter(theirs).toUpperCase()}". One short trash-talk text.`)
    return ''
  }
  async function chainStuck(convId) {
    const g = game(convId, 'chain')
    if (g) await finishGame(convId, 'them', `${g.chain.length} words`)
  }

  // ---------- emoji riddles ----------
  async function loadRiddles(convId) {
    const g = game(convId, 'emoji')
    if (!g) return
    await setGame(convId, { status: 'loading' })
    try {
      const out = await completeOnce(s(), 'You write emoji riddles. Reply with JSON only.', riddlePrompt(g.used ?? []), 700, {
        temperature: 0.9,
        maxAttempts: 4,
        validate: (v) => {
          try {
            return parseRiddles(v).length >= 3
          } catch {
            return false
          }
        },
      })
      await setGame(convId, { status: 'playing', riddles: parseRiddles(out), i: 0, tries: 0, hint: false })
    } catch (err) {
      await setGame(convId, { status: 'failed' })
      core.fail(err)
    }
  }
  async function riddleNext(convId, g, patch) {
    const i = g.i + 1
    if (i >= g.riddles.length) {
      const you = patch.you ?? g.you
      await setGame(convId, patch)
      return finishGame(convId, you * 2 >= g.riddles.length ? 'you' : 'them', `${you}/${g.riddles.length}`)
    }
    await setGame(convId, { ...patch, i, tries: 0, hint: false, reveal: null })
  }
  async function riddleGuess(convId, guess) {
    const g = game(convId, 'emoji')
    const r = g?.riddles[g.i]
    if (!r || !String(guess ?? '').trim()) return ''
    const u = core.userNameFor(convId)
    if (riddleMatch(guess, r.answer)) {
      const you = g.you + 1
      await setGame(convId, { you, reveal: { answer: r.answer, got: true } })
      if (sometimes(0.5)) gameTalk(convId, g.characterId, `${u} solved your emoji riddle ${r.emoji} (${r.answer}). One short text.`)
      await sleep(1200)
      await riddleNext(convId, { ...g, you }, { you })
      return 'right'
    }
    const tries = g.tries + 1
    if (tries >= 3) return riddleSkip(convId)
    await setGame(convId, { tries })
    return 'wrong'
  }
  async function riddleSkip(convId) {
    const g = game(convId, 'emoji')
    const r = g?.riddles[g.i]
    if (!r) return ''
    await setGame(convId, { reveal: { answer: r.answer, got: false } })
    await sleep(1600)
    await riddleNext(convId, g, {})
    return 'skipped'
  }
  async function riddleHint(convId) {
    const g = game(convId, 'emoji')
    if (g) await setGame(convId, { hint: true })
  }

  // Right after a game starts.
  async function tableAfterStart(convId, kind) {
    if (kind === 'blackjack' && game(convId, 'blackjack')?.phase === 'dealer') await bjSettle(convId)
    if (kind === 'emoji') await loadRiddles(convId)
  }
  // Ending a game early: who's ahead wins.
  async function tableResign(convId, g) {
    if (g.kind === 'blackjack') return finishGame(convId, g.you > g.them ? 'you' : g.them > g.you ? 'them' : 'draw', `${g.you}–${g.them}`)
    if (g.kind === 'poker') return finishGame(convId, g.chips.you > g.chips.them ? 'you' : g.chips.them > g.chips.you ? 'them' : 'draw', `${g.chips.you}–${g.chips.them} chips`)
    if (g.kind === 'eights') return finishGame(convId, 'them', 'you quit')
    if (g.kind === 'daily') return dailyEnd(convId, false)
    if (g.kind === 'chain') return chainStuck(convId)
    if (g.kind === 'emoji') return finishGame(convId, g.you * 2 >= (g.riddles.length || 5) ? 'you' : 'them', `${g.you}/${g.riddles.length || 5}`)
  }

  return {
    bjHit,
    bjStand,
    bjNext,
    pokerSwap,
    pokerCall,
    pokerCheck,
    pokerBet,
    pokerFold: (convId) => pokerFold(convId, 'you'),
    pokerNext,
    eightsPlay,
    eightsDraw,
    eightsPass,
    dailyGuess,
    chainPlay,
    chainStuck,
    loadRiddles,
    riddleGuess,
    riddleSkip,
    riddleHint,
    tableResign,
    tableAfterStart,
  }
}
