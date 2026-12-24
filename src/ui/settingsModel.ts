// Rows of the Settings sections that are plain lists, built from the store each render. Spec §16.
import {
  DEFAULT_RELAYS,
  account,
  disclaimerOpen,
  history,
  lastBackupAt,
  installPrompt,
  mutes,
  setStatus,
  settings,
} from '../core/store'
import type { CoverStyle, Palette, Settings } from '../core/types'
import { apiLastRequest, apiServer, apiServerList, pickerLabel, pingApiServer, setApiServer, setCustomApiServer, stepApiChoice } from '../api'
import { openExport, openImport } from '../data'
import { personaTag } from '../social/persona'
import { validRelayUrl } from '../core/sanitize'
import { onSharedGateway } from '../core/origin'
import { countryLabel, countryPicker, myCountry, requestNewPersona, setListenerCountry, setNick, setSocialEnabled, socialBlockedReason, unmutePubkey, validCc } from '../social'
import { displayFlag } from '../core/flags'
import { THEMES, THEME_IDS, setTheme, stepTheme, themeName } from './themes'
import { setVizDefault } from '../viz'
import { VIZ_IDS } from '../viz/modes'
import { chatNotifyValue, notifyPermission, setChatNotify } from './chatNotify'
import { aboutSocialOpen, dataDangerOpen, networkExpertOpen, socialExpertOpen, type SettingsSectionId } from './state'
import { shortKey } from './format'
import { formatBytes, storagePersisted, storageUsage } from '../core/durability'
import { buildLabel } from '../core/build'
import { copyBuild } from './actions'
import { wallpaperSettingRows } from './wallpaper'
import { refreshSearch } from '../search'
import { INSTALL_IOS_TEXT, INSTALL_TEXT, currentInstallMode, promptInstall } from './install'
import { confirmClearSongLog, songLog } from '../library'
import { confirmEraseEverything } from '../data/erase'
import { confirmClearRecent } from '../library/recent'
import { shell } from '../core/shell'
import { touch as touchUi } from './mobile'
export type RowKind = 'toggle' | 'choice' | 'radio' | 'action' | 'text' | 'info'

export interface SettingsRow {
  key: string
  section: SettingsSectionId
  label: string
  kind: RowKind
  value?: string
  tone?: 'muted' | 'accent' | 'accent2' | 'warn' | 'error'
  /** Radio rows: this one is the current choice. */
  active?: boolean
  swatch?: Palette
  hint?: string
  /** h / l */
  adjust?: (dir: 1 | -1) => void
  /** Enter or click */
  activate?: () => void
  /** x or d on removable rows */
  remove?: () => void
  /** Rendered as a real link (mouse, assistive tech); Enter opens it in a new tab. */
  href?: string
  text?: { value: string; placeholder?: string; commit: (v: string) => void }
  /** The Account row: shows the big persona avatar and "You are <name> #tag" and the flag (the pirate flag when no country). */
  persona?: { pubkey: string; label: string; flag?: string }
  /** A group heading: drawn as a separator; `danger` in the warn colour (the "don't touch" part). */
  group?: 'safe' | 'danger'
  /** An expandable row: the Social mode readme shows under it while `open`. */
  body?: 'socialReadme' | 'about' | 'searchGuide'
  open?: boolean
  /** A row of several named links, drawn in place of the value: plain strings and `{ text, href }` links, in order. */
  parts?: (string | { text: string; href: string })[]
}

const patch = (p: Partial<Settings>) => (settings.value = { ...settings.value, ...p })

export function stepChoice<T>(values: readonly T[], cur: T, dir: 1 | -1): T {
  const i = values.indexOf(cur)
  return values[(i + dir + values.length) % values.length]
}

/** `wss://`, or `ws://` for this machine only: a plain relay would send events and the IP address in clear. */
export const validRelay = validRelayUrl

const onOff = (b: boolean) => (b ? 'on' : 'off')

function toggle(section: SettingsSectionId, key: keyof Settings & string, label: string, hint?: string): SettingsRow {
  const cur = settings.value[key] as boolean
  const flip = () => patch({ [key]: !settings.value[key] } as Partial<Settings>)
  return { key, section, label, kind: 'toggle', value: onOff(cur), tone: cur ? 'accent2' : 'muted', hint, adjust: flip, activate: flip }
}

