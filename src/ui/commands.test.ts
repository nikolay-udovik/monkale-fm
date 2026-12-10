import { beforeEach, describe, expect, it, vi } from 'vitest'

// :goto loads map data; keep it off the network.
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { COMMANDS, commonPrefix, completeLine, executeCommand, findPubkey, parseCommandLine, resolveCommand, splitArgs } from './commands'
import { DEFAULT_EQ, activeTab, eq, eqProfiles, settings, status } from '../core/store'
import { discoverView, setDiscoverView } from '../discover/map/state'
import { THEME_IDS } from './themes'
import { VIZ_IDS } from '../viz/modes'

describe('parseCommandLine', () => {
  it('splits name and args, lower-casing the name', () => {
    expect(parseCommandLine('VOL 50')).toEqual({ name: 'vol', args: ['50'], rest: '50' })
  })
  it('tolerates a leading colon and extra space', () => {
    expect(parseCommandLine(':  theme   scope ')).toEqual({ name: 'theme', args: ['scope'], rest: 'scope' })
  })
  it('keeps the raw rest for free-text commands', () => {
    const c = parseCommandLine('save german jazz cc:DE')
    expect(c.name).toBe('save')
    expect(c.rest).toBe('german jazz cc:DE')
  })
  it('empty input', () => {
    expect(parseCommandLine('')).toEqual({ name: '', args: [], rest: '' })
    expect(parseCommandLine(':')).toEqual({ name: '', args: [], rest: '' })
  })
  it('groups quoted words', () => {
    expect(splitArgs('nick "big fish"')).toEqual(['nick', 'big fish'])
    expect(splitArgs(`a 'b c' d`)).toEqual(['a', 'b c', 'd'])
  })
})

/** Spec §28: what is left of `:`. Every command takes a value or is rare or risky. */
const SPEC_COMMANDS = [
  'theme', 'viz', 'vol', 'goto', 'lucky', 'nick', 'save', 'unsave', 'saved', 'export', 'import', 'newpersona', 'relay',
  'social', 'notify', 'live', 'vote', 'install', 'reload', 'about', 'help',
  // kept beyond the list: `:mute <name>` hides a Listener, plus a value (`:eq`), a risky one (`:clear history`), and `:q`
  'mute', 'unmute', 'eq', 'clear', 'q',
]

/** Commands that repeated a single-key action (spec §28): gone. */
const REMOVED = ['play', 'pause', 'stop', 'next', 'prev', 'add', 'del', 'refresh', 'tab', 'facets', 'fps', 'search', 'share', 'rec', 'stoprec', 'log']

describe('the command list (spec §28)', () => {
  it('is exactly the spec list', () => {
    expect(COMMANDS.map((c) => c.name).sort()).toEqual([...SPEC_COMMANDS].sort())
  })
  it('resolves every kept command by its name', () => {
    for (const n of SPEC_COMMANDS) expect(resolveCommand(n)?.name, n).toBe(n)
  })
  it('has none of the commands that duplicated a key, and none of their old aliases', () => {
    for (const n of REMOVED) expect(resolveCommand(n), n).toBeUndefined()
    for (const a of ['s', 'n', 'p', 'd', 'r', 'record', 'delete', 'remove', 'previous']) expect(resolveCommand(a), a).toBeUndefined()
    const all = COMMANDS.flatMap((c) => [c.name, ...c.aliases])
    for (const n of REMOVED) expect(all).not.toContain(n)
  })
  it('keeps the arguments in the usage line', () => {
    const usage = (n: string) => resolveCommand(n)!.usage
    expect(usage('theme')).toContain('<name>')
    expect(usage('viz')).toContain('<mode>')
    expect(usage('vol')).toContain('<0-100')
    expect(usage('goto')).toContain('<city')
    expect(usage('nick')).toContain('<name>')
    expect(usage('save')).toContain('<name>')
    expect(usage('unsave')).toContain('<name>')
    expect(usage('social')).toContain('on|off')
    expect(usage('mute')).toContain('<handle>')
    expect(usage('relay')).toContain('add <url>')
    expect(usage('export')).toContain('json')
  })
  it('keeps sensible aliases', () => {
    for (const [a, name] of [['h', 'help'], ['?', 'help'], ['volume', 'vol'], ['visualizer', 'viz'], ['quit', 'q'], ['exit', 'q']]) expect(resolveCommand(a)?.name).toBe(name)
  })
  it('accepts a unique prefix and rejects an ambiguous one', () => {
    expect(resolveCommand('them')?.name).toBe('theme')
    expect(resolveCommand('sa')).toBeUndefined() // save, saved
    expect(resolveCommand('nope')).toBeUndefined()
    expect(resolveCommand('')).toBeUndefined()
  })
  it('has unique names and no alias collisions', () => {
    const words = COMMANDS.flatMap((c) => [c.name, ...c.aliases])
    expect(new Set(words).size).toBe(words.length)
  })
  it('a removed command is unknown', async () => {
    for (const n of ['play', 'next', 'tab 2', 'fps 30']) {
      status.value = null
      await executeCommand(n)
      expect((status.value as { text: string } | null)?.text, n).toContain('unknown command')
    }
  })
})

