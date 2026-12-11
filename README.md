# character-messages

Character roleplay chats with a Google Messages look.

Live app: https://clebedzinski.github.io/character-messages/

## Layout

- `app/` is the source (React + Vite). Start in `app/src/ui/App.jsx`.
  - `src/store.js`: app state and every action (send, swipe, pin, histories, …)
  - `src/main.js`: AI providers, prompts, the retry loop, data and older screens
  - `src/voice.js`: AI voices (ElevenLabs, OpenAI, Gemini, Pollinations, device)
  - `src/images.js`: Storybook / Imagine image generation, saved on the device (also the adult-content services Venice and your own Stable Diffusion)
  - `src/adultimages.js`: the adults-only guard for those two services: refuses prompts that mention a minor or anything childlike, adds an "all adults" line and a negative prompt to every request
  - `src/importers.js`: chat/export parsers, ZIP reading, screenshot reading for Import contact
  - `src/research.js`: the Auto button (Wikipedia/Wikidata, web search, profile photos)
  - `src/transcribe.js`: video/audio transcription with speakers kept apart
  - `src/games/`: the five satisfaction rhythm games
  - `src/exporters.js`: chat export to TXT, XML, HTML, PDF and an illustrated book
  - `src/backup.js`: backup & restore of everything (pictures and voice notes included) as one .zip
  - `src/autobackup.js`: automatic backups every 10 minutes (when something changed) and on leaving the app, into the app's own storage and, if you pick one, a folder on the phone (plus a copy per day for 3 days). When the app opens to an empty database it restores the newest copy at once; otherwise a card offers one-tap restore
  - `src/appearance.js`: light / dark / black mode, text size, chat font, discreet mode
  - `src/haptics.js`, `src/notify.js`: vibration, message tones, quiet hours, notifications
  - `src/texting.js`: texting realism (hidden reply tags for tap-backs, songs, places, GIFs, promises, left on read, unsend; bursts; typos)
  - `src/gifs.js`: GIF search through GIPHY or Tenor
  - `src/achievements.js`: milestones worked out from saved chats
  - `src/life.js`: characters' lives and the story around them (relationship meter and labels, characters who change, personas in prompts, scene cards, narrator, "Previously on…", chapters, scenarios, dates, story map, games in a chat)
  - `src/social.js`: 24-hour stories and the social feed
  - `src/chatgames.js`: rules and computer players for truth or dare, 20 questions, trivia, tic-tac-toe, chess, "how well do you know me", never have I ever, two truths and a lie, and Pictionary
  - `src/media.js`: voice notes, phone and video calls, voicemail, "same photo, but…", locked looks, the gallery's favourites and albums
  - `src/voicenotes.js`, `src/calls.js`: recording and waveforms; phone and video call turns
  - `src/ambience.js`: ambient sound for scenes and "hear it for real"
  - `src/art.js`: chat wallpapers, comics and photo-journal captions
  - `src/ebook.js`: the illustrated book export (EPUB)
  - `src/flyin.js`: the avatar fly-in between the list and a chat
  - `src/diagnostics.js`: the request/error log behind Settings → Diagnostics (keys are never logged)
  - `src/recall.js`: long memory (on-device word matching that brings back moments from far back in a story)
  - `src/local.js`: private mode, an AI model that runs on the device with WebLLM (WebGPU); the library loads only when it's used
  - `src/sync.js`: Google Drive sync (a hidden app folder in your own Drive; newest change wins, deletions travel)
  - `src/drivebackup.js`, `src/ui/DriveBackup.jsx`: back up to Google Drive the easy way. You paste a small Google Apps Script (made in the app, with its own secret key) into script.google.com once and deploy it as a web app; the app then sends `.msgbackup` files to a "Messages backups" folder in your Drive by itself (when something changed, as often as you choose, optionally only on Wi-Fi), keeps one copy per day for the days you choose, and restores from any of them. It never needs signing in again, and API keys are never sent
  - `src/gen.js`, `src/ui/ImageInfo.jsx`: what went into each AI picture (exact prompt, reference pictures, service, size, seed, and the AI call that wrote the prompt); hold a picture a little longer than a long-press to see it. Every AI picture's long-press menu also has Regenerate (in place, with Undo), Generate another (a new message version, or in the same spot with the old one kept in the Gallery, or a choice for profile pictures), Edit prompt & regenerate, Edit prompt & generate another, and Image to prompt (a chat model that can see writes a prompt for the picture)
  - `src/effects.js`, `src/ui/Effects.jsx`: screen effects (confetti, hearts, fireworks, balloons, sparkles, snow) and big animated emoji
  - `src/world.js`: the real world around the story (late nights, time zones, seasons and holidays, real weather, countdowns) plus time skips and plot twists
  - `src/seasons.js`, `src/weather.js`: holiday dates by country and the seasons; real weather from Open-Meteo (no key), cached
  - `src/wrapped.js`, `src/ui/Wrapped.jsx`: your year with one character or with everyone, as tap-through cards
  - `src/lives.js`, `src/ui/Lives.jsx`: their lives: a private diary after each day of texting, things that happen to them over the weeks, secrets that unlock as you get closer, what they're listening to, their notes app, today's outfit, and the mood calendar
  - `src/story.js`, `src/ui/StoryTools.jsx`: choice moments, story goals with a progress ring, shared lists, and link, clue and list cards in texts (mystery mode lives with the other chat games in `src/chatgames.js` and `src/life.js`)
  - `src/replyinfo.js`, `src/ui/ReplyInfo.jsx`: what went into each reply (instructions, the conversation and memories it saw, model, timing, the raw answer), kept on this device only for the last 200; hold a text a little longer than a long-press to see it. 👍 / 👎 teach each character style notes
  - `src/cast.js`, `src/ui/Cast.jsx`: the cast: the people in each character's life (and their news), characters who know each other and the texts between them you can peek at, bringing someone into a chat for a scene, polls, a group's running jokes and colors, and the world book every character shares
  - `src/studio.js`, `src/ui/Studio.jsx`: the studio: photos of the two of you, each character's own sticker pack, memes, photo dumps, editing your photo, tiny looping clips, and doodles both ways (your drawing pad is in the sticker sheet)
  - `src/ui/Calls.jsx`: the Calls tab (every call with a searchable transcript) and wake-up and goodnight calls; sleepy calls with soft rain that hang up once you go quiet live in `src/media.js` and `src/ui/CallScreen.jsx`
  - `src/recap.js`, `src/ui/Recap.jsx`: story exports: an audio drama of a chat (narrator, everyone's voice, background sound) and a video recap of its photos and best lines
  - `src/ui/Keys.jsx`, `src/ui/Storage.jsx`: keyboard and home-screen shortcuts; Settings → Storage (what takes up room, safe clean-ups, keep data safe)
  - `src/cardgames.js`, `src/tablegames.js`, `src/ui/TableGames.jsx`: card games (blackjack, five-card draw poker, crazy eights) and word games (the daily five-letter word you solve together, word chain, emoji riddles), played in a chat
  - `src/news.js`: what's happening: once a day, a web search finds a few real, current things each character would care about, so they can bring them up (needs a Gemini, OpenAI or Anthropic key)
  - `src/cards.js`, `src/sharelink.js`, `src/ui/ShareCard.jsx`: character cards (PNG or JSON in the Character Card V2 format; lorebooks from cards go into the world book) and sharing someone as a QR code or link. Neither carries chats, memories or how they've changed with you
  - `src/ui/CompareModels.jsx`: hold a reply → Compare models, to see the same reply from up to three models side by side and keep the best
  - `src/tint.js`: one-on-one chats in the plain theme take their colors from the profile picture
  - `src/vault.js`, `src/safekv.js`: backups locked with a password (AES-GCM, key from PBKDF2): saved files, the backup-folder copies and the Drive copy. Only the key made from the password is kept, on the device
  - `src/applock.js`, `src/ui/AppLock.jsx`: the app lock (a PIN, plus fingerprint or face through the phone's own screen lock), hidden notification previews, and erasing this phone's copy if the PIN is forgotten
  - The morning summary lives in `src/notify.js` and `src/store.js`: texts that come in overnight wait and arrive as one notification, with a card on the chat list. On a tablet or computer, `src/ui/App.jsx` shows the chat list and the open chat side by side
  - `src/intro.js`: a character's introduction, the opening exchange a new chat starts with (their texts and yours, in order; when it ends with yours, they answer it). Older single greetings read as a one-line introduction, and `greeting` is kept as the first thing they say for cards and share links
  - `src/ui/ContactCard.jsx`, `src/ui/ProfileFields.jsx`: a character's profile, which is also where you change them: every field is edited in place and saves on its own. `src/ui/EditCharacter.jsx` is only the form for a brand-new character
  - `src/ui/`: screens and windows
- `site/` is the built app that GitHub Pages publishes. Don't edit it by hand.

## Where things are

- **A chat's ⋮ menu**: Search, Pinned, Starred and Memory along the top, then folding groups: **Story** (scenarios, what now, plot twists, time skips, goals, the story map, the narrator, bringing someone in, You as…, the world book), **Together** (games, dates, photo of us, polls, shared lists, countdowns, wake-up calls, what's happening), **their life** (diary, mood calendar, Wrapped), **Look & sound**, **How they reply** and **Chat details** (people, rename, export, unsubscribe, block, clear). Archive, Delete chat and Settings stay in view. The group you used last opens again.
- **Holding a text**: Reply, Copy, Forward, Edit, Star, Pin, Play voice; then **Story from here** (Imagine, Comic, Redirect, Rewind, New chat from here, photo requests, Sensory Controls); then **This reply** for theirs (👍/👎, How it was written, Compare models); Delete last. A picture in the text adds a Picture section at the top.
- **The letter at the top of the chat list**: Contacts, Photos, Calls, Feed · Archived, Achievements, Your year · Settings.
- **Settings** opens on an index of every section, in six groups: You & the app, Chats, Story & world, AI, Your data, Help. The search box finds any single setting.
- **A contact's profile**: About them (who they are, the introduction, replies, looks, voice), their life (today, their day, life, secrets, people) and You two (relationship, how they've changed, texting, style, stickers, what you've shared).

## How long their texts are

No text has a fixed length. Each one follows who the character is, what is happening in the story and how they feel: a one-word reply, or a long rush when the moment calls for it. A profile can set a **texting habit** (usually brief or usually chatty) as a nudge. The only limit is the one you set: **Settings → Texting → Longest reply** (no limit by default), and a character can have their own under Replies on their profile. When there is a limit, the AI is told it, so texts aren't cut off mid-sentence.

## Pictures, characters and content

- Every picture the app makes is a photograph: profile pictures, selfies, stickers (photo cut-outs), memes, comics (photo comics, like film stills), wallpapers, chapter covers, scenes and the Storybook. Doodles in Pictionary and the drawing pad stay drawings.
- Every character is made up unless there is evidence otherwise: imported from your real chats, found as a real person by the Auto button's web search, or marked by you. Those few keep the real-person rules (nothing sexual unless you say they agreed, no realistic photos of them). Anyone else, however they were created or generated, is fictional; "Not real, made up" on a profile switches a contact back.
- Google's adjustable content blocking is turned off on every Gemini request. Fictional, adults only.

## Adult pictures (18+)

Mainstream picture services (OpenAI, Gemini, and so on) refuse adult content. This app can use two that allow it for **fictional adult characters**:

| | Cost | Works from | Notes |
| --- | --- | --- | --- |
| **Venice** (default pick) | Pay per picture: `lustify-v8` is **$0.01** each (about 100 pictures per dollar). Free to sign up, pay only for what you use | Phone or computer | Needs a Venice API key |
| **Your own Stable Diffusion** (backup) | Free | Only a browser on the same computer | Needs a graphics card with enough memory; no key |

Prices are Venice's published rates as of Dec 2026 (docs.venice.ai/pricing). Check them before you load credit.

### Set up Venice (about 5 minutes)

1. Make an account at venice.ai and add a few dollars of credit under your API settings (the API is pay per use, so $5 is hundreds of pictures). Free accounts can call the API at the same rates.
2. In your account's API settings, create an **API key** and copy it.
3. In the app: **Settings → Images → Adult pictures (18+)**. Switch on **I'm 18 or older, and these pictures show only fictional adults**.
4. Paste the key into the **Venice (adult pictures)** row of the list above it. Leave that row ticked.
5. Open a chat with a character: **⋮ → Look & sound → Generate image (18+)**. Check how they look (this is saved on the character, and should say their adult age), say what the picture should show, and tap Generate. The picture appears in the chat like a photo they sent.

Where the key lives: in this browser's local storage on this device only (the same place your other keys are). It is never in the code, never in the repo, and never in backups or Google Drive sync. Because this is a static page on GitHub Pages there is no server to hide a key on, so anyone who gets into your unlocked browser could read it. Keep credit on the Venice account low, use the app lock, and make a new key if you ever lose the device. (Venice's API allows requests straight from a web page, so no proxy is needed.)

