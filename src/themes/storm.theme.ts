import { defineTheme } from './types'

// A storm at sea: slate and grey-blue, cold foam-white text, the lighthouse's warm lamp as the accent and sea-foam green for
// live data. Light text on translucent dark panels over the procedural storm-sea scene (rolling waves, rain, a lighthouse).
export default defineTheme({
  id: 'storm',
  name: 'Storm',
  description: 'grey-blue storm at sea, rain, a lighthouse',
  author: 'monkale-fm',
  dark: true,
  order: 71,
  tokens: {
    bg: '#111a22',
    surface: '#1b2630',
    fg: '#dbe4ec',
    muted: '#93a4b5',
    accent: '#f0b86e',
    accent2: '#86c7c4',
    warn: '#e8cf72',
    error: '#f07f7f',
  },
  wallpaper: { scene: 'storm-sea', panelAlpha: 0.8, dim: 0.15 },
})
