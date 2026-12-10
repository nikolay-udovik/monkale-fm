import { defineTheme } from './types'

// Pastel pink, teal, lavender and peach on deep indigo. Light text on translucent dark panels over the procedural sunset scene.
export default defineTheme({
  id: 'vaporwave',
  name: 'vaporwave',
  description: 'pastel sunset, grid floor and a marble bust, pixel art',
  author: 'monkale-fm',
  dark: true,
  order: 67,
  tokens: {
    bg: '#1a0f3d',
    surface: '#26175a',
    fg: '#fdeefa',
    muted: '#c2b0ec',
    accent: '#ff8ec7',
    accent2: '#5eecdc',
    warn: '#ffcba0',
    error: '#ff7f9d',
  },
  wallpaper: { scene: 'vaporwave', panelAlpha: 0.78, dim: 0.2 },
})