describe('page commands', () => {
  it(':goto reports an unknown place', async () => {
    await executeCommand('goto nowhereville')
    expect(status.value?.level).toBe('error')
  })
  it(':eq with no argument says where the EQ is', async () => {
    await executeCommand('eq')
    expect(status.value?.text).toContain('Station page')
  })
  it(':live with Social mode off only warns: it does not navigate', async () => {
    settings.value = { ...settings.value, socialEnabled: false }
    activeTab.value = 'library'
    setDiscoverView('search')
    status.value = null
    await executeCommand('live')
    const msg = status.peek() // read through a call: TS narrows `status.value` to null after the assignment above
    expect(msg?.text).toBe('Live needs Social mode · turn it on in Settings → Social')
    expect(msg?.level).toBe('warn')
    expect(activeTab.value).toBe('library')
    expect(discoverView.value).toBe('search')
  })
  it(':live with Social mode on opens the Live view', async () => {
    settings.value = { ...settings.value, socialEnabled: true }
    activeTab.value = 'library'
    await executeCommand('live')
    expect(activeTab.value).toBe('discover')
    expect(discoverView.value).toBe('live')
    setDiscoverView('search')
    settings.value = { ...settings.value, socialEnabled: false }
    activeTab.value = 'library'
  })
})

describe('relays', () => {
  it(':relay adds, rejects a plain ws:// one, removes and resets', async () => {
    const before = [...settings.value.relays]
    await executeCommand('relay add wss://relay.example.test')
    expect(settings.value.relays).toContain('wss://relay.example.test')
    await executeCommand('relay add ws://evil.example.test')
    expect(status.value?.level).toBe('error')
    expect(settings.value.relays).not.toContain('ws://evil.example.test')
    await executeCommand('relay rm wss://relay.example.test')
    expect(settings.value.relays).toEqual(before)
    await executeCommand('relay reset')
    expect(settings.value.relays.length).toBeGreaterThan(0)
  })
})

describe(':mute', () => {
  it('needs a handle (m mutes the audio)', async () => {
    await executeCommand('mute')
    expect(status.value?.level).toBe('error')
    expect(status.value?.text).toContain('usage: :mute <handle>')
  })
})

describe('completion', () => {
  it('completes a unique command word', () => {
    expect(completeLine('them')).toEqual({ line: 'theme ', candidates: ['theme'] })
  })
  it('extends to the common prefix when ambiguous', () => {
    const c = completeLine('sa')
    expect(c.line).toBe('save')
    expect(c.candidates).toEqual(['save', 'saved'])
  })
  it('completes Theme names', () => {
    expect(completeLine('theme ma')).toEqual({ line: 'theme ma', candidates: ['magenta', 'matrix'] })
    expect(completeLine('theme ').candidates).toEqual([...THEME_IDS])
    expect(completeLine('theme to').line).toBe('theme tokyo')
  })
  it('completes Visualizer names', () => {
    expect(completeLine('viz sp').line).toBe('viz spectrum')
    expect(completeLine('viz ').candidates).toEqual(['default', ...VIZ_IDS])
    expect(completeLine('viz default sp').line).toBe('viz default spectrum')
    expect(completeLine('viz sky').line).toBe('viz skyline')
  })
  it('completes EQ presets and on/off', () => {
    expect(completeLine('eq o').candidates).toEqual(['on', 'off'])
    expect(completeLine('eq fl').line).toBe('eq flat')
  })
  it('works through an alias', () => {
    expect(completeLine('visualizer sc').line).toBe('visualizer scope')
  })
  it('returns no candidates for unknown input', () => {
    expect(completeLine('zzz')).toEqual({ line: 'zzz', candidates: [] })
    expect(completeLine('vol 5')).toEqual({ line: 'vol 5', candidates: [] })
  })
  it('commonPrefix', () => {
    expect(commonPrefix(['save', 'saved'])).toBe('save')
    expect(commonPrefix([])).toBe('')
  })
})

