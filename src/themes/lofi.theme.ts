import { defineTheme } from './types'

// Warm amber on deep blue, like a desk lamp in a rainy night room. Light text on translucent dark panels over the procedural scene.
export default defineTheme({
  id: 'lofi',
  name: 'lofi',
  description: 'a cozy rainy room, desk lamp amber on deep blue',
  author: 'monkale-fm',
  dark: true,
  order: 68,
  tokens: {
    bg: '#0f1530',
    surface: '#18214a',
    fg: '#f5ecdc',
    muted: '#b0b4d8',
    accent: '#ffb55a',
    accent2: '#8fb4ff',
    warn: '#ffd28a',
    error: '#ff8a7a',
  },
  wallpaper: { scene: 'lofi-room', panelAlpha: 0.78, dim: 0.2 },
})
