// A character's profile: who they are and everything about them, editable in
// place. Cover, photo with the relationship ring, phone number, birthday,
// where they live, their persona and voice, routine, the relationship meter
// and label, how they have changed (with roll back), and everything they've
// shared with you. There is no separate edit page: changes save on their own.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { Avatar, IconBack, ViewableImage, isRealPerson } from '../main.js'
import { LABELS, bondLevel, bondUnlocks, DEFAULT_BOND } from '../life.js'
import { Confirm } from './Floating.jsx'
import { LookSection } from './MediaWindows.jsx'
import { timeIn, zoneOf } from '../schedule.js'
import { cachedWeather, usesFahrenheit, weatherAt } from '../weather.js'
import { WrappedWindow } from './Wrapped.jsx'
import { DiaryWindow, MoodWindow, NotesWindow, LivesButtons, TodaySection, SecretsSection, LifeSection } from './Lives.jsx'
import { CastSection, LinksSection } from './Cast.jsx'
import { StickerSection } from './Studio.jsx'
import { PhotoPicker } from './PhotoPicker.jsx'
import { ProfileGallery } from './ProfileGallery.jsx'
import { PlacePicker } from './WorldWindows.jsx'
import { ConsentChoice } from './ConsentChoice.jsx'
import { ShareCardWindow } from './ShareCard.jsx'
import { useLiveDraft, PersonaFields, RepliesFields, VoiceFields, ScheduleEditor, TextingFields, ZoneField, ImportedFrom } from './ProfileFields.jsx'
import { CharacterStudio } from './CharacterStudio.jsx'

