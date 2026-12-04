// Which pictures on screen were made by AI, and what went into each one, found
// by the src they are shown with. Holding a picture a little longer than a
// normal long-press shows it (ui/ImageInfo.jsx).
const bySrc = new Map()
// info: { recordId } for a saved picture, or { gen } for one kept elsewhere.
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