function choice<T extends string | number>(
  section: SettingsSectionId,
  key: keyof Settings & string,
  label: string,
  values: readonly T[],
  hint?: string,
): SettingsRow {
  const cur = settings.value[key] as unknown as T
  const step = (d: 1 | -1) => patch({ [key]: stepChoice(values, cur, d) } as Partial<Settings>)
  return { key, section, label, kind: 'choice', value: String(cur), tone: 'accent', hint, adjust: step, activate: () => step(1) }
}

function socialRow(section: SettingsSectionId): SettingsRow {
  const s = settings.value
  const flip = () => void setSocialEnabled(!settings.value.socialEnabled)
  const blocked = socialBlockedReason()
  if (blocked) {
    return { key: 'socialEnabled', section, label: 'Social mode', kind: 'info', value: 'unavailable here', tone: 'warn', hint: blocked }
  }
  return {
    key: 'socialEnabled',
    section,
    label: 'Social mode',
    kind: 'toggle',
    value: onOff(s.socialEnabled),
    tone: s.socialEnabled ? 'accent2' : 'muted',
    adjust: flip,
    activate: flip,
  }
}

/** "Chat notifications": the value shows the permission state too (`blocked` when the browser says no). */
function chatNotifyRow(section: SettingsSectionId): SettingsRow {
  const value = chatNotifyValue()
  const flip = () => void setChatNotify(!settings.value.chatNotify)
  return {
    key: 'chatNotify',
    section,
    label: 'Chat notifications',
    kind: 'toggle',
    value,
    tone: value === 'on' ? 'accent2' : value === 'blocked' ? 'warn' : 'muted',
    hint:
      notifyPermission.value === 'unsupported'
        ? 'this browser has no notifications'
        : value === 'blocked'
          ? 'blocked: allow them in site settings'
          : 'new Station Room messages, while this tab is in the background',
    adjust: flip,
    activate: flip,
  }
}

/**
 * The outside-service switches live in Appearance (user, 2026-12-10: Integrations was folded into it): covers and titles
 * next to Cover style, count plays and the folded Radio Browser server choice at the end. Who the browser talks to is in
 * About and the Social readme.
 */
function coverTitleRows(): SettingsRow[] {
  return [
    toggle('appearance', 'covers', 'Album covers', 'looks up each new track online'),
    toggle('appearance', 'fetchTitles', 'Now-playing titles', 'uses a second stream connection'),
  ]
}

/** The Radio Browser API server, folded under "Don't touch": auto, a mirror from /json/servers, or a custom https URL; the one in use and a test. */
function apiServerRows(): SettingsRow[] {
  const section: SettingsSectionId = 'appearance'
  const choice = apiServer.value
  const found = apiServerList.value
  const step = (d: 1 | -1) => setApiServer(stepApiChoice(apiServer.peek(), apiServerList.peek(), d))
  const last = apiLastRequest.value
  const open = networkExpertOpen.value
  const rows: SettingsRow[] = [
    {
      key: 'grp:network:advanced',
      section,
      label: "⚠ Don't touch",
      kind: 'action',
      value: open ? '▾ hide' : "▸ only if you know what you're doing",
      tone: 'warn',
      group: 'danger',
      activate: () => (networkExpertOpen.value = !networkExpertOpen.peek()),
    },
  ]
  if (!open) return rows
  rows.push(
    {
      key: 'api:server',
      section,
      label: 'Radio Browser server',
      kind: 'choice',
      value: pickerLabel(choice),
      tone: 'accent',
      hint: found.length ? `auto picks a mirror · ${found.length} listed` : 'auto picks a mirror and fails over',
      adjust: step,
      activate: () => step(1),
    },
    {
      key: 'api:custom',
      section,
      label: 'Custom API URL',
      kind: 'text',
      hint: 'your own https mirror · empty means auto',
      text: {
        value: choice.mode === 'custom' ? choice.host : '',
        placeholder: 'https://my-mirror.example',
        commit: (v) => {
          if (setCustomApiServer(v)) setStatus(v.trim() ? 'API server set. It applies to the next request' : 'API server: auto', 'ok')
          else setStatus(`'${v.trim()}' is not an https URL`, 'error')
        },
      },
    },
    {
      key: 'api:current',
      section,
      label: 'API server in use',
      kind: 'action',
      value: last ? `${last.host} · ${last.ms} ms` : choice.mode === 'custom' ? `${choice.host} · no request yet` : 'no request yet',
      tone: last ? 'accent2' : 'muted',
      hint: 'Enter tests it',
      activate: () => {
        setStatus('testing the API server…')
        void pingApiServer().then((ms) => setStatus(ms == null ? 'the API server did not answer' : `API server answered in ${ms} ms`, ms == null ? 'warn' : 'ok'))
      },
    },
  )
  return rows
}

