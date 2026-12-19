import { defineTheme } from './types'

// A bright day: ink on near-white panels over the daylight scene, whose sky follows the local clock (pink at dawn, blue at
// noon, orange at sunset, a pastel night). The text colours never change; only the picture behind the panels does.
export default defineTheme({
  id: 'daylight',
  name: 'Daylight',
  description: 'bright hills under a sky that follows your clock',
  author: 'monkale-fm',
  dark: false,
  order: 155,
  tokens: {
    bg: '#f6faff',
    surface: '#eef4fb',
    fg: '#17202e',
    muted: '#4d5b6e',
    accent: '#1450c8',
    accent2: '#0b6b40',
    warn: '#8a4f00',
    error: '#b3202a',
  },
  wallpaper: { scene: 'daylight', panelAlpha: 0.75, dim: 0 },
})