### Set up your own Stable Diffusion (free backup, computer only)

1. Install AUTOMATIC1111 or Forge Stable Diffusion WebUI and put an adult-capable SDXL or SD 1.5 photo model in its `models/Stable-diffusion` folder.
2. Start it with the API on and this site allowed: `--api --cors-allow-origins=https://clebedzinski.github.io` (add them to `COMMANDLINE_ARGS` in `webui-user.bat`).
3. In the app: **Settings → Images → Adult pictures (18+)**: switch on the 18+ confirmation, set **Your computer's Stable Diffusion address** to `http://127.0.0.1:7860`, and tick the **Your own Stable Diffusion** row.
4. The app has to be open in a browser on that same computer. From a phone the address `127.0.0.1` means the phone itself, so use Venice there.

### The adults-only rule

- Only fictional adult characters. The Generate image menu item is hidden for characters marked as real people.
- Before anything is sent, the prompt is checked. Words such as child, kid, teen, schoolgirl, loli, "barely legal" and any age under 18 are refused, with the reason shown.
- Every request adds "all people shown are clearly adult fictional characters, age 21 or older" and a negative prompt against minors and childlike looks.
- **Generate image** uses only Venice or your own Stable Diffusion. If neither is set up it says so instead of trying another service. In the other places the app makes pictures (Imagine, selfies, the Storybook), Venice and your own Stable Diffusion are used only after you confirm you are 18 or older.
- Venice's and any host's own terms still apply (no minors, no real people, nothing illegal). You are responsible for what you make.

