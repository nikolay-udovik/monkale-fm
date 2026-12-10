import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vitest/config'
import preact from '@preact/preset-vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { pwa } from './scripts/vite-pwa'

/** One git command's trimmed output, or null without git (a tarball, a CI checkout with no history). */
function git(...args: string[]): string | null {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

// The build is named by its commit, plus `-dirty` when the source differs from it. Only the source counts: `.release/`
// changes all the time. No build timestamp: the same commit must build to the same bytes (the IPFS CID is reproduced by a second upload).
const commit = git('rev-parse', '--short', 'HEAD')
const dirty = commit != null && !!git('status', '--porcelain', '--', 'src', 'index.html', 'vite.config.ts', 'package.json', 'bun.lock')
const BUILD_COMMIT = commit ? commit + (dirty ? '-dirty' : '') : 'dev'
const BUILD_DATE = (commit && git('log', '-1', '--format=%cs')) || ''

// PWA plugin (manifest, sw.js, icons) is added by the release agent in scripts/vite-pwa.ts.
export default defineConfig({
  base: './',
  define: { __BUILD_COMMIT__: JSON.stringify(BUILD_COMMIT), __BUILD_DATE__: JSON.stringify(BUILD_DATE) },
  plugins: [preact(), viteSingleFile({ removeViteModuleLoader: true }), pwa()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    reportCompressedSize: true,
  },
  worker: { format: 'es' },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/**/*.test.ts'],
  },
})
