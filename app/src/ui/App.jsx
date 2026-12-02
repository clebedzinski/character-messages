import './ui.css'
import { useEffect, useRef, useState } from 'react'
import { AppProvider, useApp } from '../store.js'
import { ImageViewerProvider, ConversationList, NewChat } from '../main.js'
import { SettingsScreen } from './Settings.jsx'
import { EditCharacter } from './EditCharacter.jsx'
import { ContactsScreen } from './Contacts.jsx'
import { ImportContact } from './ImportContact.jsx'
import { ChatScreen } from './ChatScreen.jsx'
import { HeadsUp } from './HeadsUp.jsx'

function Router() {
  const app = useApp()
  const { route, ready, banner, notice, toast } = app
  useEffect(() => {
    const unlock = () => app.unlockSpeech()
    window.addEventListener('pointerdown', unlock)
    return () => window.removeEventListener('pointerdown', unlock)
  }, [app.unlockSpeech])
  if (!ready) return <div className="loading">Opening messages…</div>
  return (
    <>
      {banner && <HeadsUp banner={banner} />}
      {notice && <FloatingNotice key={notice} text={notice} onDone={app.dismissNotice} />}
      {route.name === 'list' && <ConversationList />}
      {route.name === 'chat' && <ChatScreen key={route.id} id={route.id} tab={route.tab} />}
      {route.name === 'new' && <NewChat />}
      {route.name === 'contacts' && <ContactsScreen />}
      {route.name === 'import' && <ImportContact />}
      {route.name === 'settings' && <SettingsScreen />}
      {route.name === 'edit' && <EditCharacter key={route.id ?? 'new'} id={route.id} />}
      {toast && (
        <div className="toast" role="status" data-testid="toast" onClick={app.dismissToast}>
          {toast}
        </div>
      )}
    </>
  )
}

export function App() {
  return (
    <ImageViewerProvider>
      <div className="app-frame">
        <AppProvider>
          <Router />
        </AppProvider>
      </div>
    </ImageViewerProvider>
  )
}

// Errors float briefly over the screen in small text, then fade away. Tap to
// dismiss early, or tap "more" to read the full message.
function FloatingNotice({ text, onDone }) {
  const [open, setOpen] = useState(false)
  const done = useRef(onDone)
  done.current = onDone
  const short = text.split(/(?<=[.!?])\s|\s\(/)[0]
  useEffect(() => {
    if (open) return
    const t = window.setTimeout(() => done.current(), Math.min(7000, 3500 + short.length * 25))
    return () => window.clearTimeout(t)
  }, [open, short])
  return (
    <div className="notice-float" role="status" data-testid="notice" onClick={() => (open ? onDone() : setOpen(true))}>
      {open ? text : short}
      {!open && short !== text && <span className="nf-more"> · more</span>}
    </div>
  )
}
