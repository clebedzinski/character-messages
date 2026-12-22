import './ui.css'
import { useEffect, useRef, useState } from 'react'
import { AppProvider, useApp } from '../store.js'
import { ImageViewerProvider, NewChat } from '../main.js'
import { ConversationList } from './ConversationList.jsx'
import { AchievementsScreen } from './Achievements.jsx'
import { SearchScreen } from './Search.jsx'
import { SettingsScreen } from './Settings.jsx'
import { EditCharacter } from './EditCharacter.jsx'
import { ContactsScreen } from './Contacts.jsx'
import { ImportContact } from './ImportContact.jsx'
import { ChatScreen } from './ChatScreen.jsx'
import { ContactCard } from './ContactCard.jsx'
import { FeedScreen } from './Social.jsx'
import { HeadsUp } from './HeadsUp.jsx'
import { DiagnosticsScreen } from './Diagnostics.jsx'
import { CallLayer } from './CallScreen.jsx'
import { GalleryScreen } from './Gallery.jsx'
import { CollectionScreen } from './Collection.jsx'
import { CallsScreen } from './Calls.jsx'
import { ImageInfoLayer } from './ImageInfo.jsx'
import { TextMenuLayer } from './TextMenu.jsx'
import { ReplyInfoLayer } from './ReplyInfo.jsx'
import { ScreenEffectLayer } from './Effects.jsx'
import { useShortcuts } from './Keys.jsx'
import { LockScreen } from './AppLock.jsx'

function Router() {
  const app = useApp()
  const { route, ready, banner, notice, toast } = app
  useEffect(() => {
    const unlock = () => app.unlockSpeech()
    window.addEventListener('pointerdown', unlock)
    return () => window.removeEventListener('pointerdown', unlock)
  }, [app.unlockSpeech])
  const keysHelp = useShortcuts()
  // On a tablet or computer: the chat list on the left, the chat on the right.
  const wide = useWide() && app.settings.twoPane !== false
  if (!ready) return <Splash />
  const twoPane = wide && (route.name === 'list' || route.name === 'chat')
  const lock = app.appLock
  return (
    <>
      {lock?.locked && <LockScreen lock={lock.lock} onUnlock={lock.unlock} discreet={!!app.settings.discreet} />}
      {banner && <HeadsUp banner={banner} />}
      <CallLayer />
      {notice && <FloatingNotice key={notice} text={notice} onDone={app.dismissNotice} onDiagnostics={() => app.go({ name: 'diagnostics' })} />}
      {twoPane ? (
        <div className="two-pane" data-testid="two-pane">
          <div className="pane-list">
            <ConversationList />
          </div>
          <div className="pane-main">
            {route.name === 'chat' ? (
              <ChatScreen key={route.id} id={route.id} tab={route.tab} />
            ) : (
              <div className="pane-empty" data-testid="pane-empty">
                <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="72" height="72" />
                <p>Pick a chat on the left</p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className={wide ? 'pane-single' : 'pane-phone'}>
          {route.name === 'list' && <ConversationList />}
          {route.name === 'chat' && <ChatScreen key={route.id} id={route.id} tab={route.tab} />}
          {route.name === 'new' && <NewChat />}
          {route.name === 'search' && <SearchScreen />}
          {route.name === 'achievements' && <AchievementsScreen />}
          {route.name === 'contacts' && <ContactsScreen />}
          {route.name === 'import' && <ImportContact />}
          {route.name === 'settings' && <SettingsScreen />}
          {route.name === 'feed' && <FeedScreen />}
          {route.name === 'diagnostics' && <DiagnosticsScreen />}
          {route.name === 'contact' && <ContactCard key={route.id} id={route.id} />}
          {route.name === 'calls' && <CallsScreen />}
          {route.name === 'gallery' && <GalleryScreen key={route.id ?? 'all'} personId={route.id} />}
          {route.name === 'collection' && <CollectionScreen />}
          {route.name === 'edit' && <EditCharacter key={route.id ?? 'new'} id={route.id} />}
        </div>
      )}
      <ImageInfoLayer />
      <TextMenuLayer />
      <ReplyInfoLayer />
      <ScreenEffectLayer />
      {keysHelp}
      {toast && (
        <div className="toast" role="status" data-testid="toast" onClick={app.dismissToast}>
          {typeof toast === 'string' ? (
            toast
          ) : (
            <>
              <span>{toast.text}</span>
              <button
                type="button"
                className="toast-action"
                data-testid="toast-action"
                onClick={(e) => {
                  e.stopPropagation()
                  app.dismissToast()
                  toast.action.run()
                }}
              >
                {toast.action.label}
              </button>
            </>
          )}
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
function FloatingNotice({ text, onDone, onDiagnostics }) {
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
      {!open && <span className="nf-more"> · {short !== text ? 'more' : 'details'}</span>}
      {open && (
        <button
          type="button"
          className="nf-diag"
          onClick={(e) => {
            e.stopPropagation()
            onDone()
            onDiagnostics()
          }}
          data-testid="notice-diagnostics"
        >
          Diagnostics ›
        </button>
      )}
    </div>
  )
}

const WIDE = '(min-width: 900px)'
function useWide() {
  const [wide, setWide] = useState(() => typeof matchMedia === 'function' && matchMedia(WIDE).matches)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const mq = matchMedia(WIDE)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

// Same look as the splash baked into index.html, so start-up is one smooth screen.
function Splash() {
  return (
    <div className="splash still" data-testid="splash">
      <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="96" height="96" />
      <b>Messages</b>
    </div>
  )
}