describe('findPubkey', () => {
  const pk = 'a'.repeat(64)
  const seen = [{ pubkey: pk, label: 'GlitchRonin' }, { pubkey: 'b'.repeat(64), label: 'bob' }]
  it('matches label, prefix, raw key', () => {
    expect(findPubkey('GlitchRonin', seen)).toBe(pk)
    expect(findPubkey('@Bob', seen)).toBe('b'.repeat(64))
    expect(findPubkey('c'.repeat(64), seen)).toBe('c'.repeat(64))
    expect(findPubkey('nobody', seen)).toBeNull()
  })
})

describe('executeCommand', () => {
  it('reports an unknown command on the status line', async () => {
    await executeCommand('frobnicate')
    expect(status.value?.level).toBe('error')
    expect(status.value?.text).toContain('unknown command')
  })
  it('sets the volume from a value', async () => {
    await executeCommand('vol 40')
    expect(settings.value.volume).toBeCloseTo(0.4)
  })
  it('turns the EQ on and off', async () => {
    await executeCommand('eq off')
    expect(eq.value.enabled).toBe(false)
  })
  it('sets the Visualizer and rejects a bad one', async () => {
    await executeCommand('viz plasma')
    expect(settings.value.vizMode).toBe('plasma')
    await executeCommand('viz nope')
    expect(status.value?.level).toBe('error')
  })
  it('sets a Theme', async () => {
    await executeCommand('theme matrix')
    expect(settings.value.theme).toBe('matrix')
    await executeCommand('theme nope')
    expect(status.value?.level).toBe('error')
  })
  it('needs a Station for :vote', async () => {
    await executeCommand('vote')
    expect(status.value?.level).toBe('error')
  })
})

