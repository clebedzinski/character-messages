// Batch 10: share someone as a character card. A PNG card is a picture with
// the whole character tucked inside, so it opens in this app (on another
// phone too) and in most roleplay apps; the JSON card is the same, as text.
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../store.js'
import { Floating } from './Floating.jsx'
import { makeCard } from '../cards.js'
import { saveBlob, canShareFile, shareFile } from '../backup.js'
import { isRealPerson } from '../main.js'
import { cardLink, qrCanvas } from '../sharelink.js'

export function ShareCardWindow({ c, onClose }) {
  const app = useApp()
  const [card, setCard] = useState(null)
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const real = isRealPerson(c)
  const first = c.name.split(' ')[0]
  const lore = card?.json.data.character_book?.entries.length ?? 0
  const [qr, setQr] = useState(false)
  const link = useMemo(() => (qr ? cardLink(c) : null), [qr, c.id])
  const qrPic = useMemo(() => {
    if (!link) return null
    try {
      return qrCanvas(link.url, { scale: 6, label: c.name }).canvas.toDataURL('image/png')
    } catch {
      return null
    }
  }, [link])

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
      {!qr && <div className="card-preview">{preview ? <img src={preview} alt={`${c.name} card`} data-testid="card-preview" /> : <span className="hint">Making the card…</span>}</div>}
      {qr && link && (
        <div className="card-qr" data-testid="card-qr">
          {qrPic ? <img src={qrPic} alt={`QR code for ${c.name}`} data-testid="card-qr-img" /> : <p className="danger-text">That didn&apos;t fit in a QR code. Share the card file instead.</p>}
          <p className="float-text">
            Point a phone camera at this. It opens Messages with {first} ready to add: who they are and how they text, no chats, memories or photos.
            {link.trimmed.length > 0 && ` To fit, it leaves out ${link.trimmed.join(', ')}; the card file has everything.`}
          </p>
          <div className="float-actions">
            <button
              type="button"
              className="chip"
              onClick={() =>
                navigator.clipboard
                  ?.writeText(link.url)
                  .then(() => app.showToast('Link copied'))
                  .catch(() => app.showToast("Couldn't copy the link"))
              }
              data-testid="card-copy-link"
            >
              Copy link
            </button>
            {qrPic && (
              <button type="button" className="chip" onClick={async () => saveBlob(await (await fetch(qrPic)).blob(), `${c.name.replace(/[^\w -]/g, '').trim() || 'character'} QR.png`)} data-testid="card-qr-save">
                Save QR picture
              </button>
            )}
          </div>
        </div>
      )}
      <div className="float-actions">
        <button type="button" className={`chip ${qr ? 'on' : ''}`} onClick={() => setQr((v) => !v)} data-testid="card-qr-toggle">
          📱 QR code
        </button>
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