// Three thin arcs around a photo: closeness, trust and tension.
export function BondRing({ bond, size = 48, children, onClick, testId, hidden }) {
  if (hidden) return children
  const b = { ...DEFAULT_BOND, ...(bond ?? {}) }
  const r = size / 2 - 2
  const c = 2 * Math.PI * r
  const seg = c / 3
  const gap = 6
  const arcs = [
    ['closeness', 'var(--bond-close, #e8457f)', b.closeness],
    ['trust', 'var(--bond-trust, #1a73e8)', b.trust],
    ['tension', 'var(--bond-tension, #f29900)', b.tension],
  ]
  return (
    <span className={`bond-ring ${onClick ? 'tappable' : ''}`} style={{ width: size, height: size }} onClick={onClick} data-testid={testId} title={`${bondLevel(b)} · closeness ${Math.round(b.closeness)}, trust ${Math.round(b.trust)}, tension ${Math.round(b.tension)}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {arcs.map(([k, color, v], i) => (
          <g key={k} transform={`rotate(${-90 + i * 120} ${size / 2} ${size / 2})`}>
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="2.5" strokeDasharray={`${seg - gap} ${c}`} strokeLinecap="round" />
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="2.5" strokeDasharray={`${Math.max(0.01, ((seg - gap) * v) / 100)} ${c}`} strokeLinecap="round" />
          </g>
        ))}
      </svg>
      <span className="bond-photo">{children}</span>
    </span>
  )
}

function hash(s) {
  return [...String(s)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)
}
// A made-up number in the 555-01xx range, which is reserved for fiction.
function fakeNumber(id) {
  const h = hash(id)
  const areas = [212, 310, 312, 415, 512, 617, 702, 818, 917, 206]
  return `(${areas[h % areas.length]}) 555-01${String(h % 100).padStart(2, '0')}`
}
function handle(name) {
  return `@${name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '')}`
}
function birthdayLine(iso) {
  if (!iso) return null
  const [, m, d] = iso.split('-').map(Number)
  const now = new Date()
  let next = new Date(now.getFullYear(), m - 1, d)
  if (next < new Date(now.toDateString())) next = new Date(now.getFullYear() + 1, m - 1, d)
  const days = Math.round((next - new Date(now.toDateString())) / 86_400_000)
  const label = next.toLocaleDateString([], { month: 'long', day: 'numeric' })
  return `${label} · ${days === 0 ? 'today 🎂' : days === 1 ? 'tomorrow' : `in ${days} days`}`
}

export function ContactCard({ id, editing = false }) {
  const app = useApp()
  const stored = app.characters.find((x) => x.id === id)
  // One page for seeing and changing someone: every field is live and saves itself.
  const [c, patch, savedAt] = useLiveDraft(stored ?? null, (p) => app.patchCharacter(id, p))
  const conv = stored ? app.mainConvOf(stored.id) : null
  const bond = conv ? app.bondOf(conv.id, stored.id) : DEFAULT_BOND
  const [confirm, setConfirm] = useState(null)
  const [growing, setGrowing] = useState(false)
  const [wrapped, setWrapped] = useState(false)
  const [lifeWin, setLifeWin] = useState(null)
  const [picker, setPicker] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [, setWeatherIn] = useState(0)
  const [showSaved, setShowSaved] = useState(false)
  const whoRef = useRef(null)
  useEffect(() => {
    if (!app.settings.weather || c?.place?.lat == null) return
    let alive = true
    weatherAt(c.place, usesFahrenheit(app.settings))
      .then(() => alive && setWeatherIn((n) => n + 1))
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [c?.place?.lat, c?.place?.lon, app.settings.weather, app.settings.tempUnit])
  useEffect(() => {
    if (!savedAt) return
    setShowSaved(true)
    const t = window.setTimeout(() => setShowSaved(false), 1600)
    return () => window.clearTimeout(t)
  }, [savedAt])
  // Coming from an "Edit" button: start at the part you change.
  useEffect(() => {
    if (editing) window.setTimeout(() => whoRef.current?.scrollIntoView({ block: 'start' }), 60)
  }, [])
  const shared = useMemo(() => {
    if (!stored) return { photos: [], songs: [], places: [] }
    const mine = app.messages.filter((m) => m.characterId === stored.id)
    const v = (m) => m.versions?.[m.versionIndex ?? 0] ?? {}
    return {
      photos: app.images.filter((i) => i.from === stored.id && i.src).sort((a, b) => b.createdAt - a.createdAt),
      songs: [...new Map(mine.filter((m) => v(m).song).map((m) => [`${v(m).song.artist}|${v(m).song.title}`, v(m).song])).values()].reverse(),
      places: [...new Map(mine.filter((m) => v(m).location).map((m) => [v(m).location.name, v(m).location])).values()].reverse(),
    }
  }, [stored, app.messages, app.images])
  if (!stored || !c)
    return (
      <div className="screen">
        <header className="topbar">
          <button className="icon-btn" aria-label="Back" onClick={app.back}>
            <IconBack />
          </button>
        </header>
        <p className="hint">This contact no longer exists.</p>
      </div>
    )
  const real = isRealPerson(c)
  const first = (c.name.trim() || stored.name).split(' ')[0]
  const unlocks = bondUnlocks(bond)
  const log = [...(bond.log ?? [])].reverse().slice(0, 6)
  const history = [...(c.growthHistory ?? [])].reverse()
  const grow = (e) => {
    e.target.style.height = 'auto'
    e.target.style.height = `${e.target.scrollHeight}px`
  }
  return (
    <div className="screen contact-screen" data-testid="contact-card">
      <div className="cc-cover" style={{ '--cc-h': hash(stored.name) % 360 }}>
        <button className="icon-btn cc-back" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <span className={`cc-saved ${showSaved ? 'on' : ''}`} data-testid="cc-saved" aria-live="polite">
          ✓ Saved
        </span>
        <button type="button" className={`cc-fav ${c.favorite ? 'on' : ''}`} aria-label={c.favorite ? 'Remove from favorites' : 'Add to favorites'} onClick={() => patch({ favorite: !c.favorite })} data-testid="cc-fav">
          {c.favorite ? '★' : '☆'}
        </button>
      </div>
      <div className="cc-body">
        <div className="cc-head">
          <span className="cc-photo-wrap">
            <BondRing bond={bond} size={112} testId="cc-ring">
              <Avatar id={c.id} name={c.name || stored.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={96} press="view" testId="profile-photo" />
            </BondRing>
            <button type="button" className="cc-photo-btn" aria-label="Change photo" onClick={() => setPicker(true)} data-testid="change-photo">
              📷
            </button>
          </span>
          <input className="cc-name" value={c.name} onChange={(e) => patch({ name: e.target.value })} aria-label="Name" spellCheck={false} data-testid="cc-name" />
          <p className="cc-sub">
            {c.label && <span className="cc-label">{LABELS.find(([k]) => k === c.label)?.[1]}</span>}
            <span>{bondLevel(bond)}</span>
          </p>
          {c.status?.text && Date.now() - (c.status.at ?? 0) < 8 * 3600_000 && (
            <p className="cc-status" data-testid="cc-status">
              💭 {c.status.text}
            </p>
          )}
          <textarea
            className="cc-desc"
            rows={2}
            value={c.description ?? ''}
            placeholder={`Who ${first} is, in a line`}
            onChange={(e) => (patch({ description: e.target.value }), grow(e))}
            onFocus={grow}
            aria-label="Description"
            data-testid="cc-desc"
          />
          <small className="cc-tip">Tap anything to change it. It saves on its own.</small>
        </div>
        <ProfileGallery characterId={c.id} />
        <div className="cc-actions">
          <button type="button" onClick={() => app.startChat([c.id])} data-testid="cc-message">
            <span>💬</span>Message
          </button>
          {conv && (
            <button type="button" onClick={() => app.openChatWindow(conv.id, 'date')} data-testid="cc-date">
              <span>💘</span>Date
            </button>
          )}
          {conv && (
            <button type="button" onClick={() => app.openChatWindow(conv.id, 'games')}>
              <span>🎲</span>Play
            </button>
          )}
          {conv && (
            <button type="button" onClick={() => app.openChatWindow(conv.id, 'scenario')}>
              <span>🎬</span>Scenario
            </button>
          )}
          <button type="button" onClick={() => setWrapped(true)} data-testid="cc-wrapped">
            <span>🎁</span>Wrapped
          </button>
          <button type="button" onClick={() => app.duplicateCharacter(c.id)} data-testid="cc-copy">
            <span>📄</span>Copy
          </button>
        </div>
        {wrapped && <WrappedWindow characterId={c.id} onClose={() => setWrapped(false)} />}
        <LivesButtons c={c} onOpen={setLifeWin} />
        {lifeWin === 'diary' && <DiaryWindow character={c} onClose={() => setLifeWin(null)} />}
        {lifeWin === 'moods' && <MoodWindow character={c} onClose={() => setLifeWin(null)} />}
        {lifeWin === 'notes' && <NotesWindow character={c} onClose={() => setLifeWin(null)} />}
        <nav className="cc-jump" data-testid="cc-jump">
          {[
            ['cc-about', `About ${first}`],
            ['cc-life', 'Their life'],
            ['cc-you-two', 'You two'],
          ].map(([id, label]) => (
            <button key={id} type="button" className="chip" onClick={() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
              {label}
            </button>
          ))}
        </nav>

        <section className="cc-section cc-info">
          <div>
            <small>Mobile</small>
            <b>{c.phone || fakeNumber(c.id)}</b>
          </div>
          {(c.place?.label || zoneOf(c)) && (
            <div data-testid="cc-local">
              <small>{c.place?.label ? 'Lives in' : 'Local time'}</small>
              <b>
                {c.place?.label ? `${c.place.label} · ` : ''}
                {zoneOf(c) ? timeIn(zoneOf(c)) : ''}
                {(() => {
                  const w = app.settings.weather && c.place ? cachedWeather(c.place, usesFahrenheit(app.settings)) : null
                  return w ? ` · ${w.emoji} ${w.temp}${w.unit}` : ''
                })()}
              </b>
            </div>
          )}
          <label className="cc-inline">
            <small>Birthday</small>
            <input type="date" value={c.birthday ?? ''} onChange={(e) => patch({ birthday: e.target.value })} data-testid="char-birthday" />
            {c.birthday && <span className="cc-inline-note">{birthdayLine(c.birthday)}</span>}
          </label>
          {!real && (
            <div>
              <small>Socials</small>
              <b className="cc-handles">
                <span>📸 {handle(c.name || stored.name)}</span>
                <span>𝕏 {handle(first)}</span>
              </b>
            </div>
          )}
          <details className="fold cc-where">
            <summary>{c.place?.label ? 'Change where they live' : 'Where they live and their time zone'}</summary>
            <PlacePicker label="Where they live" value={c.place} onChange={(pl) => patch({ place: pl ?? undefined })} testId="char-place" placeholder="A city, for their weather and time zone" />
            <ZoneField c={c} patch={patch} />
          </details>
        </section>

        <h2 className="cc-group" id="cc-about">
          About {first}
        </h2>

        <section className="cc-section cc-who" ref={whoRef} data-testid="cc-who">
          <h2>Who {first} is</h2>
          <PersonaFields c={c} patch={patch} />
          <h3>Replies</h3>
          <RepliesFields c={c} patch={patch} />
        </section>

        <CharacterStudio character={c} />
        <LookSection c={c} first={first} sharedPhotos={shared.photos} />

        <section className="cc-section" data-testid="cc-voice">
          <h2>{first}&apos;s voice</h2>
          <VoiceFields c={c} patch={patch} />
        </section>

        <h2 className="cc-group" id="cc-life">
          {first}&apos;s life
        </h2>

        <TodaySection c={c} first={first} />

        <section className="cc-section" data-testid="cc-routine">
          <h2>{first}&apos;s day</h2>
          <ScheduleEditor c={c} patch={patch} heading={false} />
        </section>

        <LifeSection c={c} first={first} />

        <SecretsSection c={c} first={first} />

        <CastSection c={c} first={first} />

        <LinksSection c={c} first={first} />

        <h2 className="cc-group" id="cc-you-two">
          You two
        </h2>

        <section className="cc-section" data-testid="cc-relationship">
          <h2>Relationship</h2>
          {[
            ['Closeness', 'close', bond.closeness],
            ['Trust', 'trust', bond.trust],
            ['Tension', 'tension', bond.tension],
          ].map(([label, k, v]) => (
            <div key={k} className={`cc-meter ${k}`}>
              <span>{label}</span>
              <i>
                <b style={{ width: `${v}%` }} />
              </i>
              <small>{Math.round(v)}</small>
            </div>
          ))}
          <label className="field cc-label-pick">
            Label
            <select value={c.label ?? ''} onChange={(e) => app.setLabel(c.id, e.target.value)} data-testid="cc-label">
              {LABELS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <ul className="cc-unlocks">
            {unlocks.map((u) => (
              <li key={u.label} className={u.on ? 'on' : ''}>
                <span>{u.on ? u.icon : '🔒'}</span> {u.label}
              </li>
            ))}
          </ul>
          {log.length > 0 && (
            <ul className="cc-log">
              {log.map((l, i) => (
                <li key={i}>
                  <span>
                    {['closeness', 'trust', 'tension']
                      .filter((k) => l.d?.[k])
                      .map((k) => `${k === 'closeness' ? '💗' : k === 'trust' ? '🤝' : '⚡'}${l.d[k] > 0 ? '+' : ''}${l.d[k]}`)
                      .join(' ')}
                  </span>
                  {l.why}
                </li>
              ))}
            </ul>
          )}
          {!conv && <p className="hint">Start a chat with {first} to grow your relationship.</p>}
        </section>

        <section className="cc-section" data-testid="cc-growth">
          <h2>How {first} has changed</h2>
          {c.growth ? <p className="cc-growth">{c.growth}</p> : <p className="hint">Nothing yet. As your story goes on, {first} changes with it.</p>}
          <label className="toggle-row">
            <span className="toggle-copy">
              <span>Grows over time</span>
              <small>Every 50 or so messages, {first}&apos;s notes update from what happened between you.</small>
            </span>
            <input type="checkbox" className="switch" checked={c.grows !== false} onChange={(e) => app.patchCharacter(c.id, { grows: e.target.checked })} />
          </label>
          {conv && c.grows !== false && (
            <button
              type="button"
              className="text-action"
              disabled={growing}
              data-testid="cc-grow-now"
              onClick={() => {
                setGrowing(true)
                app.maybeGrow(conv.id, c.id, { force: true }).finally(() => setGrowing(false))
              }}
            >
              {growing ? 'Thinking…' : 'Update now'}
            </button>
          )}
          {history.length > 0 && (
            <details className="fold">
              <summary>History ({history.length})</summary>
              <ul className="cc-history">
                {history.map((h) => (
                  <li key={h.id}>
                    <small>
                      {new Date(h.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                      {h.rollback ? ' · rolled back' : ''}
                    </small>
                    <p>{h.text || <em>Original persona</em>}</p>
                    {h.text !== c.growth && (
                      <button type="button" className="link" onClick={() => setConfirm(h)}>
                        Roll back to this
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {c.growth && (
                <button type="button" className="link danger-text" onClick={() => setConfirm({ id: null })}>
                  Reset to original
                </button>
              )}
            </details>
          )}
        </section>

        <section className="cc-section" data-testid="cc-texting">
          <h2>Texting you</h2>
          <TextingFields c={c} patch={patch} />
        </section>

        <StyleSection c={c} first={first} />

        <StickerSection c={c} first={first} />

        {(shared.photos.length > 0 || shared.songs.length > 0 || shared.places.length > 0) && (
          <section className="cc-section" data-testid="cc-shared">
            <h2>Shared with you</h2>
            {shared.photos.length > 0 && (
              <button type="button" className="text-action cc-all-photos" onClick={() => app.go({ name: 'gallery', id: c.id })} data-testid="cc-all-photos">
                All photos of {first} ›
              </button>
            )}
            {shared.photos.length > 0 && (
              <div className="cc-photos">
                {shared.photos.slice(0, 9).map((ph) => (
                  <ViewableImage key={ph.id} src={ph.src} name={`${first}-photo`} alt={ph.prompt ?? ''} className="cc-photo" />
                ))}
              </div>
            )}
            {shared.songs.slice(0, 5).map((s) => (
              <a key={`${s.artist}${s.title}`} className="cc-link" href={`https://music.youtube.com/search?q=${encodeURIComponent(`${s.artist} ${s.title}`)}`} target="_blank" rel="noreferrer">
                🎵 {s.title}
                {s.artist ? ` · ${s.artist}` : ''}
              </a>
            ))}
            {shared.places.slice(0, 5).map((pl) => (
              <a key={pl.name} className="cc-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pl.name)}`} target="_blank" rel="noreferrer">
                📍 {pl.name}
              </a>
            ))}
          </section>
        )}

        {(real || c.realPerson === false || c.imported) && (
          <section className="cc-section">
            {(real || c.realPerson === false) && <ConsentChoice character={c} onChange={patch} />}
            <ImportedFrom c={c} />
          </section>
        )}

        <button type="button" className="cc-share-card" onClick={() => setSharing(true)} data-testid="cc-share-card">
          <span aria-hidden="true">🎴</span>
          <span>
            <b>Share {first} as a card</b>
            <small>A picture with them inside, for another phone or a roleplay app</small>
          </span>
        </button>

        <div className="cc-danger">
          {stored.premade ? (
            <button type="button" className="text-action" onClick={() => app.resetCharacter(stored.id)} data-testid="cc-reset">
              ↺ Reset {first} to how they started
            </button>
          ) : (
            <button type="button" className="text-action danger-text" onClick={() => setConfirmDelete(true)} data-testid="cc-delete">
              Delete contact
            </button>
          )}
        </div>
      </div>
      {picker && <PhotoPicker character={c} onPick={patch} onClose={() => setPicker(false)} />}
      {sharing && <ShareCardWindow c={stored} onClose={() => setSharing(false)} />}
      {confirmDelete && (
        <Confirm
          title={`Delete ${stored.name}?`}
          text="Their chats stay, but the contact is gone."
          confirmLabel="Delete"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            app.deleteCharacter(stored.id)
            app.back()
          }}
        />
      )}
      {confirm && (
        <Confirm
          title={confirm.id ? 'Roll back?' : 'Reset to original?'}
          text={confirm.id ? `${first} goes back to how they were then. Nothing is deleted; you can roll forward again from the history.` : `${first} forgets how they've changed and is their original self again.`}
          confirmLabel={confirm.id ? 'Roll back' : 'Reset'}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            app.rollbackGrowth(c.id, confirm.id)
            setConfirm(null)
          }}
        />
      )}
    </div>
  )
}

