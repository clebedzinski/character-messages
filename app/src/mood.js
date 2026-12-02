// Fallback mood guess for replies that came back without a hidden MOOD tag.
const MOODS = [
  [/\b(lol|lmao|haha|hehe|😂|🤣)\b|😂|🤣/i, '😂'],
  [/\b(love you|adore|my heart|darling|sweetheart)\b|❤️|😍|🥰/i, '🥰'],
  [/\b(kiss|blush|flirt|tease|seduc|moan|naked|undress|bed with|lips on)/i, '😏'],
  [/\b(furious|angry|rage|hate|pissed|how dare)\b|😠|😡|🤬/i, '😠'],
  [/\b(cry|crying|tears|sob|heartbroken|miss you)\b|😢|😭/i, '😢'],
  [/\b(scared|afraid|terrified|fear|panic|trembl)/i, '😨'],
  [/\b(sorry|apolog|forgive me)\b/i, '😔'],
  [/\b(wow|whoa|no way|what\?!|really\?)\b|😮|😲/i, '😮'],
  [/\b(tired|sleepy|exhausted|yawn)\b|😴/i, '😴'],
  [/\b(happy|glad|yay|great|awesome|wonderful)\b|😊|😄/i, '😊'],
  [/\b(hmm|wonder|curious|suspicious)\b|🤔/i, '🤔'],
]
const EVENTS = [
  [/\b(kiss|moan|naked|undress|bed|thigh|lips|seduc|strip|lingerie|grind|touch(?:es|ed)? (?:your|my))/i, '🌶️'],
  [/\b(punch|fight|sword|blood|stab|gun|shot|attack|kill)/i, '⚔️'],
  [/\b(wine|beer|whiskey|drink|bar|shots?)\b/i, '🍷'],
  [/\b(rain|storm|thunder|lightning)\b/i, '🌧️'],
  [/\b(secret|whisper|don't tell|nobody knows)\b/i, '🤫'],
  [/\b(party|celebrat|birthday|cheers)\b/i, '🎉'],
  [/\b(eat|dinner|lunch|breakfast|food|cook)\b/i, '🍽️'],
  [/\b(map|plan|heist|quest|journey|adventure)\b/i, '🗺️'],
  [/\b(goodbye|break up|leave you|it's over)\b/i, '💔'],
]

export function guessMood(text) {
  const t = String(text ?? '')
  const mood = MOODS.find(([re]) => re.test(t))?.[1] ?? ''
  const events = EVENTS.filter(([re]) => re.test(t))
    .map(([, e]) => e)
    .slice(0, 3)
    .join('')
  return { mood, events }
}
