import { readFileSync, readdirSync } from 'node:fs'
import { join as pathJoin } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AUTO_CHOICE, apiLastRequest, apiServer, apiServerList, setApiServer } from '../api'
import { DEFAULT_SETTINGS, account, installPrompt, mutes, settings, status } from '../core/store'
import { sanitizeSettings } from '../core/sanitize'
import { storagePersisted } from '../core/durability'
import { countryPicker } from '../social'
import { IDLE_STATION_VALUES, idleLabel, sectionRows } from './settingsModel'
import { SETTINGS_SECTIONS, networkExpertOpen, normalizeSettingsSection, settingsSection, socialExpertOpen } from './state'
import { openSettingsSection } from './actions'

const row = (key: string) => sectionRows('appearance').find((r) => r.key === key)!

describe('Settings sections', () => {
  it('are the groups, with no Audio, Equalizer or Covers section', () => {
    expect(SETTINGS_SECTIONS.map((s) => s.id)).toEqual(['appearance', 'social', 'data', 'log', 'search', 'about'])
  })
  it('Appearance has the Themes and the cover style', () => {
    const keys = sectionRows('appearance').map((r) => r.key)
    expect(keys).toContain('theme:magenta')
    expect(keys).toContain('coverStyle')
  })
  it('Appearance has "Show Now playing when idle": off / 30 s / 60 s / 2 min', () => {
    settings.value = { ...settings.value, idleStation: 60 }
    const r = () => sectionRows('appearance').find((x) => x.key === 'idleStation')!
    expect(r().label).toBe('Show Now playing when idle')
    expect(r().value).toBe('60 s')
    expect(IDLE_STATION_VALUES.map(idleLabel)).toEqual(['off', '30 s', '60 s', '2 min'])
    r().adjust!(1)
    expect(settings.value.idleStation).toBe(120)
    expect(r().value).toBe('2 min')
    r().activate!()
    expect(settings.value.idleStation).toBe(0)
    expect(r().value).toBe('off')
    r().adjust!(-1)
    expect(settings.value.idleStation).toBe(120)
    settings.value = { ...settings.value, idleStation: 60 }
  })
  it('Appearance has the Visualizer fps, right after the Visualizer', () => {
    const k = sectionRows('appearance').map((r) => r.key)
    expect(k.indexOf('fps')).toBe(k.indexOf('vizDefault') + 1)
    const fps = () => sectionRows('appearance').find((r) => r.key === 'fps')!
    settings.value = { ...settings.value, fps: 30 }
    expect(fps().label).toBe('Visualizer fps')
    fps().adjust!(1)
    expect(settings.value.fps).toBe(60)
    fps().adjust!(1)
    expect(settings.value.fps).toBe(15)
    settings.value = { ...settings.value, fps: 30 }
  })
  it('no Audio section: its rows are gone, and an `audio` id falls back to Appearance', () => {
    expect(SETTINGS_SECTIONS.some((s) => (s.id as string) === 'audio')).toBe(false)
    expect(sectionRows('audio' as never)).toEqual([])
    const all = ['appearance', 'social', 'data', 'about'].flatMap((id) => sectionRows(id as never).map((r) => r.key))
    expect(all).not.toContain('audio:background')
    expect(all).not.toContain('audio:eq')
    expect(normalizeSettingsSection('audio')).toBe('appearance')
    expect(normalizeSettingsSection('network')).toBe('appearance') // Integrations was folded into Appearance
    openSettingsSection('audio')
    expect(settingsSection.value).toBe('appearance')
    openSettingsSection('about')
    expect(settingsSection.value).toBe('about')
    settingsSection.value = 'appearance'
  })
})

