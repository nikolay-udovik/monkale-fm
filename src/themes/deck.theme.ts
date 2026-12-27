import { defineTheme } from './types'

// A late-90s desktop player deck, in colour only: an original palette inspired by that era, not copied from any skin (no borrowed
// art, names or values): violet-slate chrome around a black display, mint LCD text, an amber accent and a red-amber-green ramp.
export default defineTheme({
  id: 'deck',
  name: 'Deck',
  description: 'violet-slate chrome, black display, mint LCD and amber',
  author: 'monkale-fm',
  dark: true,
  order: 46,
  tokens: {
    bg: '#0c0b10',
    surface: '#33304a',
    fg: '#4ef08a',
    muted: '#8a8fa6',
    accent: '#f0b83a',
    accent2: '#a9b8c9',
    warn: '#f08c2a',
    error: '#f0503a',
  },
})
