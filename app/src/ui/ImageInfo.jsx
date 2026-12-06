// Every AI-made picture has a long-press menu: Regenerate, Generate another,
// Edit prompt & regenerate, Edit prompt & generate another, Image to prompt
// and How it was made. Pictures in messages get it inside the message menu.
// Holding a little longer than a normal long-press still opens "How it was
// made" straight away: exactly what was sent to make the picture.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { genAt, setGenOpener, setPictureActor, setPictureCaps } from '../gen.js'
import { backDepth, closeTopmost } from '../backstack.js'
import { buzz } from '../haptics.js'
import { Floating, PointMenu } from './Floating.jsx'

// How much longer than the normal long-press to hold.
const EXTRA_MS = 650
export const infoHoldMs = (settings) => Math.max(1000, (settings?.longPressMs ?? 450) + EXTRA_MS)

// Places with a long-press of their own: the picture menu stays out of them
// (a message's menu has a Picture section instead).
const OWN_PRESS = '[data-own-menu], .bubble, button.row, .sensory-body, .story-stage, .view-once-viewer, .composer, .point-menu, .image-menu'

// The picture under a finger: an <img>, or the chat wallpaper behind an empty spot.
function pictureAt(el) {
  if (el?.closest?.('.view-once-viewer')) return null
  const img = el?.closest?.('img')
  if (img) return img.getAttribute('src')
  if (el?.closest?.('button, a, input, textarea, select, [role=button], .bubble, .composer, .float-layer')) return null
  const wp = el?.closest?.('.chat-screen.has-wallpaper')?.querySelector('.chat-wallpaper img')
  return wp?.getAttribute('src') ?? null
}

// The AI picture a message's menu is about: the one pressed, or the first one
// in the bubble. { src, info } or null.
export function pictureIn(target, root) {
  const pressed = target?.closest?.('img')?.getAttribute('src')
  if (pressed && genAt(pressed)) return { src: pressed, info: genAt(pressed) }
  for (const img of root?.querySelectorAll?.('img') ?? []) {
    const src = img.getAttribute('src')
    if (genAt(src)) return { src, info: genAt(src) }
  }
  return null
}

// The menu's buttons, for the picture menu and a message's Picture section.
export function PictureItems({ info, onPick }) {
  const app = useApp()
  const can = app.pictureCan?.(info) ?? {}
  const prompt = app.picturePrompt?.(info) ?? ''
  const item = (key, icon, label, testId) => (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onPick(key)
      }}
      data-testid={testId}
    >
      <span>{icon}</span> {label}
    </button>
  )
  return (
    <>
      {can.replace && item('regenerate', '🔄', 'Regenerate', 'pic-regenerate')}
      {can.another && item('another', '➕', 'Generate another', 'pic-another')}
      {can.replace && item('edit-replace', '✏️', 'Edit prompt & regenerate', 'pic-edit-regenerate')}
      {can.another && item('edit-another', '📝', 'Edit prompt & generate another', 'pic-edit-another')}
      {item('describe', '🔎', 'Image to prompt', 'pic-describe')}
      {prompt && !can.replace && item('copy', '📋', 'Copy prompt', 'pic-copy')}
      {item('info', 'ℹ️', 'How it was made', 'pic-info')}
    </>
  )
}

async function copyText(app, text, done = 'Prompt copied') {
  try {
    await navigator.clipboard.writeText(text)
    app.showToast(done)
  } catch {
    app.showToast("Couldn't copy here. Select the text instead.")
  }
}