describe('Appearance holds the outside-service switches (Integrations folded in)', () => {
  const keys = () => sectionRows('appearance').map((r) => r.key)
  beforeEach(() => {
    networkExpertOpen.value = false
    settings.value = { ...settings.value, socialEnabled: false }
  })
  it('there is no Integrations section any more; an old `network` id shows Appearance', () => {
    expect(SETTINGS_SECTIONS.map((x) => x.id)).not.toContain('network')
    expect(SETTINGS_SECTIONS.map((x) => x.label)).not.toContain('Integrations')
    expect(normalizeSettingsSection('network')).toBe('appearance')
  })
  it('covers and titles sit right before Cover style; count plays and the folded "Don\'t touch" close the section', () => {
    const k = keys()
    expect(k.indexOf('covers')).toBe(k.indexOf('coverStyle') - 2)
    expect(k.indexOf('fetchTitles')).toBe(k.indexOf('coverStyle') - 1)
    expect(k.slice(-2)).toEqual(['countPlays', 'grp:network:advanced'])
    for (const key of ['countPlays', 'covers', 'fetchTitles']) expect(row(key).kind).toBe('toggle')
    expect(row('fetchTitles').label).toBe('Now-playing titles')
    expect(row('fetchTitles').hint).toContain('second')
  })
  it('no duplicates, and nothing about Social mode', () => {
    networkExpertOpen.value = true
    const k = keys()
    networkExpertOpen.value = false
    expect(new Set(k).size).toBe(k.length)
    expect(k).not.toContain('socialEnabled')
    expect(sectionRows('appearance').map((r) => `${r.label} ${r.value ?? ''}`).join('\n')).not.toMatch(/nostr|wtfismyip/i)
  })
  it('the Social section has no "talks to" row and no intro: About Social mode covers them', () => {
    const k = sectionRows('social').map((r) => r.key)
    expect(k).not.toContain('social:talks-to')
    expect(k).not.toContain('social:intro')
    expect(k.indexOf('social:about')).toBeLessThan(k.indexOf('grp:social:advanced'))
  })
  it('the old section names are gone from src', () => {
    const dir = pathJoin(__dirname, '..')
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(pathJoin(d, e.name)) : [pathJoin(d, e.name)]))
    const hits = walk(dir)
      .filter((f) => /\.(tsx?|css)$/.test(f) && !f.endsWith('settingsModel.test.ts'))
      .filter((f) => /Account and social|Network and privacy|Settings → Integrations/.test(readFileSync(f, 'utf8')))
    expect(hits).toEqual([])
  })
  it('"Don\'t touch" is folded shut by default; opened it holds the server choice, custom URL and current server', () => {
    expect(keys()).not.toContain('api:server')
    const adv = row('grp:network:advanced')
    expect(adv.label).toBe("⚠ Don't touch")
    expect(adv.group).toBe('danger')
    expect(adv.tone).toBe('warn')
    expect(adv.value).toBe("▸ only if you know what you're doing")
    adv.activate!()
    expect(networkExpertOpen.value).toBe(true)
    expect(keys().slice(-5)).toEqual(['countPlays', 'grp:network:advanced', 'api:server', 'api:custom', 'api:current'])
    networkExpertOpen.value = false
  })
})

describe('Radio Browser API server rows', () => {
  beforeEach(() => {
    localStorage.clear()
    networkExpertOpen.value = true
    setApiServer(AUTO_CHOICE)
    apiServerList.value = ['a.api.radio-browser.info', 'b.api.radio-browser.info']
    apiLastRequest.value = null
    status.value = null
  })

  it('the picker steps auto -> mirrors -> auto', () => {
    expect(row('api:server').value).toBe('auto')
    row('api:server').adjust!(1)
    expect(apiServer.value).toEqual({ mode: 'pick', host: 'a.api.radio-browser.info' })
    expect(row('api:server').value).toBe('a.api.radio-browser.info')
    row('api:server').adjust!(1)
    row('api:server').adjust!(1)
    expect(apiServer.value).toEqual(AUTO_CHOICE)
  })

  it('a custom https URL is applied; http is refused', () => {
    row('api:custom').text!.commit('http://nope.example')
    expect(apiServer.value).toEqual(AUTO_CHOICE)
    expect(status.value?.level).toBe('error')
    row('api:custom').text!.commit('https://mirror.example')
    expect(apiServer.value).toEqual({ mode: 'custom', host: 'mirror.example' })
    expect(row('api:server').value).toBe('custom')
    expect(row('api:custom').text!.value).toBe('mirror.example')
    row('api:custom').text!.commit('')
    expect(apiServer.value).toEqual(AUTO_CHOICE)
  })

  it('the API server line shows the host and the last latency', () => {
    expect(row('api:current').value).toBe('no request yet')
    apiLastRequest.value = { host: 'de1.api.radio-browser.info', ms: 142 }
    expect(row('api:current').value).toBe('de1.api.radio-browser.info · 142 ms')
    networkExpertOpen.value = false
  })
})

