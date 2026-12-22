// Every AI-made picture has a long-press menu: Regenerate, Generate another,
// Edit prompt & regenerate, Edit prompt & generate another, Image to prompt
// and How it was made. Pictures in messages get it inside the message menu.
// Holding a little longer than a normal long-press still opens "How it was
// made" straight away: exactly what was sent to make the picture.
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { genAt, setGenOpener, setPictureActor, setPictureCaps } from '../gen.js'
import { friendlyProvenance, piecesFromGen, composePrompt, attemptRows } from '../provenance.js'
import { IMAGE_PROVIDERS } from '../main.js'
import { backDepth, closeTopmost } from '../backstack.js'
import { buzz } from '../haptics.js'
import { Floating, PointMenu } from './Floating.jsx'
import { TrainWindow } from './TrainWindow.jsx'
import { claimPress, armReleaseGuard, pressOwner } from '../pressgate.js'
import { PromptDialog } from './Floating.jsx'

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
      {item('prompt-on', '🪄', 'Apply a prompt to this picture', 'pic-prompt-on')}
      {prompt && !can.replace && item('copy', '📋', 'Copy prompt', 'pic-copy')}
      {item('info', '🔍', "Where'd this come from?", 'pic-provenance')}
      {item('train', '👍', 'Train', 'pic-train')}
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
  const [train, setTrain] = useState(null)
  const holdMs = useRef(infoHoldMs(app.settings))
  holdMs.current = infoHoldMs(app.settings)
  const pressMs = useRef(450)
  pressMs.current = Math.max(150, app.settings?.longPressMs ?? 450)

  async function remake(src, info, mode, prompt, recipe) {
    const a = appRef.current
    const n = Math.min(12, Math.max(1, Number(recipe?.count) || 1))
    a.showToast(n > 1 ? `Making ${n} variations…` : mode === 'another' ? 'Making another picture…' : 'Remaking the picture…', 180000)
    try {
      const r = await a.remakePicture({ info, prompt, mode, recipe })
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
    if (action === 'train') return setTrain({ src, info })
    if (action === 'copy') return copyText(a, a.picturePrompt(info))
    if (action === 'edit-replace' || action === 'edit-another' || action === 'recipe')
      return setEdit({ src, info, mode: action === 'edit-another' ? 'another' : 'replace', prompt: a.picturePrompt(info) })
    if (action === 'describe') return setEdit({ src, info, mode: 'describe', prompt: '' })
    if (action === 'prompt-on') return setEdit({ src, info, mode: 'prompt-on', prompt: '' })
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
      const src = pictureAt(e.target) || e.target?.closest?.('img')?.getAttribute('src')
      const info = genAt(src) || (src ? { src } : null)
      if (!src) return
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
              if (pressOwner() || !claimPress('picture')) return
              hold.fired = true
              armReleaseGuard(550)
              buzz('menu')
              setMenu({ ...at, src, info })
            }, pressMs.current),
        // Held longer: straight to how it was made. Stay out of places that
        // already opened their own menu (a message bubble).
        infoTimer: own
          ? 0
          : window.setTimeout(() => {
              if (!hold) return
              if (pressOwner() && pressOwner() !== 'picture') return
              hold.fired = true
              armReleaseGuard(550)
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
      const src = pictureAt(e.target) || e.target?.closest?.('img')?.getAttribute('src')
      const info = genAt(src) || (src ? { src } : null)
      if (!src) return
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
      {open && (
        <ImageInfoWindow
          src={open.src}
          info={open.info}
          onClose={() => setOpen(null)}
          onEdit={() => {
            const info = open.info
            const src = open.src
            setOpen(null)
            setEdit({ src, info, mode: 'replace', prompt: appRef.current.picturePrompt(info) })
          }}
        />
      )}
      {edit && (
        <PromptWindow
          {...edit}
          onClose={() => setEdit(null)}
          onRun={(mode, prompt, recipe) => {
            setEdit(null)
            mode === 'prompt-on' ? appRef.current.promptOnImage({ src: edit.src, info: edit.info, prompt }) : remake(edit.src, edit.info, mode, prompt, recipe)
          }}
        />
      )}
      {choose && <ChooseWindow {...choose} onClose={() => setChoose(null)} />}
      {train && <TrainWindow src={train.src} info={train.info} onClose={() => setTrain(null)} />}
    </>
  )
}