export function ImageInfoLayer() {
  const app = useApp()
  const appRef = useRef(app)
  appRef.current = app
  const [open, setOpen] = useState(null)
  const [menu, setMenu] = useState(null)
  const [edit, setEdit] = useState(null)
  const [choose, setChoose] = useState(null)
  const holdMs = useRef(infoHoldMs(app.settings))
  holdMs.current = infoHoldMs(app.settings)
  const pressMs = useRef(450)
  pressMs.current = Math.max(150, app.settings?.longPressMs ?? 450)

  async function remake(src, info, mode, prompt) {
    const a = appRef.current
    a.showToast(mode === 'another' ? 'Making another picture…' : 'Remaking the picture…', 180000)
    try {
      const r = await a.remakePicture({ info, prompt, mode })
      if (r?.kind === 'choose') {
        a.showToast('')
        setChoose({ old: src, next: r.src, apply: r.apply })
      }
      return r
    } catch (err) {
      a.showToast(err instanceof Error ? err.message : String(err), 6000)
      return null
    }
  }
  const run = (src, info, action) => {
    const a = appRef.current
    if (action === 'info') return setOpen({ src, info })
    if (action === 'copy') return copyText(a, a.picturePrompt(info))
    if (action === 'edit-replace' || action === 'edit-another')
      return setEdit({ src, info, mode: action === 'edit-another' ? 'another' : 'replace', prompt: a.picturePrompt(info) })
    if (action === 'describe') return setEdit({ src, info, mode: 'describe', prompt: '' })
    if (action === 'regenerate' || action === 'another') return remake(src, info, action === 'another' ? 'another' : 'replace')
  }
  const runRef = useRef(run)
  runRef.current = run

  useEffect(() => {
    setGenOpener(setOpen)
    setPictureActor((src, info, action) => runRef.current(src, info, action))
    setPictureCaps((info) => appRef.current.pictureCan?.(info))
    return () => {
      setGenOpener(null)
      setPictureActor(null)
      setPictureCaps(null)
    }
  }, [])

  useEffect(() => {
    let hold = null
    let swallowUntil = 0
    const cancel = () => {
      if (hold) {
        window.clearTimeout(hold.timer)
        window.clearTimeout(hold.infoTimer)
      }
      hold = null
    }
    const down = (e) => {
      cancel()
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const src = pictureAt(e.target)
      const info = genAt(src)
      if (!info) return
      const depth = backDepth()
      const own = !!e.target?.closest?.(OWN_PRESS)
      const at = { x: e.clientX, y: e.clientY }
      hold = {
        id: e.pointerId,
        ...at,
        touch: e.pointerType !== 'mouse',
        // A normal long-press: the picture menu.
        timer: own
          ? 0
          : window.setTimeout(() => {
              if (!hold) return
              hold.fired = true
              buzz('menu')
              setMenu({ ...at, src, info })
            }, pressMs.current),
        // Held longer: straight to how it was made.
        infoTimer: window.setTimeout(() => {
          if (!hold) return
          hold.fired = true
          // Whatever the normal long-press opened (a menu) gives way.
          while (backDepth() > depth) if (!closeTopmost()) break
          setMenu(null)
          buzz('menu')
          setOpen({ src, info })
        }, holdMs.current),
      }
    }
    const move = (e) => {
      if (hold && !hold.fired && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) cancel()
    }
    const up = (e) => {
      if (!hold || e.pointerId !== hold.id) return
      // Letting go after a menu or card opened must not also tap what's under the finger.
      if (hold.fired) swallowUntil = Date.now() + 450
      cancel()
    }
    const click = (e) => {
      if (Date.now() < swallowUntil) {
        e.preventDefault()
        e.stopPropagation()
        swallowUntil = 0
      }
    }
    // Phones show their own picture menu on a long press; it would end the hold.
    // A right-click on an AI picture opens the picture menu.
    const menu = (e) => {
      if (hold?.touch) return e.preventDefault()
      if (e.target?.closest?.(OWN_PRESS)) return
      const src = pictureAt(e.target)
      const info = genAt(src)
      if (!info) return
      e.preventDefault()
      cancel()
      setMenu({ x: e.clientX, y: e.clientY, src, info })
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointermove', move, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', cancel, true)
    document.addEventListener('click', click, true)
    document.addEventListener('contextmenu', menu, true)
    return () => {
      cancel()
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', cancel, true)
      document.removeEventListener('click', click, true)
      document.removeEventListener('contextmenu', menu, true)
    }
  }, [])

  return (
    <>
      {menu && (
        <PointMenu x={menu.x} y={menu.y + 14} width={270} onClose={() => setMenu(null)} className="pic-menu">
          <div data-testid="picture-menu">
            <PictureItems
              info={menu.info}
              onPick={(k) => {
                setMenu(null)
                run(menu.src, menu.info, k)
              }}
            />
          </div>
        </PointMenu>
      )}
      {open && <ImageInfoWindow src={open.src} info={open.info} onClose={() => setOpen(null)} />}
      {edit && (
        <PromptWindow
          {...edit}
          onClose={() => setEdit(null)}
          onRun={(mode, prompt) => {
            setEdit(null)
            remake(edit.src, edit.info, mode, prompt)
          }}
        />
      )}
      {choose && <ChooseWindow {...choose} onClose={() => setChoose(null)} />}
    </>
  )
}