describe('Country flag row', () => {
  const rowC = () => sectionRows('social').find((r) => r.key === 'listenerCountry')!
  beforeEach(() => {
    settings.value = { ...settings.value, listenerCountry: 'auto', socialEnabled: true }
    countryPicker.value = false
  })
  afterEach(() => {
    settings.value = { ...settings.value, socialEnabled: false }
  })
  it('with Social mode off it shows 🏴‍☠️, not the detected flag: nothing is shared yet', () => {
    settings.value = { ...settings.value, socialEnabled: false }
    expect(rowC().value).toBe('🏴‍☠️ auto')
    settings.value = { ...settings.value, listenerCountry: 'JP' }
    expect(rowC().value).toBe('🏴‍☠️ JP')
    settings.value = { ...settings.value, listenerCountry: 'off' }
    expect(rowC().value).toBe('🏴‍☠️ off · not shared')
  })
  it('is in Social and defaults to auto, showing what auto found', () => {
    expect(rowC().label).toBe('Country flag')
    expect(settings.value.listenerCountry).toBe('auto')
    expect(rowC().value).toMatch(/^auto \((\p{RI}\p{RI} [A-Z]{2}|🏴‍☠️ none found)\)$/u)
  })
  it('h/l toggles auto and off', () => {
    rowC().adjust!(1)
    expect(settings.value.listenerCountry).toBe('off')
    expect(rowC().value).toBe('🏴‍☠️ off · not shared')
    rowC().adjust!(-1)
    expect(settings.value.listenerCountry).toBe('auto')
  })
  it('a picked country shows its flag and name; from a pick, h/l goes to auto', () => {
    settings.value = { ...settings.value, listenerCountry: 'JP' }
    expect(rowC().value).toBe('🇯🇵 JP · Japan')
    rowC().adjust!(1)
    expect(settings.value.listenerCountry).toBe('auto')
  })
  it('Enter opens the country picker', () => {
    rowC().activate!()
    expect(countryPicker.value).toBe(true)
  })
})

describe('Social rows', () => {
  it('show the Persona, name, flag, Social mode, relays and mutes, and nothing about wallets, ENS or room filters', () => {
    account.value = { pubkey: '4abf' + 'c'.repeat(60), label: 'GlitchRonin' }
    mutes.value = ['d'.repeat(64)]
    socialExpertOpen.value = true
    const rows = sectionRows('social')
    socialExpertOpen.value = false
    const keys = rows.map((r) => r.key)
    expect(keys).toEqual(expect.arrayContaining(['socialEnabled', 'account', 'account:new', 'nick', 'listenerCountry', 'relay:add', `mute:${'d'.repeat(64)}`]))
    const acc = rows.find((r) => r.key === 'account')!
    expect(acc.value).toBe('You are GlitchRonin #4abfcc')
    expect(acc.persona).toMatchObject({ pubkey: '4abf' + 'c'.repeat(60), label: 'GlitchRonin' })
    const text = JSON.stringify(rows.map((r) => [r.key, r.label, r.value, r.hint]))
    expect(text).not.toMatch(/wallet|guest|\bens\b|moderator|room filter|roomFilter/i)
    mutes.value = []
  })
  it('Appearance has no ENS row or switch', () => {
    const rows = sectionRows('appearance')
    expect(rows.some((r) => /ens/i.test(r.key) || /\bENS\b/.test(r.label))).toBe(false)
  })
})

describe('No chat panels switch', () => {
  it('Social has no socialPanels row: the Station Room follows Social mode', () => {
    expect(sectionRows('social').map((r) => r.key)).not.toContain('socialPanels')
  })
})

