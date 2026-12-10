import { defineTheme } from './types'

// A snowy Christmas night: deep night blue, snow white text, warm amber, a festive red and green. Light text on translucent dark
// panels over the procedural snowfall scene (a village, a lit tree, falling snow).
export default defineTheme({
  id: 'winter',
  name: 'winter',
  description: 'snowy night village, falling snow, a lit tree',
  author: 'monkale-fm',
  dark: true,
  order: 70,
  tokens: {
    bg: '#0a1224',
    surface: '#13203a',
    fg: '#f1f6ff',
    muted: '#9fb6d8',
    accent: '#ff8a8a',
    accent2: '#7fe0a0',
    warn: '#ffcc66',
    error: '#ff6e6e',
  },
  wallpaper: { scene: 'snowfall', panelAlpha: 0.8, dim: 0.15 },
})
