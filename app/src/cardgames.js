// Batch 10: card games and word games you play with a character in a chat.
// Rules and the character's moves live here, with no React and no AI, so
// they stay quick and fair; life.js keeps the state on the conversation and
// has the character deal, bluff and trash-talk.

// ---------- cards ----------
export const SUITS = ['S', 'H', 'D', 'C']
export const SUIT_ICON = { S: '♠', H: '♥', D: '♦', C: '♣' }
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
export const rankOf = (card) => card.slice(0, -1)
export const suitOf = (card) => card.slice(-1)
export const rankValue = (r) => RANKS.indexOf(r) + 2
export const isRed = (card) => suitOf(card) === 'H' || suitOf(card) === 'D'
export const cardLabel = (card) => `${rankOf(card)}${SUIT_ICON[suitOf(card)]}`

export function newDeck(rand = Math.random) {
  const deck = SUITS.flatMap((s) => RANKS.map((r) => `${r}${s}`))
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return deck
}

// ---------- blackjack ----------
export function bjValue(cards) {
  let total = 0
  let aces = 0
  for (const c of cards) {
    const r = rankOf(c)
    if (r === 'A') {
      aces += 1
      total += 11
    } else total += ['J', 'Q', 'K'].includes(r) ? 10 : Number(r)
  }
  while (total > 21 && aces) {
    total -= 10
    aces -= 1
  }
  return { total, soft: aces > 0 }
}
export const isBlackjack = (cards) => cards.length === 2 && bjValue(cards).total === 21
export function bjDeal(deck = newDeck()) {
  const d = [...deck]
  const you = [d.pop(), d.pop()]
  const dealer = [d.pop(), d.pop()]
  return { deck: d, you, dealer, phase: isBlackjack(you) || isBlackjack(dealer) ? 'done' : 'you' }
}
// The dealer draws to 17 and stands on soft 17.
export function bjDealerPlay(dealer, deck) {
  const d = [...deck]
  const hand = [...dealer]
  while (bjValue(hand).total < 17) hand.push(d.pop())
  return { dealer: hand, deck: d }
}
export function bjOutcome(you, dealer) {
  const y = bjValue(you).total
  const t = bjValue(dealer).total
  if (isBlackjack(you) && !isBlackjack(dealer)) return { who: 'you', why: 'blackjack' }
  if (isBlackjack(dealer) && !isBlackjack(you)) return { who: 'them', why: 'blackjack' }
  if (y > 21) return { who: 'them', why: 'bust' }
  if (t > 21) return { who: 'you', why: 'dealer bust' }
  if (y > t) return { who: 'you', why: `${y} beats ${t}` }
  if (t > y) return { who: 'them', why: `${t} beats ${y}` }
  return { who: 'push', why: `both ${y}` }
}

// ---------- poker (five-card draw, heads up) ----------
const HAND_NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush']
// Returns a comparable score: [category, ...tiebreak ranks].
export function pokerScore(hand) {
  const vals = hand.map((c) => rankValue(rankOf(c))).sort((a, b) => b - a)
  const counts = new Map()
  for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1)
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])
  const flush = hand.every((c) => suitOf(c) === suitOf(hand[0]))
  const uniq = [...new Set(vals)]
  let straightHigh = 0
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0]
    else if (uniq.join() === '14,5,4,3,2') straightHigh = 5
  }
  const order = groups.map(([v]) => v)
  if (straightHigh && flush) return [8, straightHigh]
  if (groups[0][1] === 4) return [7, ...order]
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...order]
  if (flush) return [5, ...vals]
  if (straightHigh) return [4, straightHigh]
  if (groups[0][1] === 3) return [3, ...order]
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...order]
  if (groups[0][1] === 2) return [1, ...order]
  return [0, ...vals]
}
export const pokerName = (hand) => HAND_NAMES[pokerScore(hand)[0]]
export function pokerCompare(a, b) {
  const x = pokerScore(a)
  const y = pokerScore(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}
// How good a hand is, 0 to 1, for the character's betting.
export function pokerStrength(hand) {
  const [cat, top] = pokerScore(hand)
  return Math.min(1, cat / 6 + (top ?? 0) / 100)
}
// Which cards they swap: keep pairs and better, or four to a flush; else keep the two highest.
export function pokerDiscards(hand) {
  const [cat] = pokerScore(hand)
  if (cat >= 4) return []
  const bySuit = new Map()
  for (const c of hand) bySuit.set(suitOf(c), [...(bySuit.get(suitOf(c)) ?? []), c])
  const four = [...bySuit.values()].find((g) => g.length === 4)
  if (four && cat < 1) return hand.filter((c) => !four.includes(c))
  if (cat >= 1) {
    const counts = new Map()
    for (const c of hand) counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1)
    return hand.filter((c) => counts.get(rankOf(c)) === 1).slice(0, 3)
  }
  return [...hand].sort((a, b) => rankValue(rankOf(a)) - rankValue(rankOf(b))).slice(0, 3)
}
export function pokerDraw(hand, discards, deck) {
  const d = [...deck]
  return { hand: hand.map((c) => (discards.includes(c) ? d.pop() : c)), deck: d }
}
// Bet or check, and sometimes bluff. bold: 0..1 from their personality.
export function pokerTheyAct(hand, { rand = Math.random, bold = 0.3 } = {}) {
  const st = pokerStrength(hand)
  if (st >= 0.45) return { act: 'bet', bluff: false }
  if (rand() < 0.12 + bold * 0.25) return { act: 'bet', bluff: true }
  return { act: 'check', bluff: false }
}
export function pokerTheyCall(hand, { rand = Math.random } = {}) {
  const st = pokerStrength(hand)
  return st >= 0.2 || rand() < 0.25
}

