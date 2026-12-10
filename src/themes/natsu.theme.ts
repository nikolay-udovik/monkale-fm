import { defineTheme } from './types'

// Anime summer: saturated blue, white cloud, green fields and warm sunlight. Light text on translucent deep-blue panels over the scene.
export default defineTheme({
  id: 'natsu',
  name: 'natsu',
  description: 'anime summer afternoon: cumulus, power lines, rice fields',
  author: 'monkale-fm',
  dark: true,
  order: 69,
  tokens: {
    bg: '#0a1d44',
    surface: '#102a5e',
    fg: '#f4f9ff',
    muted: '#aec6ee',
    accent: '#ffd04a',
    accent2: '#6fe39a',
    warn: '#ffb35c',
    error: '#ff8d8d',
  },
  wallpaper: { scene: 'natsu-summer', panelAlpha: 0.8, dim: 0.15 },
})
