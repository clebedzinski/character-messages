// Main settings. AI models are grouped per provider and fold away.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { IconBack, IconCheck, IconKey, PROVIDERS, PROVIDER_LABELS, IMAGE_PROVIDERS, modelTier, REPLY_CAPS } from '../main.js'
import { VOICE_ENGINES, DEFAULT_VOICE_MODELS, activeEngine, speak, engineReady } from '../voice.js'
import { VoiceBuilder } from './VoiceBuilder.jsx'
import { GAMES } from '../games/engine.js'
import { GameOverlay } from '../games/GameOverlay.jsx'
import { APPEARANCES, CHAT_FONTS } from '../appearance.js'
import { BackupSection } from './Backup.jsx'
import { SoundPicker, VibePicker } from './SoundPickers.jsx'
import { inQuietHours } from '../notify.js'
import { HAPTIC_LEVELS, buzz } from '../haptics.js'
import { PersonaManager } from './Personas.jsx'
import { PrivateMode } from './PrivateMode.jsx'
import { AppLockSettings } from './AppLock.jsx'
import { DriveSync } from './DriveSync.jsx'
import { DriveBackup } from './DriveBackup.jsx'
import { infoHoldMs } from './ImageInfo.jsx'
import { PlacePicker } from './WorldWindows.jsx'
import { StorageManager } from './Storage.jsx'
import { SHORTCUTS } from './Keys.jsx'
import { regionOf } from '../seasons.js'
import { usesFahrenheit } from '../weather.js'
import { WorldBookWindow } from './Cast.jsx'
import { DirectLabs } from './DirectLabs.jsx'

const REGIONS = [
  ['US', 'United States'],
  ['CA', 'Canada'],
  ['GB', 'United Kingdom'],
  ['IE', 'Ireland'],
  ['AU', 'Australia'],
  ['NZ', 'New Zealand'],
  ['MX', 'Mexico'],
  ['FR', 'France'],
  ['DE', 'Germany'],
  ['IN', 'India'],
  ['BR', 'Brazil'],
  ['ZA', 'South Africa'],
  ['XX', 'Somewhere else'],
]

// The index at the top of Settings, in the same groups as the page below it.
const SETTINGS_INDEX = [
  [
    'You & the app',
    [
      ['set-you', '👤', 'You'],
      ['set-look', '🎨', 'Look & feel'],
      ['set-notify', '🔔', 'Notifications'],
      ['set-lock', '🔒', 'App lock'],
    ],
  ],
  [
    'Chats',
    [
      ['set-chat', '👆', 'Gestures'],
      ['set-texting', '💬', 'Texting'],
      ['set-photos', '📸', 'Photos & stickers'],
      ['set-voice-calls', '📞', 'Voice & calls'],
    ],
  ],
  [
    'Story & world',
    [
      ['set-story', '📖', 'Story'],
      ['set-world', '🌦️', 'Real world'],
      ['set-games', '🎮', 'Games'],
    ],
  ],
  [
    'AI',
    [
      ['set-keys', '🔑', 'API keys'],
      ['models', '🧠', 'Models'],
      ['set-memory', '🗂️', 'Memory'],
      ['set-private', '🛡️', 'Private mode'],
      ['set-voice', '🗣️', 'Voices'],
      ['set-images', '🖼️', 'Images'],
    ],
  ],
  [
    'Your data',
    [
      ['set-backup', '💾', 'Backup'],
      ['set-storage', '📦', 'Storage'],
    ],
  ],
  [
    'Help',
    [
      ['set-keys-help', '⌨️', 'Shortcuts'],
      ['set-advanced', '🛠️', 'Advanced'],
    ],
  ],
]

function Section({ title, children, id }) {
  return (
    <section className="set-section" id={id}>
      <h2>{title}</h2>
      {children}
    </section>
  )
}

