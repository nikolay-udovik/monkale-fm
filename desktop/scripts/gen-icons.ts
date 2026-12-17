// Renders ../public/icon.svg into the desktop app icons (desktop/build/). Run: task desktop:icons (bun scripts/gen-icons.ts).
// build/icon.png (1024) is the window icon and the AppImage icon, build/icons/<n>x<n>.png the Linux set, build/icon.icns the macOS one.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp' // the root devDependency (resolved from ../node_modules)

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const svg = await readFile(join(root, '..', 'public', 'icon.svg'))
const outDir = join(root, 'build')
await mkdir(join(outDir, 'icons'), { recursive: true })

const png = (size: number): Promise<Buffer> => sharp(svg, { density: 384 }).resize(size, size).png().toBuffer()

await writeFile(join(outDir, 'icon.png'), await png(1024))
console.log('build/icon.png')
for (const n of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
  await writeFile(join(outDir, 'icons', `${n}x${n}.png`), await png(n))
  console.log(`build/icons/${n}x${n}.png`)
}

// macOS .icns: a "icns" header, then (type, length, PNG) entries. Types: ic07 128, ic08 256, ic09 512, ic10 1024,
// ic11 32 (16@2x), ic12 64 (32@2x), ic13 256 (128@2x), ic14 512 (256@2x).
const entries: Array<[string, number]> = [
  ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024], ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512],
]
const chunks: Buffer[] = []
for (const [type, size] of entries) {
  const data = await png(size)
  const head = Buffer.alloc(8)
  head.write(type, 0, 'ascii')
  head.writeUInt32BE(8 + data.length, 4)
  chunks.push(head, data)
}
const body = Buffer.concat(chunks)
const top = Buffer.alloc(8)
top.write('icns', 0, 'ascii')
top.writeUInt32BE(8 + body.length, 4)
await writeFile(join(outDir, 'icon.icns'), Buffer.concat([top, body]))
console.log('build/icon.icns')