describe("Social: Your profile, then the folded \"Don't touch\" part", () => {
  const keys = () => sectionRows('social').map((r) => r.key)
  it('Your profile (name, New Persona, flag, switches, About) comes first; only the relays sit under the danger heading, when it is open', () => {
    socialExpertOpen.value = true
    const k = keys()
    const adv = k.indexOf('grp:social:advanced')
    expect(k[0]).toBe('grp:social:you')
    expect(adv).toBeGreaterThan(0)
    for (const key of ['socialEnabled', 'account', 'nick', 'account:new', 'listenerCountry', 'countryLookup', 'chatNotify', 'social:about']) {
      expect(k.indexOf(key), key).toBeGreaterThan(0)
      expect(k.indexOf(key), key).toBeLessThan(adv)
    }
    for (const key of ['relay:0', 'relay:add', 'relay:reset']) expect(k.indexOf(key), key).toBeGreaterThan(adv)
    expect(k.indexOf('account:new'), 'New Persona is not under Don\'t touch').toBeLessThan(adv)
    expect(k.indexOf('account')).toBeLessThan(k.indexOf('nick'))
    expect(k.indexOf('nick')).toBeLessThan(k.indexOf('listenerCountry'))
    expect(k.indexOf('account:new')).toBe(k.indexOf('nick') + 1)
    socialExpertOpen.value = false
  })
  it('the "Don\'t touch" part is folded shut by default: no relays until opened; New Persona stays in view', () => {
    socialExpertOpen.value = false
    const k = keys()
    expect(k[k.length - 1]).toBe('grp:social:advanced')
    for (const key of ['relay:0', 'relay:add', 'relay:reset']) expect(k).not.toContain(key)
    expect(k).toContain('account:new')
    const adv = sectionRows('social').find((r) => r.key === 'grp:social:advanced')!
    adv.activate!()
    expect(socialExpertOpen.value).toBe(true)
    expect(keys()).toContain('relay:0')
    socialExpertOpen.value = false
  })
  it('the headings: Your profile (safe) and the warn-coloured "Don\'t touch" (danger)', () => {
    const rows = sectionRows('social')
    const you = rows.find((r) => r.key === 'grp:social:you')!
    const adv = rows.find((r) => r.key === 'grp:social:advanced')!
    expect(you.label).toBe('Your profile')
    expect(you.group).toBe('safe')
    expect(adv.label).toBe("⚠ Don't touch")
    expect(adv.value).toBe("▸ only if you know what you're doing")
    expect(adv.tone).toBe('warn')
    expect(adv.group).toBe('danger')
  })
})

