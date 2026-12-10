import { defineTheme } from './types'

// Rainy cyberpunk alley: hot pink, cyan and violet on near-black blue. Light text on translucent dark panels over the procedural scene.
export default defineTheme({
  id: 'neon-alley',
  name: 'neon alley',
  description: 'hot pink and cyan neon over a rainy pixel-art alley',
  author: 'monkale-fm',
  dark: true,
  order: 66,
  tokens: {
    bg: '#07091a',
    surface: '#0e1230',
    fg: '#eef0ff',
    muted: '#a4a9d8',
    accent: '#ff4fa8',
    accent2: '#35e8ff',
    warn: '#ffc46b',
    error: '#ff6b8a',
  },
  wallpaper: { scene: 'neon-alley', panelAlpha: 0.78, dim: 0.2 },
})
