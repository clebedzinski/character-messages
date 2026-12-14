// Unlimited profile pictures for one character, kept as files in IndexedDB.
// Any one can be the avatar. Any of them can be forced into future pictures.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { PhotoPicker } from './PhotoPicker.jsx'
import { ViewableImage } from '../main.js'
import { LIKENESS, SCENE } from '../looktrain.js'

export function ProfileGallery({ characterId }) {
  const app = useApp()
  const c = app.characters.find((x) => x.id === characterId)
  const [photos, setPhotos] = useState([])
  const [picker, setPicker] = useState(false)
  const [texts, setTexts] = useState(c?.forcedTexts ?? [])
  const [draft, setDraft] = useState('')
  useEffect(() => {
    let live = true
    app.loadProfilePhotos?.(characterId).then((list) => live && setPhotos(list ?? []))
    return () => {
      live = false
    }
  }, [characterId, c?.photoIds, c?.primaryPhotoId, c?.forcedPhotoIds, c?.avatarOverride])
  useEffect(() => setTexts(c?.forcedTexts ?? []), [c?.forcedTexts])
  if (!c) return null
  const reload = async () => setPhotos((await app.loadProfilePhotos(characterId)) ?? [])
  return (
    <section className="profile-gallery" data-testid="profile-gallery">
      <h3>Profile pictures</h3>
      <p className="hint">As many as you want. Tap one to see it large. Hold it for where it came from, a download, or a remake. The star is the avatar everyone sees.</p>
      <div className="pg-grid">
        {photos.map((p, i) => (
          <figure key={p.id} className={p.primary ? 'primary' : ''}>
            <ViewableImage src={p.src} name={c.name} alt="" />
            <figcaption>
              <button type="button" className={p.primary ? 'on' : ''} onClick={() => app.setPrimaryPhoto(characterId, p.id).then(reload)} data-testid="pg-primary">
                {p.primary ? '★ Avatar' : 'Set avatar'}
              </button>
              <button type="button" className={p.forced ? 'on' : ''} onClick={() => app.toggleForcedPhoto(characterId, p.id, !p.forced).then(reload)} data-testid="pg-force">
                {p.forced ? '✓ Always send' : 'Always send'}
              </button>
              <span className="pg-order">
                <button type="button" disabled={i === 0} aria-label="Move earlier" onClick={() => app.reorderProfilePhotos(characterId, move(photos, i, -1)).then(reload)}>
                  ↑
                </button>
                <button type="button" disabled={i === photos.length - 1} aria-label="Move later" onClick={() => app.reorderProfilePhotos(characterId, move(photos, i, 1)).then(reload)}>
                  ↓
                </button>
                <button type="button" className="danger-text" onClick={() => app.deleteProfilePhoto(characterId, p.id).then(reload)} data-testid="pg-delete">
                  Delete
                </button>
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
      <button type="button" className="btn" onClick={() => setPicker(true)} data-testid="pg-add">
        Add a picture
      </button>
      <label className="field">
        Image style
        <input
          value={c.imageStyle ?? ''}
          maxLength={100}
          placeholder="90s anime screencap"
          onChange={(e) => app.setImageStyle(characterId, e.target.value)}
          data-testid="image-style"
        />
        <small className="hint">About 100 characters. Appended to every picture of {c.name.split(' ')[0]}.</small>
      </label>
      <TrainedLook character={c} scene={app.sceneTrain} />
      <h3>Always include in their pictures</h3>
      <p className="hint">These lines are added to every picture prompt for {c.name.split(' ')[0]}, and the pictures marked “Always send” go along as references. They show up in Where’d this come from.</p>
      <ul className="forced-list" data-testid="forced-texts">
        {texts.map((t, i) => (
          <li key={i}>
            <span>{t}</span>
            <button
              type="button"
              onClick={() => {
                const next = texts.filter((_, k) => k !== i)
                setTexts(next)
                app.setForcedTexts(characterId, next)
              }}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form
        className="pp-search"
        onSubmit={(e) => {
          e.preventDefault()
          const t = draft.trim()
          if (!t) return
          const next = [...texts, t].slice(0, 12)
          setTexts(next)
          setDraft('')
          app.setForcedTexts(characterId, next)
        }}
      >
        <input value={draft} placeholder="A line that must be in the prompt" onChange={(e) => setDraft(e.target.value)} data-testid="forced-input" />
        <button type="submit">Add</button>
      </form>
      {picker && (
        <PhotoPicker
          character={c}
          onClose={() => setPicker(false)}
          onPick={async (patch) => {
            await app.addProfilePhoto(characterId, {
              dataUrl: patch.avatarOverride,
              source: patch.avatarSource,
              gen: patch.avatarGen,
              primary: photos.length === 0,
            })
            await reload()
          }}
        />
      )}
    </section>
  )
}

function TrainedLook({ character, scene }) {
  const app = useApp()
  const like = character.trainedLook?.likeness ?? {}
  const rows = (table, fields) =>
    fields
      .map(([key, label]) => {
        const row = table?.[key]
        if (!row || (!row.correction && !row.up?.length && !row.down?.length)) return null
        return (
          <li key={key}>
            <b>{label}.</b> {row.correction ? `Use ${row.correction}.` : ''}
            {row.up?.length ? ` Keep ${row.up.slice(-2).join('; ')}.` : ''}
            {row.down?.length ? ` Avoid ${row.down.slice(-2).join('; ')}.` : ''}
          </li>
        )
      })
      .filter(Boolean)
  const mine = rows(like, LIKENESS)
  const shared = rows(scene?.scene, SCENE)
  return (
    <div data-testid="trained-look">
      <h3>Trained look</h3>
      <p className="hint">From thumbs on pictures. Corrections replace the old detail. Likes are repeated. Dislikes are avoided.</p>
      {mine.length ? <ul className="forced-list">{mine}</ul> : <p className="hint">Nothing trained for {character.name.split(' ')[0]} yet. Hold a picture and choose Train.</p>}
      {shared.length > 0 && (
        <>
          <p className="hint">Shared scene notes</p>
          <ul className="forced-list">{shared}</ul>
        </>
      )}
      <div className="pg-order">
        <button type="button" onClick={() => app.resetTrainedLook(character.id)} data-testid="reset-trained-look">
          Reset their look
        </button>
        <button type="button" onClick={() => app.resetSceneTraining()} data-testid="reset-scene-training">
          Reset scene notes
        </button>
      </div>
    </div>
  )
}

function move(photos, index, delta) {
  const ids = photos.map((p) => p.id)
  const j = index + delta
  if (j < 0 || j >= ids.length) return ids
  const [id] = ids.splice(index, 1)
  ids.splice(j, 0, id)
  return ids
}
