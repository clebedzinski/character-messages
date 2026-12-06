// Batch 10: share someone as a character card. A PNG card is a picture with
// the whole character tucked inside, so it opens in this app (on another
// phone too) and in most roleplay apps; the JSON card is the same, as text.
import { useEffect, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { makeCard } from '../cards.js'
import { saveBlob, canShareFile, shareFile } from '../backup.js'
import { isRealPerson } from '../main.js'

export function ShareCardWindow({ c, onClose }) {
  const app = useApp()
  const [card, setCard] = useState(null)
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const real = isRealPerson(c)
  const first = c.name.split(' ')[0]
  const lore = card?.json.data.character_book?.entries.length ?? 0

  useEffect(() => {
    let gone = false
    let url = ''
    ;(async () => {
      try {
        const pic = real ? null : await app.profilePictureOf(c.id)
        const avatarBlob = pic ? await (await fetch(pic)).blob() : null
        const made = await makeCard(c, { avatarBlob, worldBook: app.settings.worldBook ?? [] })
        if (gone) return
        url = URL.createObjectURL(made.blob)
        setCard(made)
        setPreview(url)
      } catch (err) {
        if (!gone) setError(err instanceof Error ? err.message : String(err))
      }
    })()
    return () => {
      gone = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [c.id])

  async function share() {
    if (canShareFile(card.blob, card.name)) await shareFile(card.blob, card.name).catch(() => {})
    else saveBlob(card.blob, card.name)
  }
  async function saveJson() {
    const j = await makeCard(c, { worldBook: app.settings.worldBook ?? [], format: 'json' })
    saveBlob(j.blob, j.name)
  }

  return (
    <Floating title={`🎴 ${first} as a card`} onClose={onClose} testId="share-card">
      <p className="float-text">
        A picture with {first} tucked inside: who they are, how they text, their voice and schedule{lore ? `, and ${lore} world book ${lore === 1 ? 'entry' : 'entries'}` : ''}. Open it in Contacts → Import on any phone with this app, or in most roleplay apps that read character cards. Chats and memories stay here.
      </p>
      {real && <p className="float-text hint">{first} is a real person, so the card has a plain picture instead of their photo.</p>}
      {error && <p className="float-text danger-text">{error}</p>}
      <div className="card-preview">{preview ? <img src={preview} alt={`${c.name} card`} data-testid="card-preview" /> : <span className="hint">Making the card…</span>}</div>
      <div className="float-actions">
        <button type="button" className="chip" disabled={!card} onClick={saveJson} data-testid="card-json">
          Save as JSON
        </button>
        <button type="button" className="chip" disabled={!card} onClick={() => saveBlob(card.blob, card.name)} data-testid="card-save">
          Save picture
        </button>
        <button type="button" className="primary" disabled={!card} onClick={share} data-testid="card-share">
          Share
        </button>
      </div>
    </Floating>
  )
}
