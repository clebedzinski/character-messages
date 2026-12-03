// Milestones worked out from what is already saved: no extra tracking
// except a few moments the store reports as they happen.

const userTexts = (d) => d.messages.filter((m) => m.sender === 'user')
const theirs = (d) => d.messages.filter((m) => m.sender === 'character')
const version = (m) => m.versions?.[m.versionIndex ?? 0] ?? {}

function dayStreak(d) {
  const days = [...new Set(userTexts(d).map((m) => new Date(m.createdAt).toDateString()))].map((s) => new Date(s).getTime()).sort((a, b) => a - b)
  let best = days.length ? 1 : 0
  let run = 1
  for (let i = 1; i < days.length; i++) {
    run = Math.round((days[i] - days[i - 1]) / 86_400_000) === 1 ? run + 1 : 1
    best = Math.max(best, run)
  }
  return best
}

function longestChat(d) {
  const counts = new Map()
  for (const m of d.messages) if (m.sender !== 'system') counts.set(m.conversationId, (counts.get(m.conversationId) ?? 0) + 1)
  return Math.max(0, ...counts.values())
}

function longestFriendship(d) {
  let best = 0
  for (const c of d.conversations) {
    const ms = d.messages.filter((m) => m.conversationId === c.id)
    if (ms.length < 2) continue
    const span = Math.max(...ms.map((m) => m.createdAt)) - Math.min(...ms.map((m) => m.createdAt))
    best = Math.max(best, span / 86_400_000)
  }
  return Math.floor(best)
}

