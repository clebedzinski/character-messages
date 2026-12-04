// The phone's back key closes whatever is on top (a menu, a window, the photo
// viewer, a game) before it moves between screens. Anything that can be
// closed registers itself here while it is open.
import { useEffect, useRef } from 'react'

const stack = []

export function useBackHandler(active, onBack) {
  const ref = useRef(onBack)
  ref.current = onBack
  useEffect(() => {
    if (!active) return
    const entry = { close: () => ref.current?.() }
    stack.push(entry)
    return () => {
      const i = stack.lastIndexOf(entry)
      if (i !== -1) stack.splice(i, 1)
    }
  }, [active])
}

// Closes the top-most open thing. Returns false when nothing was open.
export function closeTopmost() {
  const top = stack.pop()
  if (!top) return false
  top.close()
  return true
}

// How many things are open right now (so a gesture can close what it opened).
export function backDepth() {
  return stack.length
}
