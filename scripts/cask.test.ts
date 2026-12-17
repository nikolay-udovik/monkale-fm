import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { artifacts, CASK_FILE, rewriteCask, sha256File, updateCask } from './cask'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const ZERO = '0'.repeat(64)

let dir: string
let cask: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cask-test-'))
  cask = join(dir, 'monkale-fm.rb')
  writeFileSync(cask, readFileSync(CASK_FILE, 'utf8'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const makeArtifacts = (n: number, skip: string[] = []) => {
  for (const [key, f] of Object.entries(artifacts(n))) if (!skip.includes(key)) writeFileSync(join(dir, f), `fixture ${key} r${n}`)
}

describe('cask.ts', () => {
  it('names the four artifacts like electron-builder does', () => {
    expect(Object.values(artifacts(7))).toEqual([
      'MonkaleFM-r7-mac-arm64.zip',
      'MonkaleFM-r7-mac-x64.zip',
      'MonkaleFM-r7-linux-arm64.AppImage',
      'MonkaleFM-r7-linux-x86_64.AppImage',
    ])
  })

  it('hashes a file the way sha256sum does', async () => {
    writeFileSync(join(dir, 'f'), 'hello')
    expect(await sha256File(join(dir, 'f'))).toBe(sha('hello'))
  })

  it('rewrites version and every sha256 from the files, and nothing else', async () => {
    makeArtifacts(50)
    const before = readFileSync(cask, 'utf8')
    const sums = await updateCask(50, dir, cask)
    const after = readFileSync(cask, 'utf8')
    expect(after).toContain('version "r50"')
    for (const key of ['arm', 'intel', 'arm64_linux', 'x86_64_linux']) {
      expect(sums[key]).toBe(sha(`fixture ${key} r50`))
      expect(after).toMatch(new RegExp(`${key}:\\s+"${sums[key]}"`))
    }
    // Only the version line and the four hash lines differ.
    const a = before.split('\n')
    const b = after.split('\n')
    expect(b).toHaveLength(a.length)
    expect(b.filter((l, i) => l !== a[i])).toHaveLength(5)
  })

  it('is idempotent', async () => {
    makeArtifacts(50)
    await updateCask(50, dir, cask)
    const once = readFileSync(cask, 'utf8')
    await updateCask(50, dir, cask)
    expect(readFileSync(cask, 'utf8')).toBe(once)
  })

  it('fails loudly on a missing file and leaves the cask untouched', async () => {
    makeArtifacts(50, ['arm64_linux'])
    const before = readFileSync(cask, 'utf8')
    await expect(updateCask(50, dir, cask)).rejects.toThrow(/missing in .*MonkaleFM-r50-linux-arm64\.AppImage/)
    expect(readFileSync(cask, 'utf8')).toBe(before)
  })

  it('does not pick up artifacts of another Release', async () => {
    makeArtifacts(49)
    await expect(updateCask(50, dir, cask)).rejects.toThrow(/missing/)
  })

  it('rejects a bad N', async () => {
    await expect(updateCask(0, dir, cask)).rejects.toThrow(/positive integer/)
    await expect(updateCask(Number('x'), dir, cask)).rejects.toThrow(/positive integer/)
  })

  it('throws when the cask has no slot for a key or no version', () => {
    expect(() => rewriteCask('cask "x" do\n  version "r1"\nend\n', 2, { arm: ZERO })).toThrow(/no sha256 arm: slot/)
    expect(() => rewriteCask('cask "x" do\nend\n', 2, {})).toThrow(/no version/)
  })

  it('rejects a malformed hash', () => {
    expect(() => rewriteCask(readFileSync(CASK_FILE, 'utf8'), 2, { arm: 'nope' })).toThrow(/bad sha256/)
  })
})
