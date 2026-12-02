import './ui.css'
import { useEffect } from 'react'
import { AppProvider, useApp } from '../store.js'
import { ImageViewerProvider, ConversationList, NewChat } from '../main.js'
import { SettingsScreen } from './Settings.jsx'
import { EditCharacter } from './EditCharacter.jsx'
import { ContactsScreen } from './Contacts.jsx'
import { ImportContact } from './ImportContact.jsx'
import { ChatScreen } from './ChatScreen.jsx'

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
      {banner && (
        <button
          className="banner"
          onClick={() => {
            app.dismissBanner()
            app.go({ name: 'chat', id: banner.convId, tab: 'chat' })
          }}
        >
          {banner.text}
        </button>
      )}
      {notice && (
        <button className="notice" data-testid="notice" onClick={app.dismissNotice}>
          {notice}
        </button>
      )}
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
