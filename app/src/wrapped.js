// "Wrapped": a year (or all time) with one character, or with everyone, in
// numbers. Pure functions so they can be tested without the app around them.

const STOP = new Set(
  `a about above after again all also am an and any are aren't as at be because been before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further get got had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its itself just let's like me more most mustn't my myself no nor not now of off oh ok okay on once only or other ought our ours ourselves out over own really same shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then there there's these they they'd they'll they're they've this those through to too under until up very was wasn't we we'd we'll we're we've were weren't what what's when when's where where's which while who who's whom why why's will with won't would wouldn't yeah yes you you'd you'll you're you've your yours yourself yourselves gonna wanna gotta lol haha hahaha omg well know think want going right good thing things something even still back much make made time sure though maybe kind actually literally pretty little been mean feel said says tell told look`.split(
    ' ',
  ),
)
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const EMOJI_RE = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/gu

const textOf = (m) => m.versions?.[m.versionIndex ?? 0]?.text ?? m.text ?? ''
const versionOf = (m) => m.versions?.[m.versionIndex ?? 0] ?? {}
const dayKey = (t) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}
function top(counts, n) {
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n)
}
function bump(map, k, by = 1) {
  map.set(k, (map.get(k) ?? 0) + by)
}
export function longestStreak(times) {
  const days = [...new Set(times.map((t) => {
    const d = new Date(t)
    d.setHours(12, 0, 0, 0)
    return Math.round(d.getTime() / 86400_000)
  }))].sort((a, b) => a - b)
  let best = 0
  let run = 0
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && days[i] === days[i - 1] + 1 ? run + 1 : 1
    best = Math.max(best, run)
  }
  return best
}

export function startOfYear(now = Date.now()) {
  return new Date(new Date(now).getFullYear(), 0, 1).getTime()
}