// ---------- crazy eights ----------
export function eightsDeal(deck = newDeck()) {
  const d = [...deck]
  const you = d.splice(-7)
  const them = d.splice(-7)
  // The first card up is never an 8.
  let i = d.length - 1
  while (rankOf(d[i]) === '8') i -= 1
  const [top] = d.splice(i, 1)
  return { deck: d, you, them, pile: [top], suit: suitOf(top), turn: 'you' }
}
export const eightsPlayable = (card, top, suit) => rankOf(card) === '8' || suitOf(card) === suit || rankOf(card) === rankOf(top)
export function eightsBestSuit(hand) {
  const n = Object.fromEntries(SUITS.map((s) => [s, 0]))
  for (const c of hand) if (rankOf(c) !== '8') n[suitOf(c)] += 1
  return SUITS.reduce((a, b) => (n[b] > n[a] ? b : a), SUITS[0])
}
// Their move: a matching card (keeping eights for later), else an eight, else draw.
export function eightsTheirMove(hand, top, suit) {
  const ok = hand.filter((c) => eightsPlayable(c, top, suit))
  const plain = ok.filter((c) => rankOf(c) !== '8')
  if (plain.length) {
    // The card whose suit they hold most of, so they keep options.
    const best = eightsBestSuit(hand)
    const pick = plain.find((c) => suitOf(c) === best) ?? plain.sort((a, b) => rankValue(rankOf(b)) - rankValue(rankOf(a)))[0]
    return { play: pick, suit: suitOf(pick) }
  }
  if (ok.length) return { play: ok[0], suit: eightsBestSuit(hand.filter((c) => c !== ok[0])) }
  return { draw: true }
}
// Draws one, reshuffling the pile under the top card when the deck runs out.
export function eightsDrawOne(deck, pile, rand = Math.random) {
  let d = [...deck]
  let p = [...pile]
  if (!d.length && p.length > 1) {
    const top = p.pop()
    d = p
    for (let i = d.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[d[i], d[j]] = [d[j], d[i]]
    }
    p = [top]
  }
  return { card: d.pop() ?? null, deck: d, pile: p }
}