export const IDLE_STATION_VALUES = [0, 30, 60, 120] as const

/** The label of an idle-to-Station delay: `off`, `30 s`, `60 s`, `2 min`. */
export function idleLabel(sec: number): string {
  return sec === 0 ? 'off' : sec === 120 ? '2 min' : `${sec} s`
}

/** Settings → Appearance: the saved Visualizer. v/V and the Station page browse without saving; the ★ saves. */
function vizDefaultRow(): SettingsRow {
  const cur = settings.value.vizDefault
  const step = (d: 1 | -1) => setVizDefault(stepChoice(VIZ_IDS, cur, d))
  return {
    key: 'vizDefault',
    section: 'appearance',
    label: 'Visualizer',
    kind: 'choice',
    value: cur,
    tone: 'accent',
    hint: 'v browses, ★ saves',
    adjust: step,
    activate: () => step(1),
  }
}

function idleStationRow(): SettingsRow {
  const cur = settings.value.idleStation
  const step = (d: 1 | -1) => patch({ idleStation: stepChoice(IDLE_STATION_VALUES, cur, d) })
  return {
    key: 'idleStation',
    section: 'appearance',
    label: 'Show Now playing when idle',
    hint: 'opens what plays after a while with no input',
    kind: 'choice',
    value: idleLabel(cur),
    tone: cur === 0 ? 'muted' : 'accent',
    adjust: step,
    activate: () => step(1),
  }
}

/** Settings → Data: the last backup and the backup reminder. */
function backupRows(): SettingsRow[] {
  const last = lastBackupAt.value
  return [
    { key: 'backup:last', section: 'data', label: 'Last backup', kind: 'info', value: last ? new Date(last).toISOString().slice(0, 10) : 'never', tone: last ? 'accent2' : 'muted' },
    toggle('data', 'backupReminder', 'Backup reminder', '10+ Favorites and no backup for 30 days'),
  ]
}

/**
 * Settings → Data: how much this device holds (in a browser, also that the browser may clear it). The danger zone follows.
 */
function storageRows(): SettingsRow[] {
  const used = storageUsage.value
  const mayClear = !shell && storagePersisted.value === false
  const parts = [used ? `${formatBytes(used.usage)} used` : 'unknown', mayClear ? 'the browser may clear it' : ''].filter(Boolean)
  return [
    { key: 'storage', section: 'data', label: 'Storage', kind: 'info', value: parts.join(' · '), tone: mayClear ? 'warn' : 'muted' },
  ]
}

/**
 * Settings → Data, at the very end: what deletes, folded shut as the "⚠ Danger zone" (user, 2026-12-19). Each asks first.
 */
function dangerRows(): SettingsRow[] {
  const open = dataDangerOpen.value
  const rows: SettingsRow[] = [
    {
      key: 'grp:data:danger',
      section: 'data',
      label: '⚠ Danger zone',
      kind: 'action',
      value: open ? '▾ hide' : '▸ clear and erase',
      tone: 'warn',
      group: 'danger',
      activate: () => (dataDangerOpen.value = !dataDangerOpen.peek()),
    },
  ]
  if (!open) return rows
  const songs = songLog.value.length
  const recent = history.value.length
  rows.push(
    {
      key: 'songlog:clear',
      section: 'data',
      label: '[ clear song log ]',
      kind: 'action',
      value: songs ? `${songs} songs` : 'empty',
      tone: 'muted',
      activate: () => void confirmClearSongLog().then((ok) => ok && setStatus('song log cleared', 'ok')),
    },
    {
      key: 'recent:clear',
      section: 'data',
      label: '[ clear Recent ]',
      kind: 'action',
      value: recent ? `${recent} Stations` : 'empty',
      tone: 'muted',
      activate: () => void confirmClearRecent().then((ok) => ok && setStatus('Recent cleared', 'ok')),
    },
    {
      key: 'erase:all',
      section: 'data',
      label: '[ erase everything ]',
      kind: 'action',
      tone: 'warn',
      hint: 'start fresh, as someone new',
      activate: () => void confirmEraseEverything(),
    },
  )
  return rows
}

