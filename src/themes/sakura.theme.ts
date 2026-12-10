import { defineTheme } from './types'

// Anime pastel: soft pink, cyan and lavender on deep plum. Light text on translucent dark panels over the procedural dusk scene.
export default defineTheme({
  id: 'sakura',
  name: 'sakura',
  description: 'anime pastel on a pixel-art cherry-blossom dusk',
  author: 'monkale-fm',
  dark: true,
  order: 65,
  tokens: {
    bg: '#17102b',
    surface: '#221840',
    fg: '#f6eaf8',
    muted: '#b9a9dc',
    accent: '#ff9ccf',
    accent2: '#7be7ff',
    warn: '#ffd9a0',
    error: '#ff7a92',
  },
  wallpaper: { scene: 'sakura-dusk', panelAlpha: 0.78, dim: 0.25 },
})