// ---------- word games ----------
// Five-letter words for the daily word (common, no plurals or names).
export const DAILY_WORDS = `about above actor acute adapt admit adopt adult after again agent agree ahead alarm album alert alien align alive allow alone along alter amber amend among angel anger angle angry ankle apart apple apply arena argue arise armor aroma array arrow aside asset audio audit avoid awake award aware awful bacon badge baker basic basin batch beach beard beast begin being belly below bench berry birth black blade blame bland blank blast blaze bleak blend bless blind blink bliss block bloom blush board boast bonus boost booth bound brain brake brand brave bread break breed brick bride brief bring brisk broad brook broom brown brush buddy build bunch burst cabin cable camel candy canoe cargo carry carve catch cause cedar chain chair chalk charm chart chase cheap check cheek cheer chess chest chief child chill choir chord civic claim clash class clean clear clerk click cliff climb cling clock close cloth cloud clown coach coast cocoa color comet coral couch count court cover crack craft crane crash crazy cream creek crisp crowd crown crumb crush curve cycle daily dairy dance dealt death debut decay delay delta dense depth diary dizzy dodge dough draft drain drama dream dress drift drill drink drive eager eagle early earth easel eight elbow elder elite email empty enjoy enter equal error essay event every exact exist extra fable faint fairy faith false fancy feast fence ferry fever fiber field fiery fifty fight final flame flash fleet flesh float flock flood floor flour fluid flute focus foggy force forge forth forty forum found frame fresh front frost fruit fudge funny fuzzy giant given glass gleam glide globe glory glove grace grade grain grand grant grape graph grass grave great greed green greet grill grind groan group grove guard guess guest guide habit happy harsh haven heart heavy hedge hello hippo hobby honey honor horse hotel house human humor hurry ideal image index inner input irony issue ivory jelly jewel joint jolly judge juice juicy kayak knife knock label laser laugh layer lemon level light lilac limit linen lobby local lodge logic loose lucky lunar lunch magic major mango maple march match mayor medal melon mercy merit merry metal meter might minor mirth model moist money month moose moral motor mount mouse mouth movie muddy music naive nerve never night noble noise north novel nurse ocean offer often olive onion opera orbit order organ other otter outer owner paint panel panic paper party pasta patch peace peach pearl pedal penny perch phase phone photo piano piece pilot pinch pitch pixel pizza place plain plane plant plate plaza plush point polar porch pouch power press price pride prime print prize proof proud prune pulse punch puppy purse quest quick quiet quilt quote radar radio raise rally ranch range rapid raven reach react ready realm rebel relax relay reply rider ridge rifle right rival river roast robin robot rocky rough round route royal ruler rural rusty saint salad salon sandy sauce scale scarf scene scent scoop score scout sense serve seven shade shake shape share shark sharp sheep shelf shell shift shine shirt shock shore short shout shrub sight silly since skate skill skirt skull slate sleep slice slide slope smart smell smile smoke snack snake solar solid solve sound space spare spark speak spell spend spice spine spoon sport spray squad stack staff stage stain stair stamp stand start state steak steam steel steep stick still stone stool storm story stove straw strip study style sugar suite sunny super surge swamp sweet swift swing sword table taste teach tempo thank theme thick thing think three throw thumb tiger tight timer toast today token topic torch total touch tower track trade trail train treat trend trial tribe trick trust truth tulip twist ultra uncle under unity until upper upset urban usual valid value vapor vault venue verse video vigor vinyl viola virus visit vital vivid vocal voice wagon waltz watch water whale wheat wheel whirl whole witty woman world worry worth wrist write yacht young youth zebra`.split(' ')

const dayIndex = (t = Date.now()) => {
  const d = new Date(t)
  return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 0, 1)) / 86400e3)
}
// The same word for everyone on the same day, a different one each day.
export function dailyWord(t = Date.now()) {
  const i = dayIndex(t)
  const n = DAILY_WORDS.length
  return DAILY_WORDS[(((i * 7919) % n) + n) % n]
}
// Wordle colors: 'g' right spot, 'y' in the word, '.' not in it. Repeated
// letters count only as often as the word has them.
export function wordMarks(guess, answer) {
  const g = guess.toLowerCase().split('')
  const a = answer.toLowerCase().split('')
  const marks = Array(g.length).fill('.')
  const left = new Map()
  g.forEach((ch, i) => {
    if (a[i] === ch) marks[i] = 'g'
    else left.set(a[i], (left.get(a[i]) ?? 0) + 1)
  })
  g.forEach((ch, i) => {
    if (marks[i] === 'g') return
    if ((left.get(ch) ?? 0) > 0) {
      marks[i] = 'y'
      left.set(ch, left.get(ch) - 1)
    }
  })
  return marks.join('')
}
// The words still possible after these guesses.
export function wordCandidates(rows, words = DAILY_WORDS) {
  return words.filter((w) => rows.every((r) => wordMarks(r.guess, w) === r.marks))
}
// Their guess: a word that fits everything so far (a little random, so they
// feel like a person, not a solver).
export function wordTheirGuess(rows, rand = Math.random) {
  const used = new Set(rows.map((r) => r.guess))
  const fits = wordCandidates(rows).filter((w) => !used.has(w))
  if (fits.length) return fits[Math.floor(rand() * Math.min(fits.length, 6))]
  const any = DAILY_WORDS.filter((w) => !used.has(w))
  return any[Math.floor(rand() * any.length)]
}