// Edit prompt & regenerate / generate another, and Image to prompt.
function PromptWindow({ src, info, mode, prompt: start, onClose, onRun }) {
  const app = useApp()
  const can = app.pictureCan(info)
  const [text, setText] = useState(start ?? '')
  const [looking, setLooking] = useState(mode === 'describe')
  const [error, setError] = useState('')
  const asked = useRef(false)
  useEffect(() => {
    if (mode !== 'describe' || asked.current) return
    asked.current = true
    app
      .describePicture(src)
      .then((t) => setText(t))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLooking(false))
  }, [])
  const title = mode === 'describe' ? 'Image to prompt' : mode === 'another' ? 'Edit prompt & generate another' : 'Edit prompt & regenerate'
  const ready = !looking && !!text.trim()
  return (
    <Floating
      title={title}
      onClose={onClose}
      testId="picture-prompt"
      className="gi-card"
      footer={
        <>
          <button type="button" className="btn" disabled={!ready} onClick={() => copyText(app, text)} data-testid="picture-prompt-copy">
            Copy
          </button>
          {mode === 'describe' ? (
            <>
              {can.another && (
                <button type="button" className="btn" disabled={!ready} onClick={() => onRun('another', text)} data-testid="picture-prompt-another">
                  Generate another
                </button>
              )}
              {can.replace && (
                <button type="button" className="btn primary" disabled={!ready} onClick={() => onRun('replace', text)} data-testid="picture-prompt-regenerate">
                  Regenerate
                </button>
              )}
              {!can.replace && !can.another && (
                <button type="button" className="btn primary" onClick={onClose}>
                  Done
                </button>
              )}
            </>
          ) : (
            <button type="button" className="btn primary" disabled={!ready} onClick={() => onRun(mode, text)} data-testid="picture-prompt-go">
              {mode === 'another' ? 'Generate another' : 'Regenerate'}
            </button>
          )}
        </>
      }
    >
      <div className="gi-top">
        <img src={src} alt="" className="gi-thumb" />
        <p className="hint">
          {mode === 'describe'
            ? looking
              ? 'Looking at the picture and writing a prompt for it…'
              : 'A prompt that would make a picture like this one. Change anything, then copy it or make a picture with it.'
            : mode === 'another'
              ? 'Change the prompt, then make another picture with it. This one stays.'
              : 'Change the prompt, then make a new picture with it in place of this one.'}
        </p>
      </div>
      {error && (
        <p className="hint bad-text" data-testid="picture-prompt-error">
          {error}
        </p>
      )}
      <textarea
        className="pic-prompt"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={9}
        disabled={looking}
        placeholder={looking ? 'Writing…' : 'The prompt'}
        data-testid="picture-prompt-text"
      />
    </Floating>
  )
}

// Generate another for a profile picture: keep the one you have, or use the new one.
function ChooseWindow({ old, next, apply, onClose }) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  return (
    <Floating
      title="Which one?"
      onClose={onClose}
      testId="picture-choose"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} data-testid="picture-keep-old">
            Keep the current one
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await apply()
                app.showToast('New profile picture set')
              } finally {
                onClose()
              }
            }}
            data-testid="picture-use-new"
          >
            Use the new one
          </button>
        </>
      }
    >
      <div className="pic-choose">
        <figure>
          <img src={old} alt="The current picture" />
          <figcaption>Now</figcaption>
        </figure>
        <figure>
          <img src={next} alt="The new picture" data-testid="picture-choose-new" />
          <figcaption>New</figcaption>
        </figure>
      </div>
    </Floating>
  )
}

const VIA = {
  text: () => 'Made from the text prompt alone',
  reference: (n) => `Made from the prompt and ${n} reference picture${n === 1 ? '' : 's'}`,
  edit: () => 'An edit of the reference picture',
}

