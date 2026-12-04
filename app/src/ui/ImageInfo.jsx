// Hold any AI-made picture a little longer than a normal long-press to see
// exactly what was sent to make it: the prompt, the reference pictures, the
// service, size and seed, and what shaped the prompt (the brief and the AI
// call that wrote it).
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.js'
import { genAt, setGenOpener } from '../gen.js'
import { backDepth, closeTopmost } from '../backstack.js'
import { buzz } from '../haptics.js'
import { Floating } from './Floating.jsx'

// How much longer than the normal long-press to hold.
const EXTRA_MS = 650
export const infoHoldMs = (settings) => Math.max(1000, (settings?.longPressMs ?? 450) + EXTRA_MS)

// The picture under a finger: an <img>, or the chat wallpaper behind an empty spot.
function pictureAt(el) {
  const img = el?.closest?.('img')
  if (img) return img.getAttribute('src')
  if (el?.closest?.('button, a, input, textarea, select, [role=button], .bubble, .composer, .float-layer')) return null
  const wp = el?.closest?.('.chat-screen.has-wallpaper')?.querySelector('.chat-wallpaper img')
  return wp?.getAttribute('src') ?? null
}

export function ImageInfoLayer() {
  const app = useApp()
  const [open, setOpen] = useState(null)
  const holdMs = useRef(infoHoldMs(app.settings))
  holdMs.current = infoHoldMs(app.settings)

  useEffect(() => {
    setGenOpener(setOpen)
    return () => setGenOpener(null)
  }, [])

  useEffect(() => {
    let hold = null
    let swallowUntil = 0
    const cancel = () => {
      if (hold) window.clearTimeout(hold.timer)
      hold = null
    }
    const down = (e) => {
      cancel()
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const src = pictureAt(e.target)
      const info = genAt(src)
      if (!info) return
      const depth = backDepth()
      hold = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        touch: e.pointerType !== 'mouse',
        timer: window.setTimeout(() => {
          hold = { ...hold, fired: true }
          // Whatever the normal long-press opened (a message menu) gives way.
          while (backDepth() > depth) if (!closeTopmost()) break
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
      // Letting go after the card opened must not also tap what's under the finger.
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
    const menu = (e) => {
      if (hold?.touch) e.preventDefault()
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

  return open ? <ImageInfoWindow src={open.src} info={open.info} onClose={() => setOpen(null)} /> : null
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
