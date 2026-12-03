// Milestones: what you have unlocked, and how close you are to the rest.
import { useMemo } from 'react'
import { useApp } from '../store.js'
import { IconBack } from '../main.js'
import { ACHIEVEMENTS, progressOf } from '../achievements.js'

export function AchievementsScreen() {
  const app = useApp()
  const unlocked = app.settings.achievements ?? {}
  const data = useMemo(
    () => ({ messages: app.messages, conversations: app.conversations, characters: app.characters, images: app.images, events: app.settings.achievementEvents ?? {} }),
    [app.messages, app.conversations, app.characters, app.images, app.settings.achievementEvents],
  )
  const list = ACHIEVEMENTS.map((a) => ({ ...a, p: progressOf(a, data), at: unlocked[a.id] })).sort((a, b) => Number(!!b.at) - Number(!!a.at))
  const count = list.filter((a) => a.at).length
  return (
    <div className="screen achievements-screen" data-testid="achievements">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">Achievements</h1>
      </header>
      <div className="ach-body">
        <div className="ach-summary">
          <b>
            {count} of {list.length}
          </b>
          <div className="ach-bar">
            <span style={{ width: `${(count / list.length) * 100}%` }} />
          </div>
        </div>
        <div className="ach-grid">
          {list.map((a) => (
            <div key={a.id} className={`ach ${a.at ? 'got' : ''}`} data-testid={a.at ? 'ach-unlocked' : 'ach-locked'}>
              <span className="ach-icon">{a.icon}</span>
              <b>{a.title}</b>
              <small>{a.how}</small>
              {a.at ? (
                <em>{a.at > 0 ? new Date(a.at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : 'Unlocked'}</em>
              ) : a.p.need > 1 ? (
                <span className="ach-progress">
                  <i style={{ width: `${(a.p.have / a.p.need) * 100}%` }} />
                  <small>
                    {a.p.have.toLocaleString()} / {a.p.need.toLocaleString()}
                  </small>
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