// Edit prompt & regenerate / generate another, and Image to prompt.
function PromptWindow({ src, info, mode, prompt: start, onClose, onRun }) {
  const app = useApp()
  const can = app.pictureCan(info)
  const record = info.recordId ? app.images.find((i) => i.id === info.recordId) : null
  const gen = record?.gen ?? info.gen ?? {}
  const [pieces, setPieces] = useState(() => piecesFromGen(gen, record))
  const [text, setText] = useState(start || composePrompt(piecesFromGen(gen, record)) || '')
  const [hand, setHand] = useState(false)
  const [refs, setRefs] = useState(() => (gen.refs ?? []).map((r, i) => ({ id: `ref-${i}`, src: r, on: true, label: `Reference ${i + 1}` })))
  const [providerId, setProviderId] = useState('')
  const [count, setCount] = useState(1)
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
  const providers = (app.settings.imageProviders ?? []).filter((p) => p.enabled)
  const title = mode === 'prompt-on' ? 'Apply a prompt to this picture' : mode === 'describe' ? 'Image to prompt' : mode === 'another' ? 'Edit prompt & generate another' : 'Edit the recipe'
  const ready = !looking && !!text.trim()
  const recipe = {
    prompt: text.trim(),
    pieces,
    refs,
    providerId: providerId || undefined,
    count,
    source: gen.source,
    character: gen.character,
    forced: { texts: pieces.filter((p) => p.on && /forced/i.test(p.label)).map((p) => p.text) },
  }
  const sync = (next) => {
    setPieces(next)
    if (!hand) setText(composePrompt(next))
  }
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
          {mode === 'prompt-on' ? (
            <button type="button" className="btn primary" disabled={!ready} onClick={() => onRun('prompt-on', text, recipe)} data-testid="picture-prompt-on-go">
              Make the new picture
            </button>
          ) : mode === 'describe' ? (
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
            <button type="button" className="btn primary" disabled={!ready} onClick={() => onRun(mode, text, recipe)} data-testid="picture-prompt-go">
              {count > 1 ? `Make ${count} variations` : mode === 'another' ? 'Generate another' : 'Regenerate'}
            </button>
          )}
        </>
      }
    >
      <div className="gi-top">
        <img src={src} alt="" className="gi-thumb" />
        <p className="hint">
          {mode === 'prompt-on'
            ? 'Say what to change or add. This picture is used as the reference.'
            : mode === 'describe'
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
      {mode !== 'describe' && mode !== 'prompt-on' && (
        <div className="recipe" data-testid="picture-recipe">
          <p className="hint">Each piece is where that part of the prompt came from. Turn one off, rewrite it, or change which reference pictures go with it.</p>
          {pieces.map((p, i) => (
            <label key={p.id} className="recipe-piece">
              <span>
                <input
                  type="checkbox"
                  checked={p.on !== false}
                  onChange={(e) => sync(pieces.map((x, k) => (k === i ? { ...x, on: e.target.checked } : x)))}
                />{' '}
                <b>{p.label}</b> <small>{p.from}</small>
              </span>
              <textarea
                rows={3}
                value={p.text}
                onChange={(e) => sync(pieces.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))}
                data-testid="recipe-piece"
              />
            </label>
          ))}
          <div className="gi-refs">
            {refs.map((r) => (
              <label key={r.id} className={r.on ? 'on' : ''}>
                <img src={r.src} alt="" />
                <input type="checkbox" checked={r.on} onChange={(e) => setRefs(refs.map((x) => (x.id === r.id ? { ...x, on: e.target.checked } : x)))} />
              </label>
            ))}
          </div>
          <div className="voice-row">
            <label className="field grow">
              Service
              <select value={providerId} onChange={(e) => setProviderId(e.target.value)} data-testid="recipe-provider">
                <option value="">Automatic</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {IMAGE_PROVIDERS.find((x) => x.id === p.id)?.label || p.id}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Variations
              <input type="number" min={1} max={12} value={count} onChange={(e) => setCount(Math.max(1, Math.min(12, Number(e.target.value) || 1)))} data-testid="recipe-count" />
            </label>
          </div>
        </div>
      )}
      <textarea
        className="pic-prompt"
        value={text}
        onChange={(e) => {
          setHand(true)
          setText(e.target.value)
        }}
        rows={9}
        disabled={looking}
        placeholder={looking ? 'Writing…' : mode === 'prompt-on' ? 'Make it night, add rain, keep the same person…' : 'The final prompt'}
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

export function ImageInfoWindow({ src, info, onClose, onEdit }) {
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
      title="Where'd this come from?"
      onClose={onClose}
      testId="image-info"
      className="gi-card"
      footer={
        <>
          <button type="button" className="btn" onClick={() => onEdit?.()} data-testid="image-info-edit">
            Edit recipe
          </button>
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
      <p className="gi-story" data-testid="provenance-story">
        {friendlyProvenance(gen ?? {}, record ?? {})}
      </p>
      {gen?.smart && (
        <section className="gi-block" data-testid="provenance-smart">
          <div className="gi-label">
            <span>Smart Imagine extracted</span>
          </div>
          <ul className="attempt-log">
            <li>People: {(gen.smart.subjects ?? []).join(', ') || 'not named'}</li>
            {['action', 'expression', 'clothing', 'setting', 'lighting', 'framing', 'mood'].map((key) =>
              gen.smart[key] ? (
                <li key={key}>
                  {key}: {gen.smart[key]}
                </li>
              ) : null,
            )}
          </ul>
        </section>
      )}
      {gen?.training?.text && (
        <section className="gi-block" data-testid="provenance-training">
          <div className="gi-label">
            <span>Trained look applied</span>
          </div>
          <pre className="gi-text">{gen.training.text}</pre>
        </section>
      )}
      {legacy && <p className="hint">This picture was made before the app kept the full details. Here is whatever it still has:</p>}
      <section className="gi-block" data-testid="provenance-attempts">
        <div className="gi-label">
          <span>Attempt log</span>
        </div>
        {attemptRows(gen ?? {}, record ?? {}).length === 0 ? (
          <p className="hint">No attempt log was saved for this one.</p>
        ) : (
          <ol className="attempt-log">
            {attemptRows(gen ?? {}, record ?? {}).map((a, i) => (
              <li key={i} data-status={a.status || 'ok'}>
                <b>{a.provider || 'Service'}</b>
                {a.model ? ` · ${a.model}` : ''} · {a.status === 'fail' ? 'failed' : 'succeeded'}
                {a.error ? ` — ${a.error}` : ''}
              </li>
            ))}
          </ol>
        )}
      </section>
      {gen?.forced?.texts?.length > 0 && (
        <section className="gi-block" data-testid="provenance-forced">
          <div className="gi-label">
            <span>Always included for {gen.character?.name || 'this character'}</span>
          </div>
          <ul>
            {gen.forced.texts.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </section>
      )}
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
