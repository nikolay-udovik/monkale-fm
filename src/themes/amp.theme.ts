import { defineTheme } from './types'

// A classic desktop MP3 player, in colour only (original palette, no borrowed art). `bg` is the black LCD that data areas and the
// Visualizers draw on; `surface` is the charcoal chrome of the panels around it; the border is muted brushed grey.
// fg and accent are LCD green; accent2 -> warn -> error is the Visualizer ramp: green, then yellow, then red.
export default defineTheme({
  id: 'amp',
  name: 'amp',
  description: 'charcoal chrome, black LCD, bright green text, a green to red spectrum',
  author: 'monkale-fm',
  dark: true,
  order: 45,
  tokens: {
    bg: '#050806',
    surface: '#2b2e32',
    fg: '#35ee35',
    muted: '#74966a',
    accent: '#7dff3d',
    accent2: '#2fe04b',
    warn: '#ffd91a',
    error: '#ff3b26',
    border: '#4d5359',
  },
})