describe('Settings are only settings (DRY pass)', () => {
  // info rows that are allowed: group headings, the live Persona, the live storage status, the last backup, the About page text
  const ALLOWED_INFO = new Set(['grp:social:you', 'account', 'storage', 'backup:last', 'about:text'])
  const reset = () => {
    networkExpertOpen.value = false
    socialExpertOpen.value = false
    mutes.value = []
    account.value = { pubkey: '4abf' + 'c'.repeat(60), label: 'GlitchRonin' }
    settings.value = { ...DEFAULT_SETTINGS, chatNotify: false }
    storagePersisted.value = true
    installPrompt.value = null
  }
  beforeEach(reset)

  it('the exact keys per section (defaults, folded, no mutes, storage permanent)', () => {
    const keys = (id: Parameters<typeof sectionRows>[0]) => sectionRows(id).map((r) => r.key)
    expect(keys('appearance').slice(-2)).toEqual(['countPlays', 'grp:network:advanced'])
    expect(keys('social')).toEqual([
      'grp:social:you',
      'socialEnabled',
      'account',
      'nick',
      'account:new',
      'listenerCountry',
      'countryLookup',
      'chatNotify',
      'social:about',
      'grp:social:advanced',
    ])
    expect(keys('data')).toEqual(['export:json', 'export:m3u', 'export:link', 'export:qr', 'import', 'backup:last', 'backupReminder', 'trackLog', 'trackLogDays', 'keepLiked', 'songlog:clear', 'recentOn', 'recentDays', 'recent:clear', 'storage', 'erase:all'])
    expect(keys('about')).toEqual(['about:text', 'about:build', 'about:install', 'about'])
    expect(keys('appearance').filter((k) => !k.startsWith('theme:'))).toEqual(['covers', 'fetchTitles', 'coverStyle', 'vizDefault', 'fps', 'idleStation', 'wall:source', 'wall:dim', 'coverShows', 'countPlays', 'grp:network:advanced'])
  })

  it('no info-only row except the allowed live ones', () => {
    socialExpertOpen.value = true
    networkExpertOpen.value = true
    mutes.value = ['d'.repeat(64)]
    for (const id of ['appearance', 'social', 'data', 'about'] as const) {
      const info = sectionRows(id).filter((r) => r.kind === 'info').map((r) => r.key)
      for (const k of info) expect(ALLOWED_INFO.has(k), `${id}: '${k}' is an info-only row`).toBe(true)
    }
  })

  it('no hint is longer than 9 words, except the notification, install and Radio Browser server explanations', () => {
    socialExpertOpen.value = true
    networkExpertOpen.value = true
    settings.value = { ...settings.value, chatNotify: true }
    for (const id of ['appearance', 'social', 'data', 'about'] as const) {
      for (const r of sectionRows(id)) {
        if (!r.hint || r.key === 'about:install') continue
        expect(r.hint.split(/\s+/).length, `${r.key}: ${r.hint}`).toBeLessThanOrEqual(9)
      }
    }
  })

  it('freshPersona has no row, and the Social text repeats nothing the readme says', () => {
    socialExpertOpen.value = true
    const rows = sectionRows('social')
    expect(rows.map((r) => r.key)).not.toContain('freshPersona')
    const text = rows.map((r) => `${r.label} ${r.value ?? ''} ${r.hint ?? ''}`).join('\n')
    expect(text).not.toMatch(/fresh persona|same on every screen|publishes the Station|talks to|Optional, anonymous/i)
  })

  it('an old stored freshPersona value is dropped on load and adds no row', () => {
    const loaded = sanitizeSettings({ freshPersona: true, socialEnabled: false }, { keepUnknown: true })
    expect(loaded).not.toHaveProperty('freshPersona')
    settings.value = loaded
    expect(sectionRows('social').map((r) => r.key)).not.toContain('freshPersona')
  })

  it('New Persona sits right after Change name in Your profile, also with "Don\'t touch" open, and not under it', () => {
    for (const open of [false, true]) {
      socialExpertOpen.value = open
      const k = sectionRows('social').map((r) => r.key)
      expect(k.indexOf('account:new')).toBe(k.indexOf('nick') + 1)
      expect(k.indexOf('account:new')).toBeLessThan(k.indexOf('grp:social:advanced'))
    }
    const np = sectionRows('social').find((r) => r.key === 'account:new')!
    expect(np.label).toBe('New Persona')
    expect(np.value).toBe('start over')
    expect(typeof np.activate).toBe('function')
  })

  it('the Persona row is the avatar, name, tag and flag: no explanation line', () => {
    const acc = sectionRows('social').find((r) => r.key === 'account')!
    expect(acc.hint).toBeUndefined()
    expect(acc.value).toBe('You are GlitchRonin #4abfcc')
    expect(sectionRows('social').find((r) => r.key === 'socialEnabled')!.hint).toBeUndefined()
  })

  it('the Persona flag is the pirate flag when the country is off or none is found, and the real one for a picked country', () => {
    const flag = () => sectionRows('social').find((r) => r.key === 'account')!.persona!.flag
    settings.value = { ...settings.value, listenerCountry: 'off', socialEnabled: true }
    expect(flag()).toBe('🏴‍☠️')
    settings.value = { ...settings.value, listenerCountry: 'JP' }
    expect(flag()).toBe('🇯🇵')
    settings.value = { ...settings.value, socialEnabled: false } // Social mode off: nothing shared, so 🏴‍☠️ even for a pick
    expect(flag()).toBe('🏴‍☠️')
  })
})
