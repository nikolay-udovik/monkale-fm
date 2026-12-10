// Renders public/icon.svg into the PWA PNG icons (public/icons/). Run: bun scripts/gen-icons.ts
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const BG = '#0d0208'

const svg = await readFile(join(root, 'public', 'icon.svg'))
const outDir = join(root, 'public', 'icons')
await mkdir(outDir, { recursive: true })

async function plain(size: number, name: string): Promise<void> {
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(join(outDir, name))
  console.log(`icons/${name}`)
}

// Maskable: the glyph sits in the central 60% so any OS mask shape keeps it visible.
async function maskable(size: number, name: string): Promise<void> {
  const inner = Math.round(size * 0.6)
  const glyph = await sharp(svg, { density: 384 }).resize(inner, inner).png().toBuffer()
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: glyph, gravity: 'centre' }])
    .png()
    .toFile(join(outDir, name))
  console.log(`icons/${name}`)
}

await plain(192, 'icon-192.png')
await plain(512, 'icon-512.png')
await maskable(512, 'icon-512-maskable.png')