export const RECENT_DAYS = [7, 30, 90, 0] as const

/** Settings → Data: Recent Stations (on by default) and, while on, how long a Station stays after it last played. */
function recentRows(): SettingsRow[] {
  const s = settings.value
  const rows: SettingsRow[] = [toggle('data', 'recentOn', 'Recent Stations', 'remembers what you played; off forgets it')]
  if (s.recentOn) {
    const step = (d: 1 | -1) => patch({ recentDays: stepChoice(RECENT_DAYS, settings.value.recentDays, d) })
    rows.push({ key: 'recentDays', section: 'data', label: 'Keep recent for', kind: 'choice', value: keepLabel(s.recentDays), tone: 'accent', adjust: step, activate: () => step(1) })
  }
  return rows
}

export const TRACK_LOG_DAYS = [1, 7, 30, 90, 0] as const

/** The label of a Song log keep time: `24 hours`, `7 days` … `forever`. */
export function keepLabel(days: number): string {
  return days === 0 ? 'forever' : days === 1 ? '24 hours' : `${days} days`
}

/** Settings → Data: the Song log switch, how long it keeps songs and whether liked ones stay (while on), and a clear that asks first. Off keeps the log. */
function songLogRows(): SettingsRow[] {
  const s = settings.value
  const rows: SettingsRow[] = [toggle('data', 'trackLog', 'Song log', 'keeps the songs you hear, on this device')]
  if (s.trackLog) {
    const step = (d: 1 | -1) => patch({ trackLogDays: stepChoice(TRACK_LOG_DAYS, settings.value.trackLogDays, d) })
    rows.push({ key: 'trackLogDays', section: 'data', label: 'Keep songs for', kind: 'choice', value: keepLabel(s.trackLogDays), tone: 'accent', adjust: step, activate: () => step(1) })
    // Forever keeps every song: then there is nothing for this switch to do.
    if (s.trackLogDays > 0) rows.push(toggle('data', 'keepLiked', 'Keep liked songs', 'liked songs stay past that time'))
  }
  return rows
}

/**
 * Settings → Social, in two groups: "Your profile" is what a Listener changes (the switch, Persona, name, New Persona, flag,
 * notifications, mutes); "Don't touch" is the technical part (Nostr relays), folded shut. The Account key itself is exported
 * with the backup in Data, so it has no row here. What Social mode shares and talks to is in "About Social mode".
 */