// What they learned from your 👍 and 👎: short style notes you can edit.
function StyleSection({ c, first }) {
  const app = useApp()
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)
  const rated = app.messages.filter((m) => m.characterId === c.id && m.rating?.value)
  const ups = rated.filter((m) => m.rating.value === 'up').length
  const downs = rated.length - ups
  const fresh = rated.filter((m) => m.rating.at > (c.styleLearnedAt ?? 0)).length
  if (app.settings.learnStyle === false && !c.styleNotes?.length) return null
  return (
    <section className="cc-section" data-testid="cc-style">
      <h2>How {first} texts you</h2>
      {editing != null ? (
        <>
          <label className="field">
            One note per line
            <textarea rows={5} value={editing} onChange={(e) => setEditing(e.target.value)} data-testid="cc-style-edit" />
          </label>
          <div className="row-actions">
            <button type="button" className="text-action" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="text-action"
              data-testid="cc-style-save"
              onClick={() => {
                app.setStyleNotes(c.id, editing.split('\n'))
                setEditing(null)
              }}
            >
              Save
            </button>
          </div>
        </>
      ) : c.styleNotes?.length ? (
        <ul className="cc-style" data-testid="cc-style-notes">
          {c.styleNotes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : (
        <p className="hint">Rate {first}&apos;s texts with 👍 or 👎 (hold one, or use the message menu). After a few, {first} learns how you like to be texted.</p>
      )}
      <p className="hint" data-testid="cc-style-count">
        {rated.length ? `${ups} 👍 · ${downs} 👎${c.styleLearnedAt ? ` · last learned ${new Date(c.styleLearnedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''}` : 'No ratings yet.'}
      </p>
      {editing == null && (
        <div className="row-actions">
          {rated.length > 0 && (
            <button
              type="button"
              className="text-action"
              disabled={busy}
              data-testid="cc-style-learn"
              onClick={() => {
                setBusy(true)
                app.maybeLearnStyle(c.id, { force: true }).finally(() => setBusy(false))
              }}
            >
              {busy ? 'Learning…' : fresh ? `Learn from ${fresh} new` : 'Learn again'}
            </button>
          )}
          <button type="button" className="text-action" onClick={() => setEditing((c.styleNotes ?? []).join('\n'))} data-testid="cc-style-edit-open">
            {c.styleNotes?.length ? 'Edit' : 'Write notes'}
          </button>
          {c.styleNotes?.length > 0 && (
            <button type="button" className="text-action danger-text" onClick={() => app.setStyleNotes(c.id, [])}>
              Forget
            </button>
          )}
        </div>
      )}
    </section>
  )
}