// characterId: one character's Wrapped, or null for "Your year" with everyone.
export function wrappedStats({ messages, conversations, characters, characterId = null, since = 0 }) {
  const convs = conversations.filter((c) => (characterId ? c.characterIds?.includes(characterId) : true))
  const convIds = new Set(convs.map((c) => c.id))
  const inRange = messages.filter((m) => convIds.has(m.conversationId) && m.createdAt >= since && !m.unsent)
  const isTheirs = (m) => m.sender === 'character' && (!characterId || m.characterId === characterId)
  const talk = inRange.filter((m) => m.sender === 'user' || isTheirs(m))
  const mine = talk.filter((m) => m.sender === 'user')
  const theirs = talk.filter(isTheirs)
  const firstEver = messages.filter((m) => convIds.has(m.conversationId) && (m.sender === 'user' || isTheirs(m))).reduce((a, m) => Math.min(a, m.createdAt), Infinity)

  const hours = new Map()
  const weekdays = new Map()
  for (const m of talk) {
    const d = new Date(m.createdAt)
    bump(hours, d.getHours())
    bump(weekdays, d.getDay())
  }
  const words = (list) => list.reduce((n, m) => n + (textOf(m).match(/\S+/g)?.length ?? 0), 0)
  // Emoji typed, plus tap-backs: yours sit on their texts, theirs on yours.
  const emojis = (list, tapbacks) => {
    const c = new Map()
    for (const m of list) for (const e of textOf(m).match(EMOJI_RE) ?? []) bump(c, e)
    for (const e of tapbacks) bump(c, e)
    return top(c, 3).map(([e, n]) => ({ emoji: e, n }))
  }
  const myTapbacks = theirs.map((m) => m.reaction).filter(Boolean)
  const theirTapbacks = mine.flatMap((m) => Object.entries(m.theirReactions ?? {}).filter(([id]) => !characterId || id === characterId).map(([, e]) => e))
  const favWords = (list) => {
    const c = new Map()
    for (const m of list)
      for (const w of textOf(m)
        .toLowerCase()
        .replace(/\[\[[^\]]*\]\]/g, ' ')
        .match(/[\p{L}']{4,}/gu) ?? [])
        if (!STOP.has(w) && !STOP.has(w.replace(/'s$/, ''))) bump(c, w)
    return top(c, 5)
      .filter(([, n]) => n >= 2)
      .map(([w, n]) => ({ word: w, n }))
  }
  const night = talk.filter((m) => new Date(m.createdAt).getHours() < 4).length
  const calls = inRange.filter((m) => m.call?.kind === 'done' && (!characterId || convs.find((c) => c.id === m.conversationId)?.characterIds.length === 1))
  const games = inRange.filter((m) => m.gameLine)
  const won = games.filter((m) => /^🏆 You won/.test(textOf(m))).length
  const lost = games.filter((m) => /^🏁 /.test(textOf(m))).length
  const quizzes = convs.flatMap((c) => (c.quizScores ?? []).filter((q) => q.at >= since && (!characterId || q.characterId === characterId)))
  const hearted = theirs.filter((m) => m.reaction === '❤️' || m.starred).sort((a, b) => b.createdAt - a.createdAt)[0]
  const longest = [...theirs].filter((m) => textOf(m).length < 600).sort((a, b) => textOf(b).length - textOf(a).length)[0]
  const pick = hearted ?? longest

  // With everyone: who you talked to most.
  let people = []
  if (!characterId) {
    const per = new Map()
    for (const m of theirs) bump(per, m.characterId)
    for (const m of mine) {
      const conv = convs.find((c) => c.id === m.conversationId)
      if (conv?.characterIds.length === 1) bump(per, conv.characterIds[0])
    }
    people = top(per, 5)
      .map(([id, n]) => ({ id, n, name: characters.find((c) => c.id === id)?.name ?? '' }))
      .filter((p) => p.name)
  }
  const topHour = top(hours, 1)[0]
  const topDay = top(weekdays, 1)[0]
  return {
    total: talk.length,
    mine: mine.length,
    theirs: theirs.length,
    wordsMine: words(mine),
    wordsTheirs: words(theirs),
    days: new Set(talk.map((m) => dayKey(m.createdAt))).size,
    streak: longestStreak(talk.map((m) => m.createdAt)),
    firstEver: Number.isFinite(firstEver) ? firstEver : null,
    topHour: topHour ? topHour[0] : null,
    topDay: topDay ? DAYS[topDay[0]] : null,
    night,
    emojiMine: emojis(mine, myTapbacks),
    emojiTheirs: emojis(theirs, theirTapbacks),
    wordsTheirsTop: favWords(theirs),
    wordsMineTop: favWords(mine),
    photosMine: mine.filter((m) => m.image || m.imageId).length,
    photosTheirs: theirs.filter((m) => versionOf(m).photo).length,
    voiceMine: mine.filter((m) => m.voiceNote).length,
    voiceTheirs: theirs.filter((m) => versionOf(m).voice).length,
    calls: calls.length,
    callMinutes: Math.round(calls.reduce((n, m) => n + (m.call.seconds ?? 0), 0) / 60),
    won,
    lost,
    quizzes,
    pick: pick ? { id: pick.id, text: textOf(pick).replace(/\[\[[^\]]*\]\]/g, '').trim(), at: pick.createdAt, hearted: !!hearted } : null,
    people,
  }
}

export function hourLabel(h) {
  if (h == null) return ''
  if (h === 0) return 'midnight'
  if (h === 12) return 'noon'
  return h < 12 ? `${h} am` : `${h - 12} pm`
}

// What kind of texter the numbers say you are.
export function texterType(st) {
  if (!st.total) return null
  if (st.night >= Math.max(10, st.total * 0.2)) return { emoji: '🦉', title: 'The night owl', line: 'Your best talks happen after midnight.' }
  if (st.mine && st.wordsMine / st.mine > 22) return { emoji: '📜', title: 'The novelist', line: 'Why send one line when you can send a paragraph?' }
  if (st.streak >= 7) return { emoji: '🔥', title: 'The loyal one', line: `${st.streak} days in a row. You always come back.` }
  if (st.mine > st.theirs * 1.3) return { emoji: '💬', title: 'The conversation starter', line: 'You carry the chat, and they love it.' }
  if (st.emojiMine.reduce((n, e) => n + e.n, 0) > st.mine * 0.5) return { emoji: '✨', title: 'The emoji artist', line: 'Why use words when 🥹 says it all?' }
  if (st.topHour != null && st.topHour < 10 && st.topHour >= 5) return { emoji: '🌅', title: 'The early bird', line: 'Good morning texts are your love language.' }
  return { emoji: '💌', title: 'The steady one', line: 'Always there, always texting back.' }
}
