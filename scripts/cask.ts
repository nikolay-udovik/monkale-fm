// Rewrites the Homebrew cask for a Release: `version` and every `sha256`, from the built files.
// Run: bun scripts/cask.ts <N> <dir-with-artifacts> [cask-file]     (task cask:update)
// Fails loudly (non-zero exit, nothing written) when an artifact is missing or the cask has no slot for it.
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const CASK_FILE = join(root, 'Casks', 'monkale-fm.rb')

/** sha256 key in the cask -> artifact file name for Release r<n> (matches electron-builder's artifactName). */
export function artifacts(n: number): Record<string, string> {
  return {
    arm: `MonkaleFM-r${n}-mac-arm64.zip`,
    intel: `MonkaleFM-r${n}-mac-x64.zip`,
    arm64_linux: `MonkaleFM-r${n}-linux-arm64.AppImage`,
    x86_64_linux: `MonkaleFM-r${n}-linux-x86_64.AppImage`,
  }
}

export function sha256File(path: string): Promise<string> {
  return new Promise((ok, fail) => {
    const h = createHash('sha256')
    createReadStream(path).on('data', (c) => h.update(c)).on('error', fail).on('end', () => ok(h.digest('hex')))
  })
}

/** Pure rewrite: set `version "r<n>"` and each sha256 key's value. Throws when the cask lacks a slot. */
export function rewriteCask(src: string, n: number, sums: Record<string, string>): string {
  let out = src
  const ver = /^(\s*version\s+)"[^"]*"/m
  if (!ver.test(out)) throw new Error('cask has no version line')
  out = out.replace(ver, `$1"r${n}"`)
  for (const [key, sum] of Object.entries(sums)) {
    if (!/^[0-9a-f]{64}$/.test(sum)) throw new Error(`bad sha256 for ${key}: ${sum}`)
    const slot = new RegExp(`(\\b${key}:\\s+)"[0-9a-f]{64}"`)
    if (!slot.test(out)) throw new Error(`cask has no sha256 ${key}: slot`)
    out = out.replace(slot, `$1"${sum}"`)
  }
  return out
}

export async function updateCask(n: number, dir: string, caskFile = CASK_FILE): Promise<Record<string, string>> {
  if (!Number.isInteger(n) || n < 1) throw new Error(`N must be a positive integer, got ${n}`)
  const files = artifacts(n)
  const missing = Object.values(files).filter((f) => !existsSync(join(dir, f)))
  if (missing.length) throw new Error(`missing in ${dir}: ${missing.join(', ')}`)
  const sums: Record<string, string> = {}
  for (const [key, f] of Object.entries(files)) sums[key] = await sha256File(join(dir, f))
  writeFileSync(caskFile, rewriteCask(readFileSync(caskFile, 'utf8'), n, sums))
  return sums
}

if ((import.meta as { main?: boolean }).main) {
  const [n, dir, caskFile] = process.argv.slice(2)
  if (!n || !dir) {
    console.error('usage: bun scripts/cask.ts <N> <dir-with-artifacts> [cask-file]')
    process.exit(2)
  }
  try {
    const sums = await updateCask(Number(n), resolve(dir), caskFile ? resolve(caskFile) : CASK_FILE)
    console.log(`cask: version r${n}`)
    for (const [k, v] of Object.entries(sums)) console.log(`  ${k.padEnd(13)} ${v}`)
  } catch (e) {
    console.error(`cask: ${(e as Error).message}`)
    process.exit(1)
  }
}