// Word chain: each word starts with the last letter of the one before.
export const CHAIN_WORDS = [...new Set(`${DAILY_WORDS.join(' ')} acorn airport alligator anchor antelope apricot avocado badger balloon banana bicycle blanket blizzard butterfly cactus camera candle carpet castle caterpillar cherry chimney chocolate cinnamon coconut compass cookie crayon cricket crocodile cucumber dandelion diamond dinosaur dolphin donkey dragon dumpling eclipse eggplant elephant emerald engine envelope falcon feather firework flamingo football fountain galaxy garden garlic giraffe glacier goblin gorilla guitar hammock hamster harbor harvest hedgehog helicopter honeybee hurricane iceberg igloo iguana island jacket jaguar jasmine jellyfish jigsaw jungle kangaroo kettle keyboard kitten koala ladder lantern lavender leopard lighthouse lizard lobster lollipop magnet mammoth marble meadow meteor mitten monkey mosquito mountain mushroom napkin necklace nectar nightingale noodle notebook nutmeg octopus orange orchid ostrich oyster pajamas panda parrot peacock pebble pelican penguin pepper pickle pillow pineapple planet popcorn potato pretzel pumpkin puzzle rabbit raccoon rainbow raspberry reindeer rhubarb rocket saddle sailboat salmon sandal sardine satellite saxophone scarecrow scorpion seahorse shamrock skeleton snowflake spaghetti spider squirrel starfish strawberry submarine sunflower swallow tadpole teapot telescope thunder tomato tornado tortoise trumpet tunnel turkey turtle umbrella unicorn universe vampire vanilla velvet violin volcano waffle walnut walrus wardrobe watermelon whistle wizard wombat xylophone yogurt zeppelin zucchini`.split(' '))]
export const chainLetter = (word) => (word.toLowerCase().match(/[a-z](?=[^a-z]*$)/)?.[0] ?? '')
export function chainCheck(word, chain) {
  const w = String(word ?? '').toLowerCase().trim()
  if (!/^[a-z]{3,}$/.test(w)) return 'One word, letters only, at least 3 long'
  const last = chain.at(-1)
  if (last && w[0] !== chainLetter(last.word)) return `It has to start with "${chainLetter(last.word).toUpperCase()}"`
  if (chain.some((x) => x.word === w)) return 'Already used'
  return ''
}
// Their word, or null when they're stuck (more likely the longer it goes).
export function chainTheirWord(chain, rand = Math.random) {
  const letter = chainLetter(chain.at(-1)?.word ?? 'a')
  const used = new Set(chain.map((x) => x.word))
  const ok = CHAIN_WORDS.filter((w) => w[0] === letter && !used.has(w))
  const stuck = Math.min(0.5, Math.max(0, (chain.length - 12) * 0.04))
  if (!ok.length || rand() < stuck) return null
  return ok[Math.floor(rand() * ok.length)]
}

// Emoji riddles.
export function riddlePrompt(used = []) {
  return `Write 5 emoji riddles: a famous film, song, book, show, saying or thing, spelled out only in emoji. Mix the categories, keep them guessable, and make each one clever.${used.length ? ` Don't repeat these: ${used.join(', ')}.` : ''}
Reply with JSON only: {"riddles":[{"emoji":"3 to 6 emoji","answer":"the answer","category":"film|song|book|show|saying|thing","hint":"a short hint that doesn't give it away"}]}`
}
export function parseRiddles(text) {
  const raw = String(text ?? '')
  const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
  return (j.riddles ?? [])
    .map((r) => ({ emoji: String(r.emoji ?? '').trim().slice(0, 40), answer: String(r.answer ?? '').trim().slice(0, 80), category: String(r.category ?? '').trim().slice(0, 12), hint: String(r.hint ?? '').trim().slice(0, 120) }))
    .filter((r) => r.emoji && r.answer)
    .slice(0, 5)
}
const words = (t) =>
  String(t ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !['the', 'a', 'an', 'of', 'and', 'to', 'in', 'on'].includes(w))
// Close enough: most of the answer's words are in the guess.
export function riddleMatch(guess, answer) {
  const a = words(answer)
  const g = new Set(words(guess).map((w) => w.replace(/s$/, '')))
  if (!a.length) return false
  // "spiderman" for "Spider-Man", "lionking" for "The Lion King".
  if (words(guess).join('') === a.join('')) return true
  const hit = a.filter((w) => g.has(w.replace(/s$/, ''))).length
  return hit / a.length >= 0.6
}
