// A phone-style heads-up notification that slides in at the top.
import { useEffect } from 'react'
import { useApp } from '../store.js'
import { Avatar } from '../main.js'

export function HeadsUp({ banner }) {
  const app = useApp()
  const c = app.characters.find((x) => x.id === banner.characterId)
  useEffect(() => {
    const t = window.setTimeout(app.dismissBanner, 7000)
    return () => window.clearTimeout(t)
  }, [banner])
  const open = () => {
    app.dismissBanner()
    app.go({ name: 'chat', id: banner.convId, tab: 'chat' })
  }
  if (banner.discreet) {
    return (
      <div className="heads-up" role="alert" data-testid="heads-up">
        <button type="button" className="hu-main" onClick={open}>
          <span className="hu-app">📝 Notes · now</span>
          <span className="hu-row">
            <span className="hu-copy">
              <b>New note</b>
              <span>Tap to open</span>
            </span>
          </span>
        </button>
      </div>
    )
  }
  if (!c) {
    return (
      <button className="banner" onClick={open}>
        {banner.text}
      </button>
    )
  }
  return (
    <div className="heads-up" role="alert" data-testid="heads-up">
      <button type="button" className="hu-main" onClick={open}>
        <span className="hu-app">💬 Messages · now</span>
        <span className="hu-row">
          <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={38} />
          <span className="hu-copy">
            <b>{c.name}</b>
            <span>{banner.text}</span>
          </span>
        </span>
      </button>
      <div className="hu-actions">
        <button type="button" onClick={open}>
          Reply
        </button>
        <button
          type="button"
          onClick={() => {
            app.markRead(banner.convId)
            app.dismissBanner()
          }}
        >
          Mark as read
        </button>
      </div>
    </div>
  )
}
