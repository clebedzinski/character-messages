// Chat themes. Each sets CSS variables on the chat screen.
export const THEMES = [
  { id: 'default', name: 'Messages', vars: {} },
  {
    id: 'midnight',
    name: 'Midnight',
    dark: true,
    vars: { '--chat-bg': '#0f1220', '--sheet-bg': '#151a2e', '--incoming': '#232a45', '--outgoing': '#3b4bd8', '--in-ink': '#e8eaff', '--out-ink': '#ffffff', '--meta-ink': '#9aa3c7', '--top-ink': '#e8eaff' },
  },
  {
    id: 'rose',
    name: 'Rosé',
    vars: { '--chat-bg': '#fff0f3', '--sheet-bg': '#fff7f9', '--incoming': '#ffe1e8', '--outgoing': '#ff8fab', '--out-ink': '#3a0014', '--in-ink': '#3a0014' },
  },
  {
    id: 'forest',
    name: 'Forest',
    dark: true,
    vars: { '--chat-bg': '#0f1f17', '--sheet-bg': '#13281d', '--incoming': '#1f3a2b', '--outgoing': '#3f8f5e', '--in-ink': '#e3f5ea', '--out-ink': '#ffffff', '--meta-ink': '#9cc4ab', '--top-ink': '#e3f5ea' },
  },
  {
    id: 'ocean',
    name: 'Ocean',
    vars: { '--chat-bg': '#e6f4fb', '--sheet-bg': '#f3fafe', '--incoming': '#d4ecf7', '--outgoing': '#1e88c8', '--out-ink': '#ffffff', '--in-ink': '#08344b' },
  },
  {
    id: 'sunset',
    name: 'Sunset',
    vars: {
      '--chat-bg': '#ffe9d6',
      '--sheet-bg': 'linear-gradient(180deg, #fff3e6 0%, #ffe0ec 100%)',
      '--incoming': '#fff7ef',
      '--outgoing': '#ff7a59',
      '--out-ink': '#ffffff',
      '--in-ink': '#4a1d0e',
    },
  },
  {
    id: 'lavender',
    name: 'Lavender',
    vars: { '--chat-bg': '#f1ebff', '--sheet-bg': '#f8f4ff', '--incoming': '#e6dcff', '--outgoing': '#7c4dff', '--out-ink': '#ffffff', '--in-ink': '#2b1660' },
  },
  {
    id: 'noir',
    name: 'Noir',
    dark: true,
    vars: { '--chat-bg': '#000000', '--sheet-bg': '#0b0b0b', '--incoming': '#1c1c1e', '--outgoing': '#e6e6e6', '--in-ink': '#f2f2f2', '--out-ink': '#111111', '--meta-ink': '#8e8e93', '--top-ink': '#f2f2f2' },
  },
  {
    id: 'neon',
    name: 'Neon',
    dark: true,
    vars: {
      '--chat-bg': '#0a0014',
      '--sheet-bg': 'radial-gradient(circle at 20% 0%, #2a0050 0%, #0a0014 60%)',
      '--incoming': '#1d0b3a',
      '--outgoing': '#ff2bd6',
      '--in-ink': '#f6e9ff',
      '--out-ink': '#ffffff',
      '--meta-ink': '#c49bff',
      '--top-ink': '#f6e9ff',
    },
  },
  {
    id: 'paper',
    name: 'Paper',
    vars: { '--chat-bg': '#f4efe4', '--sheet-bg': '#fbf8f1', '--incoming': '#efe6d3', '--outgoing': '#d9c7a1', '--in-ink': '#2f2618', '--out-ink': '#2f2618' },
  },
  {
    id: 'blush-dark',
    name: 'Velvet',
    dark: true,
    vars: { '--chat-bg': '#1a0b12', '--sheet-bg': '#24101a', '--incoming': '#3a1828', '--outgoing': '#b3124a', '--in-ink': '#ffe5ef', '--out-ink': '#ffffff', '--meta-ink': '#d08aa6', '--top-ink': '#ffe5ef' },
  },
  {
    id: 'mint',
    name: 'Mint',
    vars: { '--chat-bg': '#e8fbf3', '--sheet-bg': '#f3fdf9', '--incoming': '#d6f5e8', '--outgoing': '#14b37d', '--out-ink': '#ffffff', '--in-ink': '#063826' },
  },
]

export function themeById(id) {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]
}