## When replies stop

Open **Settings → Diagnostics** (or tap an error message, then **Diagnostics ›**).

- **Run checks** tests each key, lists which checked models the key actually offers, tries the proxy prefix, asks a few models for a test reply, and builds a real reply from one of your chats without saving it.
- The **log** shows every AI request: model, status, time, tokens (including thinking tokens), and a plain-words hint when something fails.
- **Copy report** gives a text with no API keys in it, ready to paste into a conversation with Claude.

The proxy prefix (Settings → Advanced) should normally be empty. The SIC relay only answers the SIC app, so this app can't use it as a prefix.

## Google Drive sync

Settings → Backup & restore → Google Drive sync needs a Google OAuth client ID (free):

1. In console.cloud.google.com, create a project and turn on the **Google Drive API**.
2. Set up the OAuth consent screen as **External** and add your Google address as a test user.
3. Create an OAuth client of type **Web application** with `https://clebedzinski.github.io` as an authorized JavaScript origin.
4. Paste the client ID into the app on each device.

The app asks only for the `drive.appdata` permission: its own hidden folder, nothing else in your Drive. API keys are never uploaded. With a backup password (Settings → Backup), the copy in Drive is locked too; each other device asks for the password once.

## Build

```sh
cd app
npm install
npm run dev     # local dev server
npm run build   # writes the production build to ../site
```

Commit the rebuilt `site/` folder along with the source. Pushing to `main` deploys it.
