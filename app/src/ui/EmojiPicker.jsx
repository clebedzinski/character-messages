// A full emoji picker with recents and keyword search, used for reactions
// and in the message bar.
import { useMemo, useState } from 'react'
import { Floating } from './Floating.jsx'

// [emoji, keywords]
const DATA = {
  Feelings: [
    ['😀', 'grin happy smile'], ['😁', 'beam grin teeth'], ['😂', 'laugh tears joy lol'], ['🤣', 'rofl rolling laugh'], ['😊', 'blush smile happy'],
    ['😇', 'angel innocent halo'], ['🙂', 'slight smile'], ['🙃', 'upside down silly'], ['😉', 'wink flirt'], ['😌', 'relieved calm content'],
    ['😍', 'heart eyes love crush'], ['🥰', 'love hearts adore'], ['😘', 'kiss blow'], ['😗', 'kiss'], ['😚', 'kiss blush'],
    ['😋', 'yum tasty delicious'], ['😛', 'tongue playful'], ['😜', 'wink tongue crazy'], ['🤪', 'zany crazy wild'], ['😝', 'tongue squint'],
    ['🤑', 'money rich'], ['🤗', 'hug hugs'], ['🤭', 'oops giggle hand mouth'], ['🤫', 'shh quiet secret'], ['🤔', 'think hmm wonder'],
    ['🤐', 'zip mouth secret'], ['🤨', 'raised eyebrow suspicious'], ['😐', 'neutral meh'], ['😑', 'expressionless'], ['😶', 'speechless silent'],
    ['😏', 'smirk sly flirt'], ['😒', 'unamused annoyed'], ['🙄', 'eye roll whatever'], ['😬', 'grimace awkward yikes'], ['🤥', 'lie liar pinocchio'],
    ['😔', 'pensive sad'], ['😪', 'sleepy tired'], ['🤤', 'drool want'], ['😴', 'sleep zzz tired'], ['😷', 'mask sick'],
    ['🤒', 'sick fever ill'], ['🤢', 'nausea gross sick'], ['🤮', 'vomit gross'], ['🥵', 'hot sweat heat spicy'], ['🥶', 'cold freezing'],
    ['🥴', 'woozy drunk dizzy'], ['😵', 'dizzy dead'], ['🤯', 'mind blown shocked'], ['🤠', 'cowboy yeehaw'], ['🥳', 'party celebrate birthday'],
    ['😎', 'cool sunglasses'], ['🤓', 'nerd geek'], ['🧐', 'monocle inspect curious'], ['😕', 'confused'], ['😟', 'worried'],
    ['🙁', 'frown sad'], ['😮', 'wow surprised oh'], ['😯', 'hushed surprised'], ['😲', 'astonished shocked'], ['😳', 'flushed embarrassed blush'],
    ['🥺', 'pleading puppy eyes please'], ['😦', 'frown open'], ['😧', 'anguished'], ['😨', 'fear scared'], ['😰', 'anxious sweat nervous'],
    ['😥', 'sad relieved'], ['😢', 'cry sad tear'], ['😭', 'sob crying bawling'], ['😱', 'scream scared shocked'], ['😖', 'confounded'],
    ['😣', 'persevere struggle'], ['😞', 'disappointed'], ['😓', 'sweat downcast'], ['😩', 'weary tired ugh'], ['😫', 'tired exhausted'],
    ['🥱', 'yawn bored tired'], ['😤', 'huff triumph angry'], ['😡', 'angry mad rage'], ['😠', 'angry mad'], ['🤬', 'swear curse angry'],
    ['😈', 'devil naughty evil smile'], ['👿', 'imp angry devil'], ['💀', 'skull dead dying lol'], ['☠️', 'skull crossbones danger'], ['💩', 'poop'],
    ['🤡', 'clown fool'], ['👻', 'ghost boo'], ['👽', 'alien'], ['🤖', 'robot'], ['😺', 'cat smile'],
    ['😻', 'cat heart eyes'], ['🙈', 'see no evil monkey shy'], ['🙉', 'hear no evil'], ['🙊', 'speak no evil oops'], ['🫠', 'melting embarrassed'],
    ['🫣', 'peek shy'], ['🫢', 'gasp hand over mouth'], ['🥹', 'holding back tears touched'], ['😮‍💨', 'exhale sigh relief'], ['🫡', 'salute yes sir'],
  ],
  Love: [
    ['❤️', 'heart love red'], ['🧡', 'orange heart'], ['💛', 'yellow heart'], ['💚', 'green heart'], ['💙', 'blue heart'],
    ['💜', 'purple heart'], ['🖤', 'black heart'], ['🤍', 'white heart'], ['🤎', 'brown heart'], ['💔', 'broken heart sad'],
    ['❤️‍🔥', 'heart on fire passion'], ['❤️‍🩹', 'mending heart healing'], ['💕', 'two hearts love'], ['💞', 'revolving hearts'], ['💓', 'beating heart'],
    ['💗', 'growing heart'], ['💖', 'sparkling heart'], ['💘', 'cupid arrow heart'], ['💝', 'heart gift ribbon'], ['💋', 'kiss lips mark'],
    ['💌', 'love letter'], ['🌹', 'rose flower romance'], ['💐', 'bouquet flowers'], ['💍', 'ring engaged propose'], ['💏', 'kiss couple'],
    ['💑', 'couple heart'], ['🫶', 'heart hands'], ['😽', 'kissing cat'], ['💯', 'hundred perfect'], ['💫', 'dizzy star'],
  ],
  Gestures: [
    ['👍', 'thumbs up yes like ok'], ['👎', 'thumbs down no dislike'], ['👌', 'ok perfect'], ['✌️', 'peace victory'], ['🤞', 'fingers crossed luck'],
    ['🤟', 'love you hand'], ['🤘', 'rock on metal'], ['🤙', 'call me shaka'], ['👋', 'wave hi hello bye'], ['🤚', 'raised hand stop'],
    ['✋', 'hand high five stop'], ['🖐️', 'hand fingers'], ['👏', 'clap applause bravo'], ['🙌', 'raise hands celebrate yay'], ['🤲', 'palms up'],
    ['🙏', 'pray please thanks'], ['🤝', 'handshake deal'], ['💪', 'muscle strong flex'], ['👀', 'eyes look see'], ['👅', 'tongue lick'],
    ['👄', 'mouth lips'], ['🫦', 'biting lip flirty'], ['👉', 'point right'], ['👈', 'point left'], ['👆', 'point up'],
    ['👇', 'point down'], ['🫵', 'you point'], ['🤌', 'pinched fingers italian'], ['✍️', 'writing'], ['🤦', 'facepalm ugh'],
    ['🤷', 'shrug whatever dunno'], ['🙋', 'raise hand me'], ['🙇', 'bow sorry'], ['💃', 'dance woman party'], ['🕺', 'dance man party'],
  ],
  Fun: [
    ['🔥', 'fire hot lit spicy'], ['✨', 'sparkles magic shiny'], ['⭐', 'star'], ['🌟', 'glowing star'], ['⚡', 'lightning zap'],
    ['💥', 'boom collision'], ['💦', 'sweat droplets water'], ['💨', 'dash wind fast'], ['🎉', 'party popper celebrate tada'], ['🎊', 'confetti'],
    ['🎁', 'gift present'], ['🎂', 'birthday cake'], ['🏆', 'trophy win'], ['🥇', 'gold medal first'], ['🎯', 'target bullseye'],
    ['🎮', 'game controller play'], ['🎲', 'dice game'], ['🎵', 'music note'], ['🎶', 'music notes song'], ['🎤', 'mic sing karaoke'],
    ['🎧', 'headphones listen'], ['📸', 'camera photo'], ['💡', 'idea light bulb'], ['💤', 'zzz sleep'], ['💢', 'anger'],
    ['❓', 'question'], ['❗', 'exclamation'], ['‼️', 'double exclamation'], ['✅', 'check done yes'], ['❌', 'x no wrong'],
    ['🆗', 'ok'], ['🆒', 'cool'], ['🔞', 'eighteen adult nsfw'], ['🌶️', 'chili pepper spicy hot'], ['🍑', 'peach butt'],
    ['🍆', 'eggplant'], ['🍒', 'cherries'], ['🍓', 'strawberry'], ['🍷', 'wine drink'], ['🍾', 'champagne celebrate'],
    ['🍻', 'beers cheers'], ['☕', 'coffee'], ['🍕', 'pizza'], ['🍔', 'burger'], ['🍫', 'chocolate'],
    ['🌙', 'moon night'], ['☀️', 'sun'], ['🌈', 'rainbow'], ['🌧️', 'rain'], ['❄️', 'snow cold'],
    ['🌊', 'wave ocean'], ['🌸', 'blossom flower'], ['🌻', 'sunflower'], ['🍀', 'clover luck'], ['🦋', 'butterfly'],
    ['🐶', 'dog puppy'], ['🐱', 'cat kitty'], ['🦊', 'fox'], ['🐻', 'bear'], ['🐰', 'bunny rabbit'],
    ['🐍', 'snake'], ['🦄', 'unicorn'], ['🐝', 'bee'], ['👑', 'crown queen king'], ['💎', 'gem diamond'],
    ['🔮', 'crystal ball magic'], ['🗡️', 'dagger'], ['⚔️', 'swords fight'], ['🛡️', 'shield'], ['🚀', 'rocket launch'],
  ],
}

