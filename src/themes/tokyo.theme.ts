import { defineTheme } from './types'

export default defineTheme({
  id: 'tokyo',
  name: 'Tokyo Night',
  author: 'enkia',
  source: 'https://github.com/enkia/tokyo-night-vscode-theme',
  license: 'MIT',
  dark: true,
  order: 50,
  tokens: { bg: '#1a1b26', surface: '#1e202e', fg: '#a9b1d6', muted: '#787c99', accent: '#7aa2f7', accent2: '#bb9af7', warn: '#e0af68', error: '#f7768e' },
})
