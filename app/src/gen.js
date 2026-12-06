// Which pictures on screen were made by AI, and what went into each one, found
// by the src they are shown with. Holding a picture a little longer than a
// normal long-press shows it (ui/ImageInfo.jsx).
const bySrc = new Map()
// info: { recordId } for a saved picture, or { gen, owner } for one kept
// elsewhere (owner: { kind: 'avatar' | 'blink', id } says what it belongs to).
export function noteGen(src, info) {
  if (src && info) bySrc.set(src, info)
}
export function genAt(src) {
  return src ? bySrc.get(src) ?? null : null
}

// The picture card (ui/ImageInfo.jsx) registers here so menus can open it.
let opener = null
export function setGenOpener(fn) {
  opener = fn
}
export function openGen(src) {
  const info = genAt(src)
  if (info && opener) opener({ src, info })
  return !!info
}

// The picture menu (ui/ImageInfo.jsx): Regenerate, Generate another, Edit
// prompt, Image to prompt, How it was made. Menus elsewhere (a message's
// long-press menu) hand their choice over here.
let actor = null
export function setPictureActor(fn) {
  actor = fn
}
export function pictureAction(src, action, info = genAt(src)) {
  if (actor && info) actor(src, info, action)
}
// What can be done with a picture: { replace, another } (set by the store).
let capsFn = () => ({})
export function setPictureCaps(fn) {
  capsFn = fn ?? (() => ({}))
}
export function pictureCaps(info) {
  try {
    return capsFn(info) ?? {}
  } catch {
    return {}
  }
}
