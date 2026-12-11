import { defineTheme } from './types'

// Green phosphor on black. The background is the procedural digital-rain scene: glyph columns falling in the Theme's greens.
export default defineTheme({
  id: 'matrix',
  name: 'Matrix',
  description: 'green phosphor, falling glyph rain',
  author: 'monkale-fm',
  dark: true,
  order: 130,
  tokens: { bg: '#010401', surface: '#06110a', fg: '#3dff6f', muted: '#1fa24a', accent: '#00ff41', accent2: '#a6ffb8', warn: '#d7ff3a', error: '#ff4040' },
  wallpaper: { scene: 'digital-rain', panelAlpha: 0.85, dim: 0.35 },
})
