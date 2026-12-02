# character-messages

Character roleplay chats with a Google Messages look.

Live app: https://clebedzinski.github.io/character-messages/

## Layout

- `app/` is the source (React + Vite). Start in `app/src/ui/App.jsx`.
  - `src/store.js`: app state and every action (send, swipe, pin, histories, …)
  - `src/main.js`: AI providers, prompts, the retry loop, data and older screens
  - `src/voice.js`: AI voices (ElevenLabs, OpenAI, Gemini, Pollinations, device)
  - `src/images.js`: Storybook / Imagine image generation, saved on the device
  - `src/importers.js`: file parsers for Import contact
  - `src/exporters.js`: chat export to TXT, XML, HTML and PDF
  - `src/ui/`: screens and windows
- `site/` is the built app that GitHub Pages publishes. Don't edit it by hand.

## Build

```sh
cd app
npm install
npm run dev     # local dev server
npm run build   # writes the production build to ../site
```

Commit the rebuilt `site/` folder along with the source. Pushing to `main` deploys it.