// [id, icon, title, how to get it, progress(d) → [have, need]]
export const ACHIEVEMENTS = [
  ['first-text', '💬', 'Hello there', 'Send your first text.', (d) => [userTexts(d).length, 1]],
  ['hundred', '💯', 'Chatterbox', 'Send 100 texts.', (d) => [userTexts(d).length, 100]],
  ['thousand', '📚', 'Novelist', 'Send 1,000 texts.', (d) => [userTexts(d).length, 1000]],
  ['night-owl', '🦉', 'Night owl', 'Text someone between 2 and 5 AM.', (d) => [userTexts(d).some((m) => { const h = new Date(m.createdAt).getHours(); return h >= 2 && h < 5 }) ? 1 : 0, 1]],
  ['early-bird', '🐦', 'Early bird', 'Text someone between 5 and 7 AM.', (d) => [userTexts(d).some((m) => { const h = new Date(m.createdAt).getHours(); return h >= 5 && h < 7 }) ? 1 : 0, 1]],
  ['deep-talk', '🌊', 'Deep talk', '200 messages in one chat.', (d) => [longestChat(d), 200]],
  ['social', '🦋', 'Social butterfly', 'Chat with 10 different characters.', (d) => [new Set(theirs(d).map((m) => m.characterId)).size, 10]],
  ['crowd', '🎉', 'Party line', 'Start a group chat with 4 or more characters.', (d) => [Math.max(0, ...d.conversations.map((c) => c.characterIds?.length ?? 0)), 4]],
  ['streak', '🔥', 'On a roll', 'Text on 7 days in a row.', (d) => [dayStreak(d), 7]],
  ['old-friends', '🤝', 'Old friends', 'Keep one chat going for 30 days.', (d) => [longestFriendship(d), 30]],
  ['photo', '📸', 'Say cheese', 'Get a photo from a character.', (d) => [theirs(d).some((m) => version(m).photo?.status === 'sent') ? 1 : 0, 1]],
  ['tapback', '❤️', 'Noticed', 'Have a character react to your text.', (d) => [userTexts(d).some((m) => m.theirReactions) ? 1 : 0, 1]],
  ['playlist', '🎧', 'Shared playlist', 'Characters share 5 songs with you.', (d) => [theirs(d).filter((m) => version(m).song).length, 5]],
  ['explorer', '🗺️', 'Explorer', 'Characters share 3 places with you.', (d) => [theirs(d).filter((m) => version(m).location).length, 3]],
  ['gift', '🎁', 'Thoughtful', 'Send a gift.', (d) => [userTexts(d).filter((m) => m.gift).length, 1]],
  ['generous', '💝', 'Generous', 'Send 10 gifts.', (d) => [userTexts(d).filter((m) => m.gift).length, 10]],
  ['sticker', '🦄', 'Sticker collector', 'Send 5 stickers or GIFs.', (d) => [userTexts(d).filter((m) => m.sticker || m.gif).length, 5]],
  ['scheduled', '🕒', 'Right on time', 'Schedule a text.', (d) => [userTexts(d).some((m) => m.scheduled) || d.events.scheduled ? 1 : 0, 1]],
  ['wand', '🪄', 'Ghostwriter', 'Let the wand write a reply in your voice.', (d) => [d.events.wand ? 1 : 0, 1]],
  ['left-on-read', '🥶', 'Cold shoulder', 'Get left on read.', (d) => [d.events['left-on-read'] ? 1 : 0, 1]],
  ['kept-promise', '🤙', 'A promise kept', 'A character texts you when they said they would.', (d) => [d.events['kept-promise'] ? 1 : 0, 1]],
  ['birthday', '🎂', 'Many happy returns', 'Get a birthday text.', (d) => [theirs(d).some((m) => m.occasion === 'birthday') ? 1 : 0, 1]],
  ['gamer', '🎮', 'Game on', 'Finish a game with a character.', (d) => [d.messages.filter((m) => m.game?.status === 'played').length, 1]],
  ['perfect', '🎯', 'Perfectionist', 'Score 95% or more in a game.', (d) => [d.messages.some((m) => m.game?.result?.accuracy >= 95) ? 1 : 0, 1]],
  ['starred', '⭐', 'Keepsakes', 'Star 10 messages.', (d) => [d.messages.filter((m) => m.starred).length, 10]],
  ['storybook', '🖼️', 'Picture book', 'Collect 10 pictures in Storybooks.', (d) => [d.images.length, 10]],
  ['inseparable', '💞', 'Inseparable', 'Grow so close to someone the meter says "Inseparable".', (d) => [Math.round(Math.max(0, ...d.conversations.flatMap((c) => Object.values(c.bonds ?? {}).map((b) => b?.closeness ?? 0)))), 80]],
  ['first-date', '💘', 'First date', 'Go on a date with a character.', (d) => [d.events['first-date'] || d.messages.some((m) => m.dateEnd) ? 1 : 0, 1]],
  ['scenario', '🎬', 'Plot twist', 'Start a scenario.', (d) => [d.conversations.some((c) => c.scenario) ? 1 : 0, 1]],
  ['chapter', '📖', 'Chapter one', 'Reach the first chapter of a story.', (d) => [d.conversations.some((c) => c.chapters?.length) ? 1 : 0, 1]],
  ['game-night', '🎲', 'Game night', 'Play a game in a chat (truth or dare, trivia, chess…).', (d) => [d.events['chat-game'] || d.messages.some((m) => m.gameLine) ? 1 : 0, 1]],
  ['champion', '🏆', 'Champion', 'Beat a character at chess, trivia, tic-tac-toe or 20 questions.', (d) => [d.events['game-win'] ? 1 : 0, 1]],
  ['story-reply', '📲', 'Slid into the DMs', "Reply to a character's story.", (d) => [userTexts(d).some((m) => m.storyReply) ? 1 : 0, 1]],
  ['feed-post', '📰', 'Going public', 'Post something to the feed.', (d) => [d.events['feed-post'] ? 1 : 0, 1]],
  ['voice-note', '🎙️', 'Hear me out', 'Send or get a voice note.', (d) => [d.events['voice-note'] || d.messages.some((m) => m.voiceNote || version(m).voice?.status === 'ready') ? 1 : 0, 1]],
  ['call', '📞', 'Ring ring', 'Call a character.', (d) => [d.events.call || d.events['video-call'] ? 1 : 0, 1]],
  ['video-call', '📹', 'Face to face', 'Video call a character.', (d) => [d.events['video-call'] ? 1 : 0, 1]],
  ['look', '🪞', 'Signature look', "Lock how a character looks so every picture shows the same person.", (d) => [(d.characters ?? []).some((c) => c.look?.refs?.length) ? 1 : 0, 1]],
  ['wallpaper', '🌄', 'Make yourself at home', 'Give a chat its own wallpaper.', (d) => [d.conversations.some((c) => c.wallpaper?.imageId) ? 1 : 0, 1]],
  ['comic', '💥', 'Comic book hero', 'Turn part of a chat into a comic.', (d) => [d.events.comic || d.images.some((i) => i.kind === 'comic') ? 1 : 0, 1]],
  ['book', '📕', 'Bound edition', 'Export a chat as an illustrated book.', (d) => [d.events.book ? 1 : 0, 1]],
  ['local', '🔒', 'Off the grid', 'Download an AI model that runs on this device.', (d) => [d.events.local ? 1 : 0, 1]],
].map(([id, icon, title, how, progress]) => ({ id, icon, title, how, progress }))

export function progressOf(a, data) {
  try {
    const [have, need] = a.progress(data)
    return { have: Math.min(have, need), need, done: have >= need }
  } catch {
    return { have: 0, need: 1, done: false }
  }
}

// Newly reached achievements (not yet in `unlocked`).
export function newlyUnlocked(data, unlocked = {}) {
  return ACHIEVEMENTS.filter((a) => !unlocked[a.id] && progressOf(a, data).done)
}