function socialRows(s: Settings, acc: typeof account.value): SettingsRow[] {
  const section: SettingsSectionId = 'social'
  const shared = onSharedGateway()
  const flagCc = !s.socialEnabled || s.listenerCountry === 'off' ? null : s.listenerCountry === 'auto' ? myCountry.value : validCc(s.listenerCountry)
  const rows: SettingsRow[] = [
    { key: 'grp:social:you', section, label: 'Your profile', kind: 'info', tone: 'accent', group: 'safe' },
    socialRow(section),
    {
      key: 'account',
      section,
      label: 'Persona',
      kind: 'info',
      value: acc ? `You are ${acc.label} #${personaTag(acc.pubkey)}` : shared ? 'no Account on a shared gateway path' : 'no Account yet',
      persona: acc ? { pubkey: acc.pubkey, label: acc.label, flag: displayFlag(flagCc) } : undefined,
    },
    {
      key: 'nick',
      section,
      label: 'Change name',
      kind: 'text',
      text: { value: acc?.nick ?? '', placeholder: 'change name (a nickname)', commit: (v) => (setNick(v.trim().slice(0, 24)), setStatus('nickname saved', 'ok')) },
    },
  ]
  if (!shared) {
    rows.push({
      key: 'account:new',
      section,
      label: 'New Persona',
      kind: 'action',
      value: 'start over',
      tone: 'warn',
      hint: 'a new name, avatar and key · asks first',
      activate: () => void requestNewPersona(),
    })
  }
  rows.push(
    {
      key: 'listenerCountry',
      section,
      label: 'Country flag',
      kind: 'choice',
      value: countryLabel(s, myCountry.value, s.socialEnabled),
      tone: s.listenerCountry === 'off' ? 'muted' : 'accent',
      hint: 'h/l: auto or off · Enter picks a country',
      adjust: () => setListenerCountry(settings.value.listenerCountry === 'auto' ? 'off' : 'auto'),
      activate: () => void (countryPicker.value = true),
    },
    toggle(section, 'countryLookup', 'Country from IP', 'asks wtfismyip.com, which sees your IP'),
    chatNotifyRow(section),
  )
  // What to be told about, once notifications are allowed (user, 2026-12-24): mentions on, every message and joins off.
  if (s.chatNotify) {
    rows.push(toggle(section, 'notifyMentions', 'Notify: you are mentioned', '@yourname in your Station Room'))
    rows.push(toggle(section, 'notifyMessages', 'Notify: any message', 'every new message in your Station Room'))
    rows.push(toggle(section, 'notifyJoins', 'Notify: someone joins', 'someone starts playing your Station'))
    rows.push(toggle(section, 'chatSound', 'Notification sound'))
  }
  for (const pk of mutes.value) {
    rows.push({
      key: `mute:${pk}`,
      section,
      label: 'Muted',
      kind: 'action',
      value: `${shortKey(pk)}  [unmute]`,
      activate: () => unmutePubkey(pk),
      remove: () => unmutePubkey(pk),
    })
  }
  rows.push({
    key: 'social:about',
    section,
    label: 'About Social mode',
    kind: 'action',
    value: aboutSocialOpen.value ? '▾ hide' : '▸ read',
    tone: 'accent',
    body: 'socialReadme',
    open: aboutSocialOpen.value,
    activate: () => (aboutSocialOpen.value = !aboutSocialOpen.peek()),
  })

  // The "don't touch" part: folded shut by default, so most Listeners never see relays.
  const expert = socialExpertOpen.value
  rows.push({
    key: 'grp:social:advanced',
    section,
    label: "⚠ Don't touch",
    kind: 'action',
    value: expert ? '▾ hide' : "▸ only if you know what you're doing",
    tone: 'warn',
    group: 'danger',
    activate: () => (socialExpertOpen.value = !socialExpertOpen.peek()),
  })
  const expertFrom = rows.length
  s.relays.forEach((r, i) => {
    rows.push({
      key: `relay:${i}`,
      section,
      label: `Relay ${i + 1}`,
      kind: 'text',
      text: {
        value: r,
        commit: (v) => {
          const t = v.trim()
          if (t && !validRelay(t)) return setStatus(`'${t}' is not a wss:// URL (ws:// only for localhost)`, 'error')
          const next = [...settings.value.relays]
          if (t) next[i] = t
          else next.splice(i, 1)
          patch({ relays: next })
        },
      },
      remove: () => patch({ relays: settings.value.relays.filter((_, j) => j !== i) }),
    })
  })
  rows.push({
    key: 'relay:add',
    section,
    label: 'Add relay',
    kind: 'text',
    text: {
      value: '',
      placeholder: 'wss://…',
      commit: (v) => {
        const t = v.trim()
        if (!t) return
        if (!validRelay(t)) return setStatus(`'${t}' is not a wss:// URL (ws:// only for localhost)`, 'error')
        if (settings.value.relays.includes(t)) return setStatus('relay already listed', 'warn')
        patch({ relays: [...settings.value.relays, t] })
      },
    },
  })
  rows.push({
    key: 'relay:reset',
    section,
    label: 'Relays',
    kind: 'action',
    value: 'reset to defaults',
    activate: () => (patch({ relays: [...DEFAULT_RELAYS] }), setStatus('relays reset', 'ok')),
  })
  if (!expert) rows.length = expertFrom
  return rows
}

