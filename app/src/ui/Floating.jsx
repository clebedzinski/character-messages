// Floating windows: a dimmed backdrop with a card. Rendered into <body> so
// they sit above everything and are never clipped by scrolling lists.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBackHandler } from '../backstack.js'

export function Floating({ title, onClose, children, footer, wide, className = '', testId }) {
  useBackHandler(true, onClose)
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="float-layer" data-testid={testId}>
      <button type="button" className="float-dim" aria-label="Close" onClick={onClose} />
      <section className={`float-card ${wide ? 'wide' : ''} ${className}`} role="dialog" aria-label={title}>
        {title && (
          <header className="float-head">
            <h2>{title}</h2>
            <button type="button" className="float-x" aria-label="Close" onClick={onClose}>
              ✕
            </button>
          </header>
        )}
        <div className="float-body">{children}</div>
        {footer && <footer className="float-foot">{footer}</footer>}
      </section>
    </div>,
    document.body,
  )
}

export function Confirm({ title, text, confirmLabel = 'OK', cancelLabel = 'Cancel', danger, onConfirm, onCancel, extra }) {
  return (
    <Floating
      title={title}
      onClose={onCancel}
      testId="confirm"
      footer={
        <>
          <button type="button" className="btn" onClick={onCancel}>
            {cancelLabel}
          </button>
          {extra}
          <button type="button" className={`btn ${danger ? 'danger' : 'primary'}`} data-testid="confirm-ok" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      {text && <p className="float-text">{text}</p>}
    </Floating>
  )
}

export function PromptDialog({ title, label, initial = '', placeholder, confirmLabel = 'Save', multiline, onSubmit, onCancel }) {
  const [value, setValue] = useState(initial)
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select?.()
  }, [])
  const submit = (e) => {
    e?.preventDefault()
    onSubmit(value)
  }
  return (
    <Floating
      title={title}
      onClose={onCancel}
      testId="prompt"
      footer={
        <>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn primary" data-testid="prompt-ok" onClick={submit}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <form onSubmit={submit} className="float-form">
        {label && <label className="float-label">{label}</label>}
        {multiline ? (
          <textarea ref={ref} value={value} placeholder={placeholder} onChange={(e) => setValue(e.target.value)} rows={4} />
        ) : (
          <input ref={ref} value={value} placeholder={placeholder} onChange={(e) => setValue(e.target.value)} />
        )}
      </form>
    </Floating>
  )
}

// A menu anchored at a screen point, clamped so it stays on screen. `above`
// is an optional render function for a bar that sits right above the menu
// (the emoji reactions); room is made for it when the menu has to move.
export function PointMenu({ x, y, width = 230, onClose, children, className = '', above, aboveHeight = 0 }) {
  useBackHandler(true, onClose)
  const ref = useRef(null)
  const [pos, setPos] = useState({ left: x, top: y, ready: false })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const h = el.offsetHeight
      const w = el.offsetWidth || width
      const vw = window.innerWidth
      const vh = window.innerHeight
      const reserve = aboveHeight ? aboveHeight + 10 : 0
      let top = Math.max(y, 8 + reserve)
      if (top + h > vh - 8) top = Math.max(8 + reserve, vh - h - 8)
      const left = Math.max(8, Math.min(x - w / 2, vw - w - 8))
      setPos((p) => (p.top === top && p.left === left && p.ready ? p : { left, top, ready: true }))
    }
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [x, y, width, aboveHeight])
  return createPortal(
    <>
      <div className="point-dim" onPointerDown={(e) => (e.preventDefault(), e.stopPropagation(), onClose())} />
      {above && pos.ready && above({ top: pos.top - aboveHeight - 8, left: pos.left, width })}
      <div
        ref={ref}
        className={`point-menu ${className}`}
        style={{ left: pos.left, top: pos.top, width, visibility: pos.ready ? 'visible' : 'hidden' }}
        role="menu"
      >
        {children}
      </div>
    </>,
    document.body,
  )
}