const ALL = Object.values(DATA).flat()

// The best emoji for a few words ("happy dance" → 💃), for GIF fallbacks.
export function findEmoji(query) {
  const words = String(query ?? '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2)
  let best = null
  let score = 0
  for (const [e, k] of ALL) {
    const keys = k.split(' ')
    // Later words weigh a little more: "happy dance" is a dance.
    const s = words.reduce((n, w, i) => n + (keys.includes(w) ? 2 + i * 0.01 : keys.some((kw) => kw.startsWith(w) || w.startsWith(kw)) ? 1 + i * 0.01 : 0), 0)
    if (s > score) {
      score = s
      best = e
    }
  }
  return best ?? '✨'
}

export function useEmojiSearch(query) {
  return useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return null
    return ALL.filter(([, k]) => words.every((w) => k.split(' ').some((kw) => kw.startsWith(w)))).map(([e]) => e)
  }, [query])
}

// The searchable grid on its own, used by the picker and the message bar sheet.
export function EmojiPanel({ recents = [], current, onPick, autoFocus = true }) {
  const [query, setQuery] = useState('')
  const found = useEmojiSearch(query)
  const Grid = ({ list }) => (
    <div className="ep-grid">
      {list.map((e) => (
        <button key={e} type="button" className={current === e ? 'on' : ''} onClick={() => onPick(e)}>
          {e}
        </button>
      ))}
    </div>
  )
  return (
    <>
      <input className="ep-search" type="search" placeholder="Search emoji: love, laugh, fire…" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="emoji-search" autoFocus={autoFocus} />
      <div className="ep-scroll">
        {found ? (
          found.length ? (
            <Grid list={found} />
          ) : (
            <p className="hint">No emoji for “{query}”.</p>
          )
        ) : (
          <>
            {recents.length > 0 && (
              <>
                <h4>Recent</h4>
                <Grid list={recents} />
              </>
            )}
            {Object.entries(DATA).map(([name, list]) => (
              <div key={name}>
                <h4>{name}</h4>
                <Grid list={list.map(([e]) => e)} />
              </div>
            ))}
          </>
        )}
      </div>
    </>
  )
}

export function EmojiPicker({ title = 'React', recents = [], current, onPick, onClose }) {
  return (
    <Floating title={title} onClose={onClose} testId="emoji-picker" className="emoji-picker">
      <EmojiPanel recents={recents} current={current} onPick={onPick} />
    </Floating>
  )
}