function Text({ label, text, testId, copy }) {
  const app = useApp()
  return (
    <section className="gi-block" data-testid={testId}>
      <div className="gi-label">
        <span>{label}</span>
        {copy && (
          <button
            type="button"
            className="text-action"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text)
                app.showToast('Prompt copied')
              } catch {
                app.showToast("Couldn't copy here. Select the text instead.")
              }
            }}
            data-testid={`${testId}-copy`}
          >
            Copy
          </button>
        )}
      </div>
      <pre className="gi-text">{text}</pre>
    </section>
  )
}

export function ImageInfoWindow({ src, info, onClose }) {
  const app = useApp()
  const record = info.recordId ? app.images.find((i) => i.id === info.recordId) : null
  const gen = record?.gen ?? info.gen ?? null
  const legacy = !!record && !record.gen
  const prompt = gen?.prompt ?? record?.prompt ?? ''
  const panels = gen?.composite ? (record?.panels ?? []).map((p) => ({ p, img: app.images.find((i) => i.id === p.imageId) })) : []
  const facts = [
    gen?.provider || record?.provider,
    gen?.via && (VIA[gen.via]?.(gen.refCount ?? 0) ?? gen.via),
    gen?.size && `${gen.shape ?? ''} ${gen.size}`.trim(),
    gen?.seed != null && `seed ${gen.seed}`,
    (gen?.at || record?.createdAt) && `Made ${new Date(gen?.at || record?.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
  ].filter(Boolean)
  const name = `picture-${(record?.id ?? 'ai').replace(/[^\w-]/g, '')}.${/^data:image\/(\w+)/.exec(src)?.[1] ?? 'png'}`

  return (
    <Floating
      title="How this picture was made"
      onClose={onClose}
      testId="image-info"
      className="gi-card"
      footer={
        <>
          <a className="btn" href={src} download={name} data-testid="image-info-save">
            Save picture
          </a>
          <button type="button" className="btn primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="gi-top">
        <img src={src} alt="" className="gi-thumb" />
        <ul className="gi-facts" data-testid="image-info-facts">
          {facts.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
      </div>
      {legacy && <p className="hint">This picture was made before the app kept the full details. Here is the prompt it saved:</p>}
      {gen?.note && (
        <p className="hint bad-text" data-testid="image-info-note">
          {gen.note}
        </p>
      )}
      {gen?.brief && <p className="gi-brief" data-testid="image-info-brief">{gen.brief}</p>}
      {!gen?.composite && prompt && <Text label="Exact prompt sent to the image service" text={prompt} testId="image-info-prompt" copy />}
      {gen?.refs?.length > 0 && (
        <section className="gi-block" data-testid="image-info-refs">
          <div className="gi-label">
            <span>
              Sent with it: {gen.refCount} reference picture{gen.refCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="gi-refs">
            {gen.refs.map((r, i) => (
              <img key={i} src={r} alt={`Reference ${i + 1}`} />
            ))}
          </div>
        </section>
      )}
      {panels.length > 0 && (
        <section className="gi-block" data-testid="image-info-panels">
          <div className="gi-label">
            <span>The panels and their prompts</span>
          </div>
          {panels.map(({ p, img }, k) => (
            <div key={k} className="gi-panel">
              {img?.src && <img src={img.src} alt="" />}
              <pre className="gi-text">{img?.gen?.prompt ?? img?.prompt ?? p.scene ?? '(panel missing)'}</pre>
            </div>
          ))}
        </section>
      )}
      {gen?.from && <Text label="How the prompt was put together" text={gen.from} testId="image-info-from" />}
      {gen?.writer && (
        <details className="gi-writer" data-testid="image-info-writer">
          <summary>How the AI wrote the prompt</summary>
          <Text label="Its instructions" text={gen.writer.system ?? ''} testId="image-info-writer-system" />
          <Text label="What it was shown" text={gen.writer.input ?? ''} testId="image-info-writer-input" />
          {gen.writer.output && <Text label="What it answered" text={gen.writer.output} testId="image-info-writer-output" />}
        </details>
      )}
    </Floating>
  )
}
