// Message bar: mic on the left, send on the right. Sending with an empty box
// asks for another message.
import { useRef, useState } from 'react'
import { useApp } from '../store.js'
import { EMOJIS, IconEmoji, IconImage, IconMic, IconSend } from '../main.js'
import { useBackHandler } from '../backstack.js'

export function Composer({ conversationId }) {
  const app = useApp()
  const [text, setText] = useState('')
  const [image, setImage] = useState('')
  const [emoji, setEmoji] = useState(false)
  const fileRef = useRef(null)
  const typingFor = app.typing?.convId === conversationId
  useBackHandler(emoji, () => setEmoji(false))
  useBackHandler(app.replyDraft?.convId === conversationId, app.cancelReply)

  async function submit() {
    const body = text
    const pic = image
    setText('')
    setImage('')
    setEmoji(false)
    if (!body.trim() && !pic) {
      if (!typingFor) await app.continueChat(conversationId)
      return
    }
    const reply = app.replyDraft?.convId === conversationId ? app.replyDraft : undefined
    await app.send(conversationId, body, pic || undefined, reply)
  }

  return (
    <form
      className="composer"
      data-testid="composer"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {app.replyDraft?.convId === conversationId && (
        <div className="reply-bar" data-testid="reply-bar">
          <span className="reply-copy">
            <b>Replying to {app.replyDraft.from}</b>
            <span>{app.replyDraft.text}</span>
          </span>
          <button type="button" aria-label="Cancel reply" onClick={app.cancelReply}>
            ✕
          </button>
        </div>
      )}
      {image && (
        <div className="pending">
          <img src={image} alt="" />
          <button type="button" onClick={() => setImage('')}>
            Remove
          </button>
        </div>
      )}
      {emoji && (
        <>
          <button type="button" className="backdrop" aria-label="Close" onClick={() => setEmoji(false)} />
          <div className="emoji-grid">
            {EMOJIS.map((e) => (
              <button key={e} type="button" onClick={() => setText((t) => t + e)}>
                {e}
              </button>
            ))}
          </div>
        </>
      )}
      <button
        className={`mic left ${app.listening ? 'live' : ''}`}
        type="button"
        aria-label={app.listening ? 'Stop listening' : 'Speak'}
        aria-pressed={app.listening}
        data-testid="mic"
        onClick={app.toggleListen}
      >
        <IconMic />
      </button>
      <div className="pill">
        <textarea
          rows={1}
          placeholder="Text message"
          value={text}
          aria-label="Text message"
          onChange={(e) => {
            setText(e.target.value)
            app.noteTyping()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <button type="button" className="ghost" aria-label="Emoji" onClick={() => setEmoji((v) => !v)}>
          <IconEmoji size={22} />
        </button>
        <button type="button" className="ghost" aria-label="Photo" onClick={() => fileRef.current?.click()}>
          <IconImage size={22} />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) app.attachImage(f).then(setImage)
            e.target.value = ''
          }}
        />
      </div>
      <button
        className={`mic send ${!text.trim() && !image ? 'idle' : ''}`}
        type="submit"
        aria-label={text.trim() || image ? 'Send' : 'Get another message'}
        title={text.trim() || image ? 'Send' : 'Empty send: they text again'}
        data-testid="send"
      >
        <IconSend />
      </button>
    </form>
  )
}
