// Stop the browser's own long-press menu, selection, callouts, image drag
// and pull-to-refresh. Selecting, copying and pasting stay available inside
// inputs, textareas and contenteditable fields.

const EDIT = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'

export function isEditField(node) {
  const el = node?.nodeType === 1 || node?.tagName ? node : node?.parentElement
  if (!el) return false
  if (typeof el.closest === 'function') return !!el.closest(EDIT)
  const tag = String(el.tagName || '').toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true
}

export function installNativeBlock(root = document) {
  const blockUnlessEdit = (e) => {
    if (isEditField(e.target)) return
    e.preventDefault()
  }
  const opts = { capture: true }
  root.addEventListener('contextmenu', blockUnlessEdit, opts)
  root.addEventListener('selectstart', blockUnlessEdit, opts)
  root.addEventListener('dragstart', blockUnlessEdit, opts)
  root.addEventListener('gesturestart', (e) => e.preventDefault(), opts)
  return () => {
    root.removeEventListener('contextmenu', blockUnlessEdit, opts)
    root.removeEventListener('selectstart', blockUnlessEdit, opts)
    root.removeEventListener('dragstart', blockUnlessEdit, opts)
  }
}
