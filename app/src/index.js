import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { jsx } from 'react/jsx-runtime'
import { App } from './ui/App.jsx'
import { applySavedAppearance } from './appearance.js'
import { buzz } from './haptics.js'
import { installDiagnostics } from './diagnostics.js'

installDiagnostics()

applySavedAppearance()

// Every on/off switch in the app gives a tiny tick.
document.addEventListener('change', (e) => {
  if (e.target?.matches?.('input.switch')) buzz('toggle')
})

createRoot(document.getElementById('root')).render(jsx(StrictMode, { children: jsx(App, {}) }))

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const base = '/character-messages/'
    navigator.serviceWorker.register(`${base}sw.js?v=12`, { scope: base }).catch(() => {})
  })
}

// Ask the browser not to evict saved chats, photos and voices when space runs low.
navigator.storage?.persist?.().catch(() => {})