export function buildRows(): SettingsRow[] {
  const s = settings.value
  const acc = account.value
  const rows: SettingsRow[] = []

  for (const id of THEME_IDS) {
    rows.push({
      key: `theme:${id}`,
      section: 'appearance',
      label: themeName(id),
      kind: 'radio',
      active: s.theme === id,
      swatch: THEMES[id],
      adjust: (d) => setTheme(stepTheme(s.theme, d)),
      activate: () => setTheme(id),
    })
  }

  rows.push(...coverTitleRows())

  {
    const styles: readonly CoverStyle[] = ['pixel', 'image']
    const step = (d: 1 | -1) => patch({ coverStyle: stepChoice(styles, s.coverStyle, d) })
    rows.push({
      key: 'coverStyle',
      section: 'appearance',
      label: 'Cover style',
      kind: 'choice',
      value: s.coverStyle === 'image' ? 'real image' : 'pixel art',
      tone: 'accent',
      adjust: step,
      activate: () => step(1),
    })
  }
  rows.push(vizDefaultRow())
  rows.push(choice('appearance', 'fps', 'Visualizer fps', [15, 30, 60] as const, 'lower saves battery'))
  rows.push(idleStationRow())
  rows.push(...wallpaperSettingRows('appearance'))
  {
    const sides = ['song', 'logo'] as const
    const step = (d: 1 | -1) => patch({ coverShows: stepChoice(sides, s.coverShows, d) })
    rows.push({
      key: 'coverShows',
      section: 'appearance',
      label: 'Cover shows',
      kind: 'choice',
      value: s.coverShows === 'logo' ? 'Station logo' : "the song's cover",
      tone: 'accent',
      hint: 'a click on the cover flips it',
      adjust: step,
      activate: () => step(1),
    })
  }
  // Mouse only: the row is not shown on a touch layout, where a tap selects (user, 2026-12-19).
  if (!touchUi.value) rows.push(toggle('appearance', 'clickPlays', 'Click plays a Station', 'Discover, with a mouse: one click plays it'))
  {
    const sizes = [250, 500, 1000, 2000] as const
    // The search on screen loads again at the new size.
    const step = (d: 1 | -1) => {
      patch({ pageSize: stepChoice(sizes, settings.peek().pageSize, d) })
      void refreshSearch()
    }
    rows.push({ key: 'pageSize', section: 'appearance', label: 'Stations per page', kind: 'choice', value: String(s.pageSize), tone: 'accent', hint: 'loaded at a time; more as you scroll', adjust: step, activate: () => step(1) })
  }
  rows.push(toggle('appearance', 'countPlays', 'Count plays at Radio Browser', 'anonymous, once a day per Station'))
  rows.push(...apiServerRows())

  rows.push(...socialRows(s, acc))

  rows.push({ key: 'export:json', section: 'data', label: 'Export JSON backup', kind: 'action', activate: () => openExport('json') })
  rows.push({ key: 'export:m3u', section: 'data', label: 'Export Favorites as M3U', kind: 'action', activate: () => openExport('m3u') })
  rows.push({ key: 'export:link', section: 'data', label: 'Copy share link', kind: 'action', activate: () => openExport('link') })
  rows.push({ key: 'export:qr', section: 'data', label: 'Show QR code', kind: 'action', activate: () => openExport('qr') })
  rows.push({ key: 'import', section: 'data', label: 'Import a backup', kind: 'action', hint: 'or drop a file anywhere', activate: () => openImport() })
  rows.push(...backupRows())
  rows.push(...songLogRows())
  rows.push(...recentRows())
  rows.push(...storageRows())
  rows.push(...dangerRows())

  // The search guide: one text page (user, 2026-12-15), opened also from the search box.
  rows.push({ key: 'search:guide', section: 'search', label: 'How to search', kind: 'info', body: 'searchGuide' })

  // About is one short text page (user, 2026-12-10), then the build, the install action and the welcome page.
  rows.push({ key: 'about:text', section: 'about', label: 'MonkaleFM', kind: 'info', body: 'about' })
  rows.push({
    key: 'about:build',
    section: 'about',
    label: 'Version',
    kind: 'action',
    value: buildLabel(),
    tone: 'muted',
    hint: 'Enter copies it',
    activate: () => void copyBuild(),
  })
  {
    const mode = (installPrompt.value, currentInstallMode())
    const how = mode === 'ios' ? INSTALL_IOS_TEXT : INSTALL_TEXT
    rows.push({
      key: 'about:install',
      section: 'about',
      label: 'Install as an app',
      kind: 'action',
      value: mode === 'standalone' ? 'installed' : mode === 'prompt' ? '[ install as an app ]' : 'how to',
      tone: mode === 'standalone' ? 'accent2' : 'accent',
      hint: mode === 'standalone' ? undefined : mode === 'ios' ? 'Share → Add to Home Screen' : 'browser menu → Install app',
      activate: () => (mode === 'prompt' ? void promptInstall() : mode === 'standalone' ? undefined : setStatus(how)),
    })
  }
  rows.push({
    key: 'about',
    section: 'about',
    label: 'Welcome page',
    kind: 'action',
    value: '[ show the welcome page again ]',
    activate: () => void (disclaimerOpen.value = true),
  })
  return rows
}

/** Rows of one list section (not `log`, which is a view). */
export function sectionRows(id: SettingsSectionId): SettingsRow[] {
  return buildRows().filter((r) => r.section === id)
}