describe(':eq profiles (spec §30)', () => {
  const G = (...v: number[]) => [...v, ...Array(10 - v.length).fill(0)]
  beforeEach(() => {
    eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
    eqProfiles.value = []
    status.value = null
  })

  it('save stores the current curve under the name (spaces and quotes allowed), load applies it, rm deletes it', async () => {
    eq.value = { ...eq.value, preamp: 2, gains: G(3, -4) }
    await executeCommand('eq save Warm Bass')
    expect(eqProfiles.value).toEqual([{ name: 'Warm Bass', preamp: 2, gains: G(3, -4) }])
    expect(status.value?.text).toBe('saved EQ profile ★ Warm Bass')
    eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
    await executeCommand('eq load "warm bass"')
    expect(eq.value).toMatchObject({ preamp: 2, gains: G(3, -4), profile: 'Warm Bass' })
    await executeCommand('eq save Warm Bass') // same name: updates
    expect(eqProfiles.value).toHaveLength(1)
    expect(status.value?.text).toBe('updated EQ profile ★ Warm Bass')
    await executeCommand('eq rm Warm Bass')
    expect(eqProfiles.value).toEqual([])
    expect(eq.value.profile).toBeUndefined()
    expect(status.value?.text).toContain('deleted')
  })

  it('reports usage errors, unknown profiles and built-in names', async () => {
    await executeCommand('eq save')
    expect(status.value?.text).toContain('usage: :eq save <name>')
    await executeCommand('eq load nope')
    expect(status.value?.level).toBe('error')
    expect(status.value?.text).toContain("no profile 'nope'")
    await executeCommand('eq rm nope')
    expect(status.value?.level).toBe('error')
    await executeCommand('eq save rock')
    expect(status.value?.level).toBe('error')
    expect(status.value?.text).toContain('built-in')
    expect(eqProfiles.value).toEqual([])
  })

  it('the existing forms still work: presets, on/off, a profile name as a shorthand, unknown names', async () => {
    await executeCommand('eq rock')
    expect(eq.value.preset).toBe('rock')
    await executeCommand('eq off')
    expect(eq.value.enabled).toBe(false)
    eqProfiles.value = [{ name: 'Mine', preamp: 1, gains: G(1) }]
    await executeCommand('eq mine')
    expect(eq.value.profile).toBe('Mine')
    await executeCommand('eq zzz')
    expect(status.value?.level).toBe('error')
    expect(status.value?.text).toContain('★ Mine')
  })

  it('completes the subcommands, presets, and profile names', () => {
    eqProfiles.value = [{ name: 'Warm Bass', preamp: 0, gains: G() }, { name: 'Warm Vocal', preamp: 0, gains: G() }, { name: 'Crisp', preamp: 0, gains: G() }]
    expect(completeLine('eq sa').line).toBe('eq save')
    expect(completeLine('eq lo').candidates).toEqual(['load', 'loudness'])
    expect(completeLine('eq r').candidates).toEqual(['rm', 'rock'])
    expect(completeLine('eq ').candidates).toEqual(expect.arrayContaining(['on', 'off', 'save', 'load', 'rm', 'flat']))
    expect(completeLine('eq load ').candidates).toEqual(['Warm Bass', 'Warm Vocal', 'Crisp'])
    expect(completeLine('eq load cr').line).toBe('eq load Crisp')
    expect(completeLine('eq rm Warm ').candidates).toEqual(['Warm Bass', 'Warm Vocal'])
    expect(completeLine('eq rm Warm ').line).toBe('eq rm Warm ')
    expect(completeLine('eq load Warm V').line).toBe('eq load Warm Vocal')
    expect(completeLine('eq on x').candidates).toEqual([])
  })

  it(':export completes eq and then the profile names', () => {
    eqProfiles.value = [{ name: 'Crisp', preamp: 0, gains: G() }]
    expect(completeLine('export e').line).toBe('export eq')
    expect(completeLine('export eq ').candidates).toEqual(['Crisp'])
  })

  it(':export eq with no profiles says so; a bad name errors', async () => {
    await executeCommand('export eq')
    expect(status.value?.level).toBe('error')
    expect(status.value?.text).toContain('no EQ profiles')
    eqProfiles.value = [{ name: 'Crisp', preamp: 0, gains: G() }]
    await executeCommand('export eq Nope')
    expect(status.value?.text).toContain("no profile 'Nope'")
  })

  it(':export eq [name] downloads the file named for the profile, or all of them', async () => {
    const names: string[] = []
    const texts: Promise<string>[] = []
    const orig = URL.createObjectURL
    URL.createObjectURL = ((b: Blob) => (texts.push(b.text()), 'blob:x')) as typeof URL.createObjectURL
    const click = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      names.push(this.download)
    }
    try {
      eqProfiles.value = [{ name: 'Crisp Air', preamp: 1, gains: G(1) }, { name: 'Dark', preamp: 0, gains: G() }]
      await executeCommand('export eq crisp air')
      await executeCommand('export eq')
    } finally {
      URL.createObjectURL = orig
      HTMLAnchorElement.prototype.click = click
    }
    expect(names).toEqual(['monkale-fm-eq-crisp-air.json', 'monkale-fm-eq-profiles.json'])
    const [one, all] = (await Promise.all(texts)).map((t) => JSON.parse(t))
    expect(one).toEqual({ app: 'monkale-fm', kind: 'eq-profiles', v: 1, profiles: [{ name: 'Crisp Air', preamp: 1, gains: G(1) }] })
    expect(all.profiles.map((p: { name: string }) => p.name)).toEqual(['Crisp Air', 'Dark'])
  })
})

describe(':social', () => {
  it('has no panels argument any more: it completes on / off only', () => {
    expect(completeLine('social ').candidates).toEqual(['on', 'off'])
    expect(completeLine('social pan').candidates).toEqual([])
  })
})
