// Making a new character. Once someone exists, their profile page is where
// you change them: everything there is editable in place.
import { useState } from 'react'
import { useApp } from '../store.js'
import { Avatar, IconBack, BLANK_CHARACTER } from '../main.js'
import { PhotoPicker } from './PhotoPicker.jsx'
import { findPhotos } from '../research.js'
import { PlacePicker } from './WorldWindows.jsx'
import { PersonaFields, RepliesFields, VoiceFields, ScheduleEditor, TextingFields, ZoneField } from './ProfileFields.jsx'
import { ContactCard } from './ContactCard.jsx'
import { CharacterStudio } from './CharacterStudio.jsx'

export function EditCharacter({ id }) {
  const app = useApp()
  if (id && app.characters.some((c) => c.id === id)) return <ContactCard id={id} editing />
  return <NewCharacter />
}

function NewCharacter() {
  const app = useApp()
  const [c, setC] = useState(BLANK_CHARACTER)
  const [prompt, setPrompt] = useState('')
  const [drafting, setDrafting] = useState(false)
  const [picker, setPicker] = useState(false)
  const patch = (p) => setC((x) => ({ ...x, ...p }))
  return (
    <div className="screen settings" data-testid="edit-character">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">New character</h1>
      </header>
      <form
        className="settings-body"
        onSubmit={(e) => {
          e.preventDefault()
          if (c.name.trim()) app.saveCharacter(c, true)
        }}
      >
        <CharacterStudio draft={c} onDraft={(next) => setC((x) => ({ ...x, ...next }))} />
        <div className="prompt-box">
          <textarea value={prompt} placeholder="make me a grumpy pirate cat" onChange={(e) => setPrompt(e.target.value)} />
          <button
            type="button"
            disabled={drafting || !prompt.trim()}
            onClick={() => {
              setDrafting(true)
              app
                .draftFromPrompt(prompt)
                .then(async (d) => {
                  setC((x) => ({ ...x, ...d }))
                  // A real picture from the internet, not a generated one.
                  const found = await findPhotos({ name: d.name, description: `${prompt} ${d.description}` }).catch(() => [])
                  if (found[0]) setC((x) => ({ ...x, avatarOverride: found[0].url, avatarSource: 'web' }))
                })
                .finally(() => setDrafting(false))
            }}
          >
            {drafting ? 'Writing…' : 'Fill from description'}
          </button>
        </div>
        <button type="button" className="import-link" onClick={() => app.go({ name: 'import' })}>
          📥 Or import someone from their profiles, chats, photos or a Character.AI character →
        </button>
        <div className="editor-hero">
          <Avatar press="view" testId="profile-photo" id={c.id || 'draft'} name={c.name || 'New'} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={96} />
          <button type="button" className="text-action" onClick={() => setPicker(true)} data-testid="change-photo">
            {c.avatarOverride ? 'Change photo' : 'Add a photo'}
          </button>
        </div>
        <label className="field">
          Name
          <input required value={c.name} onChange={(e) => patch({ name: e.target.value })} />
        </label>
        <PersonaFields c={c} patch={patch} withDescription />
        <h2>Voice</h2>
        <VoiceFields c={c} patch={patch} />
        <h2>Replies</h2>
        <RepliesFields c={c} patch={patch} />
        <ScheduleEditor c={c} patch={patch} />
        <h2>Contact</h2>
        <label className="toggle-row">
          <span className="toggle-copy">
            <span>Favorite</span>
          </span>
          <input type="checkbox" className="switch" checked={!!c.favorite} onChange={(e) => patch({ favorite: e.target.checked })} />
        </label>
        <TextingFields c={c} patch={patch} />
        <label className="field">
          Their birthday
          <input type="date" value={c.birthday ?? ''} onChange={(e) => patch({ birthday: e.target.value })} data-testid="char-birthday" />
          <small className="hint">On the day, they know it and you get a reminder.</small>
        </label>
        <PlacePicker label="Where they live" value={c.place} onChange={(p) => patch({ place: p ?? undefined })} testId="char-place" placeholder="A city, for their weather and time zone" />
        <ZoneField c={c} patch={patch} />
        <button className="primary" type="submit">
          Save
        </button>
      </form>
      {picker && <PhotoPicker character={c} onPick={patch} onClose={() => setPicker(false)} />}
    </div>
  )
}
