// Appearance: light / dark / black, text size and chat font. Applied to <html>
// so every screen picks it up through the CSS colour tokens in styles.css.

export const APPEARANCES = [
  ['system', 'Match phone'],
  ['light', 'Light'],
  ['dark', 'Dark'],
  ['black', 'Black (OLED)'],
]

export const CHAT_FONTS = [
  ['default', 'Roboto', 'Roboto, "Google Sans", system-ui, sans-serif'],
  ['system', 'System', 'system-ui, -apple-system, "Segoe UI", sans-serif'],
  ['rounded', 'Rounded', 'ui-rounded, "SF Pro Rounded", "Nunito", "Varela Round", "Arial Rounded MT Bold", system-ui, sans-serif'],
  ['serif', 'Serif', 'Georgia, "Iowan Old Style", "Noto Serif", "Times New Roman", serif'],
  ['mono', 'Typewriter', 'ui-monospace, "Courier New", "Roboto Mono", monospace'],
  ['hand', 'Handwritten', '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive'],
]

const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null

export function resolvedTheme(settings) {
  const a = settings?.appearance ?? 'system'
  if (a === 'light' || a === 'dark' || a === 'black') return a
  return media?.matches ? 'dark' : 'light'
}

export function isDark(settings) {
  return resolvedTheme(settings) !== 'light'
}

export function applyAppearance(settings) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const theme = resolvedTheme(settings)
  root.dataset.theme = theme
  const scale = Math.min(1.6, Math.max(0.8, Number(settings?.textScale) || 1))
  root.style.setProperty('--text-scale', String(scale))
  const font = CHAT_FONTS.find(([id]) => id === settings?.chatFont) ?? CHAT_FONTS[0]
  root.style.setProperty('--chat-font', font[2])
  const bar = theme === 'black' ? '#000000' : theme === 'dark' ? '#141218' : '#f7f2fa'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar)
}

// Re-apply whenever the phone flips between light and dark while "Match phone" is on.
export function watchSystemTheme(getSettings) {
  if (!media) return () => {}
  const on = () => applyAppearance(getSettings())
  media.addEventListener?.('change', on)
  return () => media.removeEventListener?.('change', on)
}

// Runs before React mounts so the first paint already has the right colours.
export function applySavedAppearance() {
  try {
    const s = JSON.parse(localStorage.getItem('messages-settings-v1') || '{}')
    applyAppearance(s)
    if (s.discreet) applyDiscreet(true)
  } catch {
    applyAppearance({})
  }
}

// Discreet mode: the tab, home-screen name (on next install) and notifications
// read "Notes" instead of Messages.
export function applyDiscreet(on) {
  if (typeof document === 'undefined') return
  const base = '/character-messages/'
  document.title = on ? 'Notes' : 'Messages'
  const icon = document.querySelector('link[rel="icon"]')
  if (icon) icon.setAttribute('href', on ? `${base}notes.svg` : `${base}favicon.svg`)
  const apple = document.querySelector('link[rel="apple-touch-icon"]')
  if (apple) apple.setAttribute('href', on ? `${base}notes-192.png` : `${base}apple-touch-icon.png`)
  const manifest = document.querySelector('link[rel="manifest"]')
  if (manifest) manifest.setAttribute('href', on ? `${base}manifest-notes.webmanifest` : `${base}manifest.webmanifest`)
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', on ? 'Notes' : 'Messages')
}