function Toggle({ label, hint, checked, onChange, testId }) {
  return (
    <label className="toggle-row" data-testid={testId}>
      <span className="toggle-copy">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" className="switch" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

export function SettingsScreen() {
  const app = useApp()
  const s = app.settings
  const set = app.updateSettings
  const [keyProvider, setKeyProvider] = useState('gemini')
  const [testResult, setTestResult] = useState('')
  const [testing, setTesting] = useState(false)
  const [customProvider, setCustomProvider] = useState('openai')
  const [customModel, setCustomModel] = useState('')
  const [voiceTest, setVoiceTest] = useState('')
  const [voiceBuilder, setVoiceBuilder] = useState(false)
  const [tryGame, setTryGame] = useState(null)
  const [tryResult, setTryResult] = useState('')
  const [worldBook, setWorldBook] = useState(false)
  const expanded = s.expandedProviders ?? {}
  const [query, setQuery] = useState('')
  const bodyRef = useRef(null)
  const [noHits, setNoHits] = useState(false)

  // Arriving from a shortcut (like the backup reminder) scrolls to that section.
  useEffect(() => {
    let jump = null
    try {
      jump = sessionStorage.getItem('settings-jump')
      sessionStorage.removeItem('settings-jump')
    } catch {}
    if (jump) window.setTimeout(() => document.getElementById(jump)?.scrollIntoView({ block: 'start' }), 50)
  }, [])

  // Settings search: hides every row and section that does not mention the words typed.
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const matches = (el) => {
      const t = (el.textContent + ' ' + (el.dataset.keywords ?? '')).toLowerCase()
      return words.every((w) => t.includes(w))
    }
    let any = false
    body.querySelectorAll('.set-section').forEach((sec) => {
      const rows = [...sec.children].filter((c) => c.tagName !== 'H2')
      if (!words.length) {
        sec.hidden = false
        rows.forEach((r) => (r.hidden = false))
        return
      }
      const titleHit = matches(sec.querySelector('h2'))
      let hits = 0
      rows.forEach((r) => {
        const hit = titleHit || matches(r)
        r.hidden = !hit
        if (hit) hits++
      })
      sec.hidden = !hits
      if (hits) any = true
    })
    body.querySelectorAll('.set-loose').forEach((el) => (el.hidden = words.length > 0 && !matches(el)))
    setNoHits(words.length > 0 && !any)
  }, [query, s])

  function moveModel(index, delta) {
    const models = [...s.models]
    const provider = models[index].provider
    let j = index + delta
    while (j >= 0 && j < models.length && models[j].provider !== provider) j += delta
    if (j < 0 || j >= models.length) return
    ;[models[index], models[j]] = [models[j], models[index]]
    set({ models })
  }
  // Moves a whole provider group up or down the fallback chain.
  function moveGroup(provider, delta) {
    const order = [...new Set(s.models.map((m) => m.provider))]
    const i = order.indexOf(provider)
    const j = i + delta
    if (j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    set({ models: order.flatMap((p) => s.models.filter((m) => m.provider === p)) })
  }
  function setGroup(provider, enabled) {
    set({ models: s.models.map((m) => (m.provider === provider ? { ...m, enabled, failed: enabled ? false : m.failed } : m)) })
  }
  const groups = [...new Set(s.models.map((m) => m.provider))]
  const usableModels = s.models.filter((m) => m.enabled && s.keys?.[m.provider]?.trim())
  const fastModel = usableModels.find((m) => modelTier(m.id) === 0)
  const bestModel = usableModels.find((m) => modelTier(m.id) === 2)
  const smartCounts = { fast: !!fastModel, best: !!bestModel, fastName: fastModel?.id, bestName: bestModel?.id }

  return (
    <div className="screen settings" data-testid="settings-screen">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">Settings</h1>
      </header>
      <div className="settings-body" ref={bodyRef}>
        <input className="settings-search" type="search" placeholder="Search settings" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="settings-search" />
        {noHits && <p className="hint">No settings match “{query}”.</p>}
        <nav className="set-index" hidden={!!query} data-testid="settings-index">
          {SETTINGS_INDEX.map(([group, items]) => (
            <div key={group} className="set-index-group">
              <small>{group}</small>
              <div className="set-index-items">
                {items.map(([id, icon, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="chip"
                    onClick={() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}
                    data-testid={`jump-${id}`}
                  >
                    <span aria-hidden="true">{icon}</span> {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <button type="button" className="diag-link" onClick={() => app.go({ name: 'diagnostics' })} data-testid="open-diagnostics">
          <span>🩺</span>
          <span>
            <b>Diagnostics</b>
            <small>Not getting replies? See what the app sends, what comes back, and run checks.</small>
          </span>
          <span aria-hidden="true">›</span>
        </button>

        <h2 className="set-group" id="grp-you-the-app" hidden={!!query}>
          You & the app
        </h2>
        <Section title="You" id="set-you">
          <label className="field" data-keywords="me profile display persona">
            Your name
            <input value={s.displayName} onChange={(e) => set({ displayName: e.target.value })} />
          </label>
          <label className="field" data-keywords="photo together look appearance me my">
            How you look
            <textarea rows={2} value={s.userLooks ?? ''} onChange={(e) => set({ userLooks: e.target.value })} placeholder="Late 20s, curly red hair, freckles, usually in a denim jacket" data-testid="set-user-looks" />
            <small className="hint">Used for photos of the two of you. A persona's own look wins when you use one. Without either, you're shown from behind or out of frame.</small>
          </label>
          <h3 className="sub-head" data-keywords="persona personas character versions of you backstory">Personas</h3>
          <PersonaManager />
        </Section>

        <Section title="Look & feel" id="set-look">
          <div className="field" data-keywords="theme dark mode light black oled night appearance colours colors">
            Appearance
            <div className="seg" role="radiogroup" data-testid="appearance">
              {APPEARANCES.map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={(s.appearance ?? 'system') === id} className={(s.appearance ?? 'system') === id ? 'on' : ''} onClick={() => set({ appearance: id })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="field" data-keywords="font size bigger smaller zoom accessibility">
            <span className="slider-label">
              Text size <b data-testid="text-size-value">{Math.round((s.textScale ?? 1) * 100)}%</b>
            </span>
            <input type="range" min={0.85} max={1.5} step={0.05} value={s.textScale ?? 1} onChange={(e) => set({ textScale: Number(e.target.value) })} data-testid="text-size" />
            <span className="sample-bubble" style={{ fontSize: `calc(16px * ${s.textScale ?? 1})`, fontFamily: (CHAT_FONTS.find(([id]) => id === s.chatFont) ?? CHAT_FONTS[0])[2] }}>
              Hey, are we still on for tonight?
            </span>
          </label>
          <label className="field" data-keywords="typeface handwriting serif">
            Chat font
            <select value={s.chatFont ?? 'default'} onChange={(e) => set({ chatFont: e.target.value })} data-testid="chat-font">
              {CHAT_FONTS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="field" data-keywords="vibration vibrate buzz haptic feedback">
            Haptics
            <div className="seg" role="radiogroup">
              {HAPTIC_LEVELS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={(s.haptics ?? 'medium') === id}
                  className={(s.haptics ?? 'medium') === id ? 'on' : ''}
                  onClick={() => {
                    set({ haptics: id })
                    window.setTimeout(() => buzz('success'), 30)
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <small className="hint">Little buzzes when you send, receive, swipe and flip switches.</small>
          </div>
          <Toggle
            label="Group messages close together"
            hint="Back-to-back messages from the same person share one tail and sit closer together."
            checked={!!s.bubbleGroups}
            onChange={(v) => set({ bubbleGroups: v })}
            testId="bubble-groups"
          />
          <Toggle label="Message animations" hint="New messages slide and pop in." checked={s.animations !== false} onChange={(v) => set({ animations: v })} />
          <Toggle label="Chats take on their colors" hint="A one-on-one chat in the plain theme is tinted from their profile picture. A theme you pick for a chat always wins." checked={s.chatColors !== false} onChange={(v) => set({ chatColors: v })} testId="toggle-chat-colors" />
          <Toggle label="Two panes on big screens" hint="On a tablet or computer, your chats on the left and the open chat on the right." checked={s.twoPane !== false} onChange={(v) => set({ twoPane: v })} testId="toggle-two-pane" />
        </Section>

        <Section title="Notifications" id="set-notify">
          <p className="hint">Turn Text me on for a character in their profile. While this app is open they may start a chat every minute or two, unless you blocked or unsubscribed from them. Each character can have their own sound in their profile.</p>
          <button onClick={() => Notification?.requestPermission?.()}>Allow notifications</button>
          <SoundPicker value={s.notifySound || 'classic'} onChange={(v) => set({ notifySound: v || 'classic' })} testId="app-sound" />
          <VibePicker value={s.notifyVibe || 'default'} onChange={(v) => set({ notifyVibe: v || 'default' })} />
          <Toggle
            label="Quiet hours"
            hint={s.quietHours?.on ? (inQuietHours(s) ? 'Quiet right now: texts arrive silently.' : 'Texts arrive silently during these hours.') : 'Texts arrive silently overnight. Banners and badges still show.'}
            checked={!!s.quietHours?.on}
            onChange={(v) => set({ quietHours: { from: '22:00', to: '07:00', ...(s.quietHours ?? {}), on: v } })}
            testId="quiet-toggle"
          />
          {s.quietHours?.on && (
            <div className="time-pair" data-keywords="quiet hours night silent">
              <label className="field">
                From
                <input type="time" value={s.quietHours.from ?? '22:00'} onChange={(e) => set({ quietHours: { ...s.quietHours, from: e.target.value } })} />
              </label>
              <label className="field">
                Until
                <input type="time" value={s.quietHours.to ?? '07:00'} onChange={(e) => set({ quietHours: { ...s.quietHours, to: e.target.value } })} />
              </label>
            </div>
          )}
          <Toggle
            label="Morning summary"
            hint={`Texts that come in overnight (${s.quietHours?.on ? 'during quiet hours' : '11 pm to 7 am'}) wait quietly, then arrive as one notification in the morning, with a card at the top of your chats.`}
            checked={s.morningSummary !== false}
            onChange={(v) => set({ morningSummary: v })}
            testId="toggle-morning"
          />
          <Toggle
            label="Discreet mode"
            hint="Notifications just say “New note” with no name or text, the app badge is hidden, and the browser tab reads Notes. To change the home-screen icon and name too, remove the app and add it to your home screen again while this is on."
            checked={!!s.discreet}
            onChange={(v) => set({ discreet: v })}
            testId="discreet-toggle"
          />
          <button onClick={() => app.restorePremades()}>Restore premade characters</button>
        </Section>

        <Section title="App lock" id="set-lock">
          <AppLockSettings Toggle={Toggle} lock={app.appLock?.lock} onLockNow={app.appLock?.lockNow} />
        </Section>

        <h2 className="set-group" id="grp-chats" hidden={!!query}>
          Chats
        </h2>
        <Section title="Gestures & swipes" id="set-chat">
          <label className="field">
            <span className="slider-label">
              Long-press delay <b data-testid="longpress-value">{s.longPressMs ?? 450} ms</b>
            </span>
            <input
              type="range"
              min={150}
              max={1200}
              step={25}
              value={s.longPressMs ?? 450}
              onChange={(e) => set({ longPressMs: Number(e.target.value) })}
              data-testid="longpress-slider"
            />
            <span className="range-ends">
              <small>Quick</small>
              <small>Slow</small>
            </span>
            <small className="hint" data-testid="longpress-picture-hint">
              Keep holding an AI-made picture for {(infoHoldMs(s) / 1000).toFixed(1)} s to see exactly how it was made: the prompt, reference pictures and more.
            </small>
          </label>
          <Toggle
            label="Vibrate when the message menu opens"
            checked={s.vibrate !== false}
            onChange={(v) => {
              set({ vibrate: v })
              if (v && navigator.vibrate) navigator.vibrate(18)
            }}
            hint={typeof navigator !== 'undefined' && navigator.vibrate ? 'A short buzz on long-press.' : 'This device does not support vibration.'}
          />
          <Toggle label="Preload the next swipe" hint="Keeps one alternate reply ready so swiping is instant. Uses one extra AI request per reply." checked={s.preloadSwipes !== false} onChange={(v) => set({ preloadSwipes: v })} />
        </Section>

        <Section title="Texting" id="set-texting">
          <Toggle
            label="Simulated texting"
            hint="Characters you are texting answer on human time, following their daily routine, with Delivered/Read and real notifications. Instant again once you meet in person."
            checked={!!s.simulatedTexting}
            onChange={(v) => app.setSimulatedTexting(v)}
          />
          <Toggle label="Mood emojis" hint="Characters tag how they feel, shown in Histories and the chat header." checked={s.moodTags !== false} onChange={(v) => set({ moodTags: v })} />
          <label className="field" data-keywords="reply length long short tokens words limit cap max maximum">
            Longest reply
            <select value={s.replyCapWords ?? 0} onChange={(e) => set({ replyCapWords: Number(e.target.value) })} data-testid="set-reply-cap">
              {REPLY_CAPS.map((w) => (
                <option key={w} value={w}>
                  {w ? `About ${w} words` : 'No limit'}
                </option>
              ))}
            </select>
            <small className="hint">The length of each text comes from who they are, the story and their mood: one word, or a long rush when the moment calls for it. This is the only limit, and a character can have their own on their profile.</small>
          </label>
          <Toggle
            label="Texting extras"
            hint="Tap-backs on your texts, songs they're listening to, where they are, GIFs, promises to text you later, leaving you on read when upset, and unsending."
            checked={s.textingExtras !== false}
            onChange={(v) => set({ textingExtras: v })}
            testId="toggle-texting-extras"
          />
          <Toggle label="Replies in bursts" hint="Long replies arrive as a few quick texts, like a real person typing." checked={s.bursts !== false} onChange={(v) => set({ bursts: v })} />
          <Toggle
            label="Characters send GIFs"
            hint="Uses your GIPHY or Tenor key (Images below). Without one they send a sticker instead."
            checked={s.gifsFromCharacters !== false}
            onChange={(v) => set({ gifsFromCharacters: v })}
          />
          <Toggle
            label="Reply suggestions"
            hint="Three ideas for what to say next (sweet, funny, bold) above the message bar. Uses one small AI request per reply."
            checked={s.replySuggestions !== false}
            onChange={(v) => set({ replySuggestions: v })}
            testId="toggle-suggestions"
          />
          <Toggle label="Online and last seen" hint="A green dot when they're around, and when they were last on." checked={s.showPresence !== false} onChange={(v) => set({ showPresence: v })} />
          <Toggle
            label="Daily moments"
            hint="Once a day, someone you talk to texts first about their day."
            checked={s.dailyMoments !== false}
            onChange={(v) => set({ dailyMoments: v })}
          />
          <label className="field" data-keywords="birthday birth date celebrate anniversary">
            Your birthday
            <input type="date" value={s.userBirthday ?? ''} onChange={(e) => set({ userBirthday: e.target.value })} data-testid="user-birthday" />
            <small className="hint">Up to three of your favorite characters text you on the day. Chat anniversaries (one month, 100 days, every year) are celebrated too.</small>
          </label>
          <Toggle label="Screen effects" hint="Confetti, hearts, fireworks and more fill the screen when a text is sent with one." checked={s.screenEffects !== false} onChange={(v) => set({ screenEffects: v })} testId="toggle-screen-effects" />
          <Toggle
            label="Effects from words"
            hint="“Happy birthday” brings balloons, “congrats” confetti, “I love you” hearts. Works both ways."
            checked={s.autoEffects !== false}
            onChange={(v) => set({ autoEffects: v })}
            testId="toggle-auto-effects"
          />
          <Toggle label="Double-tap to ❤️" hint="Double-tap one of their texts to heart it." checked={s.doubleTapHeart !== false} onChange={(v) => set({ doubleTapHeart: v })} testId="toggle-double-tap" />
          <Toggle
            label="Choice moments"
            hint="At a turning point, they may offer you two or three ways forward as cards above the message box. ⋮ → What now? asks for some any time."
            checked={s.storyChoices !== false}
            onChange={(v) => set({ storyChoices: v })}
            testId="toggle-story-choices"
          />
          <Toggle label="Link previews" hint="Links they share show a picture made from the title. Off: just an icon." checked={s.linkThumbs !== false} onChange={(v) => set({ linkThumbs: v })} testId="toggle-link-thumbs" />
          <Toggle
            label="Late-night texting"
            hint="After midnight they get sleepier, softer and more honest, and may ask why you're still up."
            checked={s.lateNight !== false}
            onChange={(v) => set({ lateNight: v })}
            testId="toggle-late-night"
          />
          <p className="hint">Hold the send button for effects, invisible ink, view-once photos and scheduling. Type a few words and tap 🪄 to have it written in your voice.</p>
        </Section>

        <Section title="Photos & stickers" id="set-photos">
          <Toggle
            label="Characters can send photos"
            hint="Ask for a picture and they may send a photorealistic photo or selfie that matches the conversation. It also goes into their Storybook."
            checked={s.photos !== false}
            onChange={(v) => set({ photos: v })}
          />
          <Toggle label="Their own stickers" hint="Make a sticker pack of a character on their contact card; they send them in texts and you can send them back. Not for real people." checked={s.stickerPacks !== false} onChange={(v) => set({ stickerPacks: v })} testId="toggle-sticker-packs" />
          <Toggle label="Memes" hint="Now and then they send a meme about something you said." checked={s.memes !== false} onChange={(v) => set({ memes: v })} testId="toggle-memes" />
          <Toggle label="Short clips" hint="Tiny looping clips of them waving, laughing or winking, made from a selfie. Three pictures each. Not for real people." checked={s.clips !== false} onChange={(v) => set({ clips: v })} testId="toggle-clips" />
          <Toggle label="Doodles" hint="Draw something for them from the sticker sheet; they react, and sometimes doodle back." checked={s.doodles !== false} onChange={(v) => set({ doodles: v })} testId="toggle-doodles" />
        </Section>

        <Section title="Voice & calls" id="set-voice-calls">
          <Toggle label="Read replies aloud automatically" checked={s.ttsEnabled} onChange={(v) => set({ ttsEnabled: v })} />
          <Toggle label="Speech to text" checked={s.sttEnabled} onChange={(v) => set({ sttEnabled: v })} />
          <label className="field">
            Speech to text mode
            <select value={s.sttMode} onChange={(e) => set({ sttMode: e.target.value })}>
              <option value="tap">Tap to talk</option>
              <option value="always">Always on</option>
            </select>
          </label>
          <label className="field" data-keywords="voice note message audio">
            Voice messages from characters
            <select value={s.voiceNotes ?? 'sometimes'} onChange={(e) => set({ voiceNotes: e.target.value })} data-testid="set-voice-notes">
              <option value="off">Never</option>
              <option value="sometimes">Now and then</option>
              <option value="often">Often</option>
            </select>
            <small className="hint">They talk instead of typing when it fits. Hold the mic button to send your own.</small>
          </label>
          <Toggle
            label="Voices follow the mood"
            hint="Whispering, laughing, annoyed or breathless, from the mood and *actions* of each message. Works best with OpenAI, Gemini or an ElevenLabs v3 voice."
            checked={s.voiceEmotion !== false}
            onChange={(v) => set({ voiceEmotion: v })}
          />
          <Toggle label="They can call you" hint="Now and then a character phones you. Miss it and they leave a voicemail." checked={s.incomingCalls !== false} onChange={(v) => set({ incomingCalls: v })} testId="toggle-incoming-calls" />
          <label className="field" data-keywords="live realtime voice call interrupt openai gemini">
            Live voice on calls
            <select value={s.liveVoice ?? 'auto'} onChange={(e) => set({ liveVoice: e.target.value })} data-testid="set-live-voice">
              <option value="auto">Automatic (OpenAI, then Gemini)</option>
              <option value="openai">OpenAI Realtime</option>
              <option value="gemini">Gemini Live</option>
              <option value="off">Off (take turns)</option>
            </select>
            <small className="hint">Live voice hears you all the time and stops talking the moment you interrupt. It needs an OpenAI or Gemini key. Without one, calls take turns: you talk, then they answer in their AI voice.</small>
          </label>
          {(s.liveVoice ?? 'auto') !== 'off' && (
            <>
              <label className="field">
                OpenAI live model
                <input value={s.liveModels?.openai ?? ''} placeholder="gpt-realtime" onChange={(e) => set({ liveModels: { ...(s.liveModels ?? {}), openai: e.target.value } })} />
              </label>
              <label className="field">
                Gemini live model
                <input value={s.liveModels?.gemini ?? ''} placeholder="gemini-2.5-flash-native-audio-preview-09-2025" onChange={(e) => set({ liveModels: { ...(s.liveModels ?? {}), gemini: e.target.value } })} />
              </label>
            </>
          )}
          <Toggle label="Captions on calls" hint="What each of you says, written along the bottom of the call." checked={s.callCaptions !== false} onChange={(v) => set({ callCaptions: v })} />
          <Toggle label="Silent ringtone" hint="Incoming calls only vibrate." checked={!!s.muteRingtone} onChange={(v) => set({ muteRingtone: v })} />
          <Toggle
            label="Living profile pictures"
            hint="Photos in the chat header and on video calls gently breathe. With an image service that can edit pictures (Gemini, OpenAI, fal or Replicate), they blink too. Not for photos of real people."
            checked={s.livingPhotos !== false}
            onChange={(v) => set({ livingPhotos: v })}
            testId="toggle-living"
          />
          <label className="field" data-keywords="ambient ambience background sound rain cafe scene">
            Ambient sound
            <select value={s.ambience ?? 'menu'} onChange={(e) => set({ ambience: e.target.value })} data-testid="set-ambience">
              <option value="menu">When I turn it on in a chat</option>
              <option value="auto">Always, when the chat has a scene</option>
              <option value="off">Off</option>
            </select>
            <small className="hint">Rain, a busy café, waves, a crackling fire… matched to the scene you're in. Turn it on from a chat's ⋮ menu → 🎨 Look & sound.</small>
          </label>
          {(s.ambience ?? 'menu') !== 'off' && (
            <>
              <label className="field">
                Ambient volume · {s.ambienceVolume ?? 35}%
                <input type="range" min="5" max="100" step="5" value={s.ambienceVolume ?? 35} onChange={(e) => set({ ambienceVolume: Number(e.target.value) })} data-testid="set-ambience-volume" />
              </label>
              <Toggle
                label="Generated sounds"
                hint="With an ElevenLabs key, ambient sounds and the ▶ on Hear notes are made by ElevenLabs. Off, or without a key, the built-in sounds are used."
                checked={s.ambienceEngine !== 'builtin'}
                onChange={(v) => set({ ambienceEngine: v ? 'auto' : 'builtin' })}
              />
            </>
          )}
        </Section>

        <h2 className="set-group" id="grp-story-world" hidden={!!query}>
          Story & world
        </h2>
        <Section title="Story & relationships" id="set-story">
          <Toggle
            label="Relationship meter"
            hint="Closeness, trust and tension shift as you talk (a ring around their photo) and change how they act. Uses one small AI request every few messages."
            checked={s.relationships !== false}
            onChange={(v) => set({ relationships: v })}
            testId="toggle-relationships"
          />
          <Toggle label="Diaries" hint="After a day of texting, each character writes a private diary entry you can read on their contact card." checked={s.diaries !== false} onChange={(v) => set({ diaries: v })} testId="toggle-diaries" />
          <Toggle
            label="Their lives move on"
            hint="Every week or so something happens to a character (a new job, a move, a pet) and they tell you. Not for real people."
            checked={s.lifeEvents !== false}
            onChange={(v) => set({ lifeEvents: v })}
            testId="toggle-life-events"
          />
          <Toggle label="Secrets" hint="Each character keeps three secrets that come out as you get closer. Not for real people." checked={s.secrets !== false} onChange={(v) => set({ secrets: v })} testId="toggle-secrets" />
          <Toggle
            label="Today's outfit"
            hint="They decide what they wear each day, their selfies match it, and some mornings they ask you to pick. Not for real people."
            checked={s.outfits !== false}
            onChange={(v) => set({ outfits: v })}
            testId="toggle-outfits"
          />
          <Toggle
            label="People in their lives"
            hint="Characters keep a steady cast of family, friends and coworkers, mention them by name and pass on their news. Fill it in on a contact card. Real people only get the ones you add."
            checked={s.castLife !== false}
            onChange={(v) => set({ castLife: v })}
            testId="toggle-cast"
          />
          <Toggle label="Group chat colors" hint="Each person in a group chat gets their own color." checked={s.groupColors !== false} onChange={(v) => set({ groupColors: v })} testId="toggle-group-colors" />
          <button type="button" className="btn wide" data-testid="open-world-book" data-keywords="world book lore lorebook places" onClick={() => setWorldBook(true)}>
            📚 World book{(s.worldBook ?? []).length ? ` (${s.worldBook.length})` : ''}
          </button>
          {worldBook && <WorldBookWindow onClose={() => setWorldBook(false)} />}
          <label className="field" data-keywords="grow growth change evolve persona">
            Characters change every
            <select value={s.growthEvery ?? 50} onChange={(e) => set({ growthEvery: Number(e.target.value) })}>
              {[25, 50, 100, 200].map((n) => (
                <option key={n} value={n}>
                  {n} messages
                </option>
              ))}
            </select>
            <small className="hint">Their notes update from what happened between you. Turn it off or roll it back per character on their contact card.</small>
          </label>
          <Toggle label="Scene cards" hint="When the story moves somewhere new, a card with the place and time slides in." checked={s.sceneCards !== false} onChange={(v) => set({ sceneCards: v })} testId="toggle-scenes" />
          <Toggle label="Pictures on scene cards" hint="Paints each new scene with your image service." checked={s.scenePictures !== false} onChange={(v) => set({ scenePictures: v })} />
          <Toggle label="“Previously on…”" hint="Come back after six hours or more and get a short recap of where you left off." checked={s.recaps !== false} onChange={(v) => set({ recaps: v })} />
          <Toggle label="Chapters" hint="Long chats are split into named chapters with a summary and a cover picture (Storybook tab)." checked={s.chapters !== false} onChange={(v) => set({ chapters: v })} />
          <label className="field" data-keywords="chapter length">
            Chapter length
            <select value={s.chapterSize ?? 40} onChange={(e) => set({ chapterSize: Number(e.target.value) })}>
              {[20, 40, 80, 150].map((n) => (
                <option key={n} value={n}>
                  {n} messages
                </option>
              ))}
            </select>
          </label>
          <Toggle label="Stories" hint="Characters post 24-hour stories, photos from their day, at the top of your chats." checked={s.stories !== false} onChange={(v) => set({ stories: v })} testId="toggle-stories" />
          <Toggle label="Social feed" hint="Characters post, comment on each other's posts and like yours." checked={s.feed !== false} onChange={(v) => set({ feed: v })} testId="toggle-feed" />
          <p className="hint">In each chat's ⋮ menu: 🎬 Story has scenarios, the narrator, time skips, plot twists and the story map; 🎲 Together has games, dates, polls and countdowns.</p>
          <Toggle label="Auto banter" hint="In group chats, characters keep talking after a pause." checked={s.autoBanter} onChange={(v) => set({ autoBanter: v })} />
          <Toggle
            label="Auto-remove characters from story events"
            hint="When a reply clearly takes someone out of the scene, they leave the chat."
            checked={s.autoRemoveCharacters}
            onChange={(v) => set({ autoRemoveCharacters: v })}
          />
        </Section>

        <Section title="Real world" id="set-world">
          <Toggle
            label="Holidays and seasons"
            hint="They know what season it is and which holidays are coming, and greet you on the big ones."
            checked={s.holidays !== false}
            onChange={(v) => set({ holidays: v })}
            testId="toggle-holidays"
          />
          <Toggle label="Seasonal touches" hint="Snow on your chat list in December, a little magic at Halloween and Valentine's." checked={s.seasonal !== false} onChange={(v) => set({ seasonal: v })} testId="toggle-seasonal" />
          <label className="field" data-keywords="country region holidays thanksgiving">
            Holidays from
            <select value={s.region ?? ''} onChange={(e) => set({ region: e.target.value })} data-testid="region-select">
              <option value="">Automatic ({REGIONS.find(([id]) => id === regionOf({}))?.[1] ?? regionOf({})})</option>
              {REGIONS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Toggle
            label="What's happening"
            hint="Once a day, a web search finds real news, matches and releases each character would care about, so they can bring them up. Needs a Gemini, OpenAI or Anthropic key."
            checked={s.news !== false}
            onChange={(v) => set({ news: v })}
            testId="toggle-news"
          />
          <Toggle
            label="Real weather"
            hint="They know the weather where you are (and where they live, if you set it on their contact). From Open-Meteo, free, no key."
            checked={!!s.weather}
            onChange={(v) => {
              set({ weather: v })
              if (v) window.setTimeout(() => app.warmWeather?.(), 50)
            }}
            testId="toggle-weather"
          />
          {s.weather && (
            <PlacePicker
              label="Where you are"
              value={s.weatherPlace}
              onChange={(p) => {
                set({ weatherPlace: p ?? undefined })
                if (p) window.setTimeout(() => app.warmWeather?.(), 50)
              }}
              testId="weather-place"
            />
          )}
          {s.weather && (
            <div className="field" data-keywords="celsius fahrenheit temperature unit">
              Temperature
              <div className="seg" role="radiogroup" data-testid="temp-unit">
                {[
                  ['C', '°C'],
                  ['F', '°F'],
                ].map(([id, label]) => (
                  <button key={id} type="button" role="radio" aria-checked={(usesFahrenheit(s) ? 'F' : 'C') === id} className={(usesFahrenheit(s) ? 'F' : 'C') === id ? 'on' : ''} onClick={() => set({ tempUnit: id })}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="hint">Where a character lives and their time zone are set on their contact (Edit → Where they live).</p>
        </Section>

        <Section title="Satisfaction games" id="set-games">
          <Toggle
            label="Satisfaction games"
            hint="When a character demands you satisfy them, they can hand you a quick rhythm challenge. Your score goes back to them. Never for contacts based on real people."
            checked={s.games !== false}
            onChange={(v) => set({ games: v })}
            testId="games-toggle"
          />
          {s.games !== false && (
            <>
              <label className="field">
                How often
                <select value={s.gameFrequency ?? 'normal'} onChange={(e) => set({ gameFrequency: e.target.value })}>
                  <option value="rare">Rarely (at most every 12 messages)</option>
                  <option value="normal">Sometimes (at most every 6)</option>
                  <option value="often">Often (at most every 3)</option>
                </select>
              </label>
              <label className="field">
                <span className="slider-label">
                  Difficulty adjustment <b>{['Much easier', 'Easier', 'As the scene sets it', 'Harder', 'Much harder'][(s.gameDifficulty ?? 0) + 2]}</b>
                </span>
                <input type="range" min={-2} max={2} step={1} value={s.gameDifficulty ?? 0} onChange={(e) => set({ gameDifficulty: Number(e.target.value) })} />
              </label>
              <Toggle label="Game sounds" checked={s.gameSound !== false} onChange={(v) => set({ gameSound: v })} />
              <Toggle label="Game vibration" checked={s.gameVibrate !== false} onChange={(v) => set({ gameVibrate: v })} />
              <div className="try-games">
                {Object.entries(GAMES).map(([id, g]) => (
                  <button key={id} type="button" className="chip" onClick={() => setTryGame(id)} data-testid={`try-${id}`}>
                    {g.icon} {g.name}
                  </button>
                ))}
              </div>
              <p className="hint">Tap one to try it.</p>
            </>
          )}
        </Section>

        <h2 className="set-group" id="grp-ai" hidden={!!query}>
          AI
        </h2>
        <Section title="API keys" id="set-keys">
          <p className="hint">Keys stay in this browser. A green key means the provider accepted it.</p>
          <div className="key-grid">
            {PROVIDERS.map((p) => (
              <button key={p} className={`key-card ${s.keyStatus[p] === 'valid' ? 'valid' : ''} ${keyProvider === p ? 'picked' : ''}`} onClick={() => setKeyProvider(p)}>
                <span className={`key-icon ${s.keyStatus[p] === 'valid' ? 'ok' : ''}`}>{s.keyStatus[p] === 'valid' ? <IconCheck size={18} /> : <IconKey size={18} />}</span>
                {PROVIDER_LABELS[p]}
                {s.keys[p]?.trim() && s.keyStatus[p] !== 'valid' ? <small>key set</small> : null}
              </button>
            ))}
          </div>
          <div className="key-panel">
            <label>
              {PROVIDER_LABELS[keyProvider]} key
              <input
                type="password"
                value={s.keys[keyProvider] ?? ''}
                placeholder="Paste key"
                autoComplete="off"
                onChange={(e) => set({ keys: { ...s.keys, [keyProvider]: e.target.value } })}
              />
            </label>
            <button onClick={() => app.validateKey(keyProvider)}>Check key</button>
            {s.keyStatus[keyProvider] === 'valid' && <p className="ok-text">Accepted.</p>}
            {s.keyStatus[keyProvider] === 'invalid' && <p className="bad-text">Rejected. Check the key.</p>}
            {s.keyStatus[keyProvider] === 'cors' && <p className="bad-text">The browser blocked this provider. Gemini usually works directly from the page.</p>}
          </div>
        </Section>

        <Section title="Models" id="models">
          <p className="hint">
            One fallback chain across every provider, top to bottom. If a model refuses or gets blocked, the next one tries, up to 10 attempts. Rate-limited or missing models turn red and
            uncheck.
          </p>
          <div className="model-tools">
            <button className="primary" disabled={testing} onClick={() => (setTesting(true), app.testConnection().then(setTestResult).finally(() => setTesting(false)))}>
              {testing ? 'Testing…' : 'Test connection'}
            </button>
            <button type="button" className="text-action" onClick={() => set({ expandedProviders: Object.fromEntries(groups.map((g) => [g, true])) })}>
              Expand all
            </button>
            <button type="button" className="text-action" onClick={() => set({ expandedProviders: {} })}>
              Collapse all
            </button>
          </div>
          {testResult && <p className="test-result">{testResult}</p>}
          <Toggle
            label="Smart model picker"
            hint={
              smartCounts.fast && smartCounts.best
                ? `Small talk and background extras use your fastest checked model (${smartCounts.fastName}); big moments use your best one (${smartCounts.bestName}).`
                : 'Small talk and background extras use your fastest checked model; big moments use your best one. Check at least one fast model (Flash-Lite, mini, Haiku…) and one big one (Pro, Opus, Sonnet…).'
            }
            checked={s.modelPicker === 'smart'}
            onChange={(v) => set({ modelPicker: v ? 'smart' : 'off' })}
            testId="toggle-model-picker"
          />
          <Toggle
            label="Backup providers"
            hint="If a service fails (busy, out of credit, down), the next one you have a key for answers instead, quietly. The order is the order of the groups below. Off: only your first service is used."
            checked={s.backupProviders !== false}
            onChange={(v) => set({ backupProviders: v })}
            testId="toggle-backup-providers"
          />
          <Toggle
            label="Continuity check"
            hint="Before a text goes out, a quick second look compares any names, numbers and facts in it with what they remember, and fixes slips (like the wrong sister's name). Only runs when a text mentions something specific."
            checked={s.continuityCheck !== false}
            onChange={(v) => set({ continuityCheck: v })}
            testId="toggle-continuity"
          />
          <Toggle
            label="Learn from 👍 and 👎"
            hint="Rate their texts from the message menu (or hold a text a little longer). After a few, each character turns your ratings into style notes you can see and edit on their profile."
            checked={s.learnStyle !== false}
            onChange={(v) => set({ learnStyle: v })}
            testId="toggle-learn-style"
          />
          <label className="field">
            Minimum delay between requests: {s.minDelayMs} ms
            <input type="range" min={0} max={10000} step={100} value={s.minDelayMs} onChange={(e) => set({ minDelayMs: Number(e.target.value) })} />
          </label>
          <div className="model-groups">
            {groups.map((provider, gi) => {
              const list = s.models.map((m, i) => ({ m, i })).filter(({ m }) => m.provider === provider)
              const on = list.filter(({ m }) => m.enabled).length
              const failed = list.filter(({ m }) => m.failed).length
              const hasKey = !!s.keys[provider]?.trim()
              const open = !!expanded[provider]
              return (
                <div key={provider} className={`model-group ${open ? 'open' : ''}`} data-provider={provider} data-testid={`group-${provider}`}>
                  <div className="group-head">
                    <button type="button" className="group-toggle" onClick={() => set({ expandedProviders: { ...expanded, [provider]: !open } })} aria-expanded={open}>
                      <span className="chev">{open ? '▾' : '▸'}</span>
                      <span className="group-name">{PROVIDER_LABELS[provider]}</span>
                      <small>
                        {on}/{list.length} on{failed ? ` · ${failed} failed` : ''}
                        {hasKey ? '' : ' · needs key'}
                      </small>
                    </button>
                    <input type="checkbox" className="switch" checked={on > 0} aria-label={`All ${PROVIDER_LABELS[provider]} models`} onChange={(e) => setGroup(provider, e.target.checked)} />
                    <span className="nudge">
                      <button aria-label="Move provider up" onClick={() => moveGroup(provider, -1)} disabled={gi === 0}>
                        ↑
                      </button>
                      <button aria-label="Move provider down" onClick={() => moveGroup(provider, 1)} disabled={gi === groups.length - 1}>
                        ↓
                      </button>
                    </span>
                  </div>
                  {open && (
                    <ul className="model-list">
                      {list.map(({ m, i }) => (
                        <li key={`${m.provider}-${m.id}-${i}`} className={m.failed ? 'failed' : ''}>
                          <label>
                            <input
                              type="checkbox"
                              checked={m.enabled}
                              onChange={(e) =>
                                set({ models: s.models.map((x, k) => (k === i ? { ...x, enabled: e.target.checked, failed: !e.target.checked && x.failed } : x)) })
                              }
                            />
                            <span>
                              <strong>{m.id}</strong>
                              <small>{m.failed ? 'could not connect' : ''}</small>
                            </span>
                          </label>
                          <span className="nudge">
                            <button aria-label="Move up" onClick={() => moveModel(i, -1)}>
                              ↑
                            </button>
                            <button aria-label="Move down" onClick={() => moveModel(i, 1)}>
                              ↓
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
          <div className="add-model">
            <select value={customProvider} onChange={(e) => setCustomProvider(e.target.value)} aria-label="Provider">
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABELS[p]}
                </option>
              ))}
            </select>
            <input value={customModel} placeholder="Custom model id" aria-label="Custom model id" onChange={(e) => setCustomModel(e.target.value)} />
            <button
              onClick={() => {
                const id = customModel.trim()
                if (!id || s.models.some((m) => m.provider === customProvider && m.id === id)) return
                set({ models: [...s.models, { id, provider: customProvider, enabled: true, failed: false }], expandedProviders: { ...expanded, [customProvider]: true } })
                setCustomModel('')
              }}
            >
              Add
            </button>
          </div>
        </Section>

        <Section title="Memory" id="set-memory">
          <Toggle
            label="Remember things automatically"
            hint="Every few messages, characters note facts about themselves and you (a chat's ⋮ menu → 🧠 Memory)."
            checked={s.autoMemory !== false}
            onChange={(v) => set({ autoMemory: v })}
          />
          <Toggle
            label="Long memory"
            hint="Before each reply, search the whole history for moments that matter to what you're saying, so characters remember things from hundreds of messages ago. Runs on this phone."
            checked={s.longMemory !== false}
            onChange={(v) => set({ longMemory: v })}
            testId="toggle-long-memory"
          />
        </Section>

        <Section title="Private mode · on-device AI" id="set-private">
          <PrivateMode Toggle={Toggle} />
        </Section>

        <Section title="Voices" id="set-voice">
          <p className="hint">
            Real AI voices read messages in each character's own voice. Automatic picks the best one you have a key for: ElevenLabs, then OpenAI, then Gemini (your chat keys work), then
            the free Pollinations voice. The robotic device voice is only the last resort.
          </p>
          <label className="field">
            Voice engine
            <select value={s.voiceProvider ?? 'auto'} onChange={(e) => set({ voiceProvider: e.target.value })} data-testid="voice-engine">
              {VOICE_ENGINES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                  {v.id !== 'auto' && v.id !== 'browser' && v.id !== 'pollinations' && !engineReady(v.id, s) ? ' (needs key)' : ''}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">Using now: {VOICE_ENGINES.find((v) => v.id === activeEngine(s))?.label}</p>
          <button type="button" className="key-panel-btn" onClick={() => setVoiceBuilder(true)} data-testid="settings-voice-builder">
            Custom HD voice builder
          </button>
          {voiceBuilder && <VoiceBuilder onClose={() => setVoiceBuilder(false)} />}
          <label className="field">
            ElevenLabs key
            <input
              type="password"
              value={s.voiceKeys?.elevenlabs ?? ''}
              placeholder="From elevenlabs.io → Profile → API keys"
              onChange={(e) => set({ voiceKeys: { ...s.voiceKeys, elevenlabs: e.target.value } })}
            />
          </label>
          <details className="fold">
            <summary>Separate voice keys and models</summary>
            <label className="field">
              OpenAI voice key (blank uses your OpenAI chat key)
              <input type="password" value={s.voiceKeys?.openai ?? ''} onChange={(e) => set({ voiceKeys: { ...s.voiceKeys, openai: e.target.value } })} />
            </label>
            <label className="field">
              Gemini voice key (blank uses your Gemini chat key)
              <input type="password" value={s.voiceKeys?.gemini ?? ''} onChange={(e) => set({ voiceKeys: { ...s.voiceKeys, gemini: e.target.value } })} />
            </label>
            <label className="field">
              Cartesia key
              <input type="password" value={s.voiceKeys?.cartesia ?? ''} onChange={(e) => set({ voiceKeys: { ...s.voiceKeys, cartesia: e.target.value } })} data-testid="voice-key-cartesia" />
            </label>
            <label className="field">
              Fish Audio key
              <input type="password" value={s.voiceKeys?.fish ?? ''} onChange={(e) => set({ voiceKeys: { ...s.voiceKeys, fish: e.target.value } })} data-testid="voice-key-fish" />
            </label>
            <label className="field">
              Kokoro / local TTS address
              <input value={s.voiceKokoroUrl ?? ''} placeholder="http://127.0.0.1:8880" onChange={(e) => set({ voiceKokoroUrl: e.target.value })} data-testid="voice-kokoro-url" />
            </label>
            {Object.entries(DEFAULT_VOICE_MODELS).map(([engine, def]) => (
              <label key={engine} className="field">
                {VOICE_ENGINES.find((v) => v.id === engine)?.label} model
                <input value={s.voiceModels?.[engine] ?? ''} placeholder={def} onChange={(e) => set({ voiceModels: { ...s.voiceModels, [engine]: e.target.value } })} />
              </label>
            ))}
          </details>
          <Toggle label="Read *actions* aloud too" hint="Off: only the spoken words are read." checked={s.readActions} onChange={(v) => set({ readActions: v })} />
          <button
            type="button"
            className="key-panel-btn"
            onClick={async () => {
              setVoiceTest('Speaking…')
              await speak('Hey. This is how I sound now. Pretty good, right?', { id: 'voice-test', name: 'Test', gender: 'female', description: 'friendly' }, s, (why) =>
                setVoiceTest(`AI voice failed, used device voice: ${why}`),
              )
              setVoiceTest((t) => (t === 'Speaking…' ? '' : t))
            }}
          >
            🔊 Test voice
          </button>
          {voiceTest && <p className="hint">{voiceTest}</p>}
        </Section>

        <Section title="Images" id="set-images">
          <p className="hint">Storybook and Imagine pictures are saved on this device and stay after you close the app.</p>
          <label className="field" data-keywords="smart imagine context window turns">
            Smart Imagine context
            <input
              type="number"
              min={1}
              max={20}
              value={s.smartImagineWindow ?? 6}
              onChange={(e) => set({ smartImagineWindow: Math.max(1, Math.min(20, Number(e.target.value) || 6)) })}
              data-testid="smart-imagine-window"
            />
            <small className="hint">How many earlier turns Smart Imagine reads besides the current message.</small>
          </label>
          <Toggle
            label="Smart Imagine is the first choice"
            hint="On Imagine menus, Smart Imagine is listed before the plain one. Both stay available."
            checked={!!s.smartImagineDefault}
            onChange={(v) => set({ smartImagineDefault: v })}
            testId="smart-imagine-default"
          />
          <label className="field" data-keywords="image style watercolor anime default">
            Default image style
            <input
              value={s.imageStyle ?? ''}
              maxLength={100}
              placeholder="watercolor illustration"
              onChange={(e) => set({ imageStyle: e.target.value.slice(0, 100) })}
              data-testid="default-image-style"
            />
            <small className="hint">Appended when a character has no style of their own. About 100 characters.</small>
          </label>
          <Toggle
            label="Smart order"
            hint="Providers you have a key for go first (they are far more reliable), then the free ones. Free ones retry on failure."
            checked={s.smartImageOrder !== false}
            onChange={(v) => set({ smartImageOrder: v })}
          />
          <label className="field">
            Images per request: {s.imagesPerRequest}
            <input type="range" min={1} max={12} step={1} value={s.imagesPerRequest} onChange={(e) => set({ imagesPerRequest: Number(e.target.value) })} />
          </label>
          <ul className="model-list">
            {s.imageProviders.map((p, i) => {
              const info = IMAGE_PROVIDERS.find((x) => x.id === p.id)
              if (!info) return null
              return (
                <li key={p.id}>
                  <label>
                    <input type="checkbox" checked={p.enabled} onChange={(e) => set({ imageProviders: s.imageProviders.map((x, k) => (k === i ? { ...x, enabled: e.target.checked } : x)) })} />
                    <span>
                      <strong>{info.label}</strong>
                      <small>
                        {info.adult && !s.adultImagesOk
                          ? ' off until you confirm 18+ below'
                          : p.id === 'local'
                            ? s.localImageUrl?.trim()
                              ? ' address set'
                              : ' needs your computer’s address'
                            : info.needsKey
                              ? s.imageKeys[p.id] || s.keys[p.id]
                                ? ' key set'
                                : ' needs key'
                              : ' free, no key'}
                      </small>
                    </span>
                  </label>
                  {info.needsKey && (
                    <input
                      className="mini-key"
                      type="password"
                      placeholder="Key"
                      aria-label={`${info.label} image key`}
                      value={s.imageKeys[p.id] ?? ''}
                      onChange={(e) => set({ imageKeys: { ...s.imageKeys, [p.id]: e.target.value } })}
                    />
                  )}
                  <span className="nudge">
                    <button
                      aria-label="Move up"
                      onClick={() => {
                        if (i === 0) return
                        const list = [...s.imageProviders]
                        ;[list[i - 1], list[i]] = [list[i], list[i - 1]]
                        set({ imageProviders: list })
                      }}
                    >
                      ↑
                    </button>
                    <button
                      aria-label="Move down"
                      onClick={() => {
                        if (i === s.imageProviders.length - 1) return
                        const list = [...s.imageProviders]
                        ;[list[i + 1], list[i]] = [list[i], list[i + 1]]
                        set({ imageProviders: list })
                      }}
                    >
                      ↓
                    </button>
                  </span>
                </li>
              )
            })}
          </ul>
          <h3 className="sub-head">Adult pictures (18+)</h3>
          <p className="hint">
            Mainstream picture services refuse adult content. Venice (pay per picture, about 1¢ each) and your own Stable Diffusion allow it for adult fictional characters. Every prompt sent to them is checked first: anything that mentions a minor or something childlike is refused, and each request says the people are adults. In a chat, ⋮ → Look &amp; sound → Generate image uses only these.
          </p>
          <Toggle
            label="I’m 18 or older, and these pictures show only fictional adults"
            hint="Needed before Venice or your own Stable Diffusion is ever used."
            checked={s.adultImagesOk === true}
            onChange={(v) => set({ adultImagesOk: v })}
          />
          <label className="field">
            Venice model
            <input value={s.veniceModel ?? ''} placeholder="lustify-v8" onChange={(e) => set({ veniceModel: e.target.value })} data-testid="venice-model" />
          </label>
          <p className="hint">Get the Venice key at venice.ai (Settings → API) and paste it in the Venice row above. It stays on this device, never in a backup.</p>
          <label className="field">
            Your computer’s Stable Diffusion address
            <input value={s.localImageUrl ?? ''} placeholder="http://127.0.0.1:7860" onChange={(e) => set({ localImageUrl: e.target.value })} data-testid="local-sd-url" />
          </label>
          <p className="hint">Only works in a browser on the same computer, with AUTOMATIC1111 or Forge started with --api and --cors-allow-origins (see the README).</p>
          <h3 className="sub-head">Direct picture labs</h3>
          <DirectLabs />
          <h3 className="sub-head">GIFs</h3>
          <p className="hint">Free keys from developers.giphy.com or Tenor (Google Cloud). Used for the GIFs tab and for GIFs characters send.</p>
          <label className="field">
            GIPHY key
            <input type="password" value={s.imageKeys?.giphy ?? ''} onChange={(e) => set({ imageKeys: { ...s.imageKeys, giphy: e.target.value } })} data-testid="giphy-key" />
          </label>
          <label className="field">
            Tenor key
            <input type="password" value={s.imageKeys?.tenor ?? ''} onChange={(e) => set({ imageKeys: { ...s.imageKeys, tenor: e.target.value } })} />
          </label>
        </Section>

        <h2 className="set-group" id="grp-your-data" hidden={!!query}>
          Your data
        </h2>
        <Section title="Backup & restore" id="set-backup">
          <BackupSection />
          <DriveBackup Toggle={Toggle} />
          <DriveSync Toggle={Toggle} />
        </Section>

        <Section title="Storage" id="set-storage">
          <StorageManager />
        </Section>

        <h2 className="set-group" id="grp-help" hidden={!!query}>
          Help
        </h2>
        <Section title="Keyboard shortcuts" id="set-keys-help">
          <dl className="keys-list" data-keywords="keyboard shortcut hotkey ctrl">
            {SHORTCUTS.map(([k, what]) => (
              <div key={k}>
                <dt>
                  {k.split(' ').map((p, i) => (p === '/' ? <span key={i}> / </span> : <kbd key={i}>{p}</kbd>))}
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
          <p className="hint">On a phone, long-press the app icon for shortcuts to your last chat, your top pinned chat, search, and a new chat.</p>
        </Section>

        <Section title="Advanced" id="set-advanced">
          <label className="field">
            Optional proxy prefix
            <input value={s.proxyBase} placeholder="Leave blank" onChange={(e) => set({ proxyBase: e.target.value })} data-testid="proxy-base" />
            <small className="hint">Most people leave this empty. Every AI request goes to this address first, so a wrong one stops all replies. The SIC relay can't be used here.</small>
          </label>
          <button type="button" className="key-panel-btn" onClick={() => app.go({ name: 'diagnostics' })}>
            🩺 Diagnostics
          </button>
        </Section>


        {tryResult && <p className="hint">{tryResult}</p>}
        {tryGame && (
          <GameOverlay
            game={{ type: tryGame, difficulty: 5, speed: 5, goal: 'Show me what you can do.' }}
            character={null}
            settings={s}
            onSkip={() => setTryGame(null)}
            onFinish={(r) => {
              setTryGame(null)
              setTryResult(`${GAMES[tryGame].name}: ${r.accuracy}% · ${r.rating}`)
            }}
          />
        )}

      </div>
    </div>
  )
}
