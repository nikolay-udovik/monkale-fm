// `:` commands: parsing, alias resolution, completion and execution. Spec §8, §28.
// Keys cover every frequent action; a command exists only when the action needs a value or is rare or risky. No command repeats a key.
import {
  DEFAULT_RELAYS,
  account,
  disclaimerOpen,
  eq,
  eqProfiles,
  helpOpen,
  history,
  installPrompt,
  listeners,
  mutes,
  roomMessages,
  savedSearches,
  setStatus,
  settings,
  status,
} from '../core/store'
import type { ListenerPresence, RoomMessage, ThemeId } from '../core/types'
import { validRelayUrl } from '../core/sanitize'
import { VIZ_IDS, hasViz } from '../viz/modes'
import { setVizDefault } from '../viz'
import { EQ_PRESETS, applyPreset, deleteProfile, exportEqProfiles, findProfile, loadProfile, saveProfile, setEq, setVolume, stop } from '../audio'
import { openExport, openImport } from '../data'
import { mutePubkey, requestNewPersona, setNick, setSocialEnabled, unmutePubkey } from '../social'
import { vote } from '../api'
import { feelLucky, gotoPlace, refreshLive, runSavedSearch, saveCurrentSearch, setDiscoverView, unsaveNamedSearch } from '../discover'
import { THEME_IDS, isThemeId, setTheme } from './themes'
import { splashOpen } from './state'
import { openNowPlaying, gotoTab, openSearchGuide, targetStation } from './actions'
import { setChatNotify } from './chatNotify'
import { parseVolumeArg, volumeText } from '../audio/volume'
import { applyUpdate } from './pwa'
import { isShell } from '../core/shell'

export class CommandError extends Error {}

export interface ParsedCommand {
  /** Lower-cased command word as typed. */
  name: string
  args: string[]
  /** Everything after the command word, trimmed, quotes kept. */
  rest: string
}

type Group = 'Look and sound' | 'Stations and search' | 'Social and Account' | 'Data' | 'App'

export interface CommandDef {
  name: string
  aliases: readonly string[]
  usage: string
  summary: string
  group: Group
  run: (args: string[], cmd: ParsedCommand) => void | Promise<void>
  /** Candidate values for the first argument (tab completion). */
  complete?: () => readonly string[]
  /** Candidates for what follows the first argument (it may hold spaces), given that first argument, lower-cased. */
  complete2?: (first: string) => readonly string[]
}

/** Split a command line into words. Double and single quotes group words. */
export function splitArgs(s: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote = ''
  let any = false
  for (const ch of s) {
    if (quote) {
      if (ch === quote) quote = ''
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      any = true
    } else if (/\s/.test(ch)) {
      if (cur || any) out.push(cur)
      cur = ''
      any = false
    } else cur += ch
  }
  if (cur || any) out.push(cur)
  return out
}

export function parseCommandLine(line: string): ParsedCommand {
  const t = line.trim().replace(/^:+\s*/, '')
  const m = /^(\S+)\s*([\s\S]*)$/.exec(t)
  if (!m) return { name: '', args: [], rest: '' }
  return { name: m[1].toLowerCase(), args: splitArgs(m[2]), rest: m[2].trim() }
}

function needStation(): import('../core/types').Station {
  const st = targetStation()
  if (!st) throw new CommandError('no Station selected or playing')
  return st
}

/** Run `f` now; if nothing else touched the status line by the time `p` settles, show `fallback`. */
function ifSilent(t0: number, text: string, level: 'info' | 'ok' | 'warn' | 'error'): void {
  if (!status.value || status.value.at < t0) setStatus(text, level)
}

const onOff = (v: string | undefined, current: boolean): boolean => {
  if (v == null || v === '' || v === 'toggle') return !current
  if (['on', '1', 'true', 'yes'].includes(v)) return true
  if (['off', '0', 'false', 'no'].includes(v)) return false
  throw new CommandError(`expected on or off, got '${v}'`)
}

/** Resolve a handle (a Persona name, a nickname or a pubkey prefix) to a pubkey from what the Listener has seen. */
export function findPubkey(
  handle: string,
  seen: readonly Pick<ListenerPresence | RoomMessage, 'pubkey' | 'label'>[],
): string | null {
  const h = handle.trim().replace(/^@/, '').toLowerCase()
  if (!h) return null
  if (/^[0-9a-f]{64}$/.test(h)) return h
  const exact = seen.find((s) => s.label.toLowerCase() === h)
  if (exact) return exact.pubkey
  const part = seen.find((s) => s.label.toLowerCase().startsWith(h) || s.pubkey.startsWith(h))
  return part ? part.pubkey : null
}

const ALL_COMMANDS: readonly CommandDef[] = [
  {
    name: 'vol',
    aliases: ['volume'],
    usage: ':vol <0-100|+n|-n>',
    summary: 'set the volume (+ and - keys step it)',
    group: 'Look and sound',
    run: (args) => {
      const a = args[0]
      if (!a) return setStatus(volumeText(settings.value.volume, settings.value.muted))
      const r = parseVolumeArg(a, settings.value.volume)
      if (!r.ok) throw new CommandError(r.error)
      setVolume(r.volume) // unmutes, and says `vol 60%`
    },
  },
  {
    name: 'save',
    aliases: [],
    usage: ':save <name>',
    summary: 'save the current search under a name (a chip on the Search view runs it)',
    group: 'Stations and search',
    run: (_a, cmd) => {
      try {
        setStatus(saveCurrentSearch(cmd.rest), 'ok')
      } catch (e) {
        throw new CommandError(e instanceof Error ? e.message : String(e))
      }
    },
  },
  {
    name: 'saved',
    aliases: [],
    usage: ':saved [name]',
    summary: 'list the saved searches, or run one by name',
    group: 'Stations and search',
    complete: () => savedSearches.value.map((s) => s.name),
    run: (_a, cmd) => {
      gotoTab('discover')
      setDiscoverView('search')
      if (cmd.rest) return runSavedSearch(cmd.rest)
      const list = savedSearches.value
      setStatus(list.length ? `saved: ${list.map((s) => `${s.name} (${s.query})`).join(' · ')}` : 'No saved searches: :save <name> keeps the current one', 'info')
    },
  },
  {
    name: 'unsave',
    aliases: [],
    usage: ':unsave <name>',
    summary: 'remove a saved search',
    group: 'Stations and search',
    complete: () => savedSearches.value.map((s) => s.name),
    run: (_a, cmd) => {
      try {
        setStatus(unsaveNamedSearch(cmd.rest), 'info')
      } catch (e) {
        throw new CommandError(e instanceof Error ? e.message : String(e))
      }
    },
  },
  {
    name: 'lucky',
    aliases: [],
    usage: ':lucky [query]',
    summary: "I'm feeling lucky: play a random music Station with a map location (the optional query narrows it: :lucky jazz)",
    group: 'Stations and search',
    run: (_a, cmd) => {
      gotoTab('discover')
      setDiscoverView('search')
      void feelLucky(cmd.rest)
    },
  },
  {
    name: 'goto',
    aliases: [],
    usage: ':goto <city|lat,lon>',
    summary: 'move the Discover map to a place, without searching',
    group: 'Stations and search',
    run: async (_a, cmd) => {
      if (!cmd.rest) throw new CommandError('usage: :goto <city|lat,lon>')
      gotoTab('discover')
      if (!(await gotoPlace(cmd.rest))) throw new CommandError(`unknown place '${cmd.rest}'`)
    },
  },
  {
    name: 'vote',
    aliases: [],
    usage: ':vote',
    summary: 'vote for the selected (or playing) Station',
    group: 'Stations and search',
    run: async () => {
      const st = needStation()
      const t0 = Date.now()
      const ok = await vote(st.uuid)
      if (ok) setStatus(`voted for ${st.name}`, 'ok')
      else ifSilent(t0, `vote for ${st.name} was not accepted (one vote per Station per day)`, 'warn')
    },
  },
  {
    name: 'clear',
    aliases: [],
    usage: ':clear history',
    summary: 'clear History',
    group: 'Stations and search',
    complete: () => ['history'],
    run: (args) => {
      if (args[0] !== 'history') throw new CommandError('usage: :clear history')
      const n = history.value.length
      history.value = []
      setStatus(`cleared ${n} History entries`, 'ok')
    },
  },
  {
    name: 'theme',
    aliases: [],
    usage: ':theme <name>',
    summary: 'set the Theme by name (t and T step through them)',
    group: 'Look and sound',
    complete: () => THEME_IDS,
    run: (args) => {
      const t = args[0]?.toLowerCase()
      if (!t) return setStatus(`theme ${settings.value.theme} (${THEME_IDS.join(', ')})`)
      if (!isThemeId(t)) throw new CommandError(`unknown Theme '${t}' (${THEME_IDS.join(', ')})`)
      setTheme(t as ThemeId)
      setStatus(`theme ${t}`, 'ok')
    },
  },
  {
    name: 'eq',
    aliases: [],
    usage: ':eq <preset|on|off|save <name>|load <name>|rm <name>>',
    summary: 'open the EQ (in Now playing), apply a preset, switch it on or off, or save, load or delete a custom profile',
    group: 'Look and sound',
    complete: () => ['on', 'off', 'save', 'load', 'rm', ...Object.keys(EQ_PRESETS)],
    complete2: (first) => (first === 'load' || first === 'rm' ? eqProfiles.value.map((p) => p.name) : first === 'save' ? eqProfiles.value.map((p) => p.name) : []),
    run: (args, cmd) => {
      const a = args[0]?.toLowerCase()
      if (!a) {
        openNowPlaying()
        return setStatus('the EQ lives in Now playing')
      }
      if (a === 'on' || a === 'off') {
        setEq({ ...eq.value, enabled: a === 'on' })
        return setStatus(`EQ ${a}`, 'ok')
      }
      if (a === 'save' || a === 'load' || a === 'rm' || a === 'delete') {
        // the name is everything after the subcommand, so it may hold spaces; quotes are optional
        const name = cmd.rest.replace(/^\S+\s*/, '').replace(/^(["'])(.*)\1$/, '$2').trim()
        if (!name) throw new CommandError(`usage: :eq ${a} <name>`)
        if (a === 'save') {
          try {
            const r = saveProfile(name)
            return setStatus(`${r.replaced ? 'updated' : 'saved'} EQ profile ★ ${r.name}`, 'ok')
          } catch (e) {
            throw new CommandError(e instanceof Error ? e.message : String(e))
          }
        }
        const p = findProfile(name)
        if (!p) throw new CommandError(`no profile '${name}'${eqProfiles.value.length ? ` (${eqProfiles.value.map((x) => x.name).join(', ')})` : ': :eq save <name> makes one'}`)
        if (a === 'load') {
          loadProfile(p.name)
          return setStatus(`EQ profile ★ ${p.name}`, 'ok')
        }
        deleteProfile(p.name)
        return setStatus(`deleted EQ profile ★ ${p.name}`, 'info')
      }
      if (!(a in EQ_PRESETS)) {
        const p = findProfile(cmd.rest) // `:eq <profile name>` loads it too
        if (p) {
          loadProfile(p.name)
          return setStatus(`EQ profile ★ ${p.name}`, 'ok')
        }
        throw new CommandError(`unknown preset '${a}' (${Object.keys(EQ_PRESETS).join(', ')}${eqProfiles.value.length ? `, ★ ${eqProfiles.value.map((x) => x.name).join(', ★ ')}` : ''})`)
      }
      applyPreset(a)
      setStatus(`EQ preset ${a}`, 'ok')
    },
  },
  {
    name: 'viz',
    aliases: ['visualizer'],
    usage: ':viz <mode> | :viz default [mode]',
    summary: 'pick a Visualizer by name for this session (v and V step through them); default saves the current one, or the one named, as the Visualizer you open with',
    group: 'Look and sound',
    complete: () => ['default', ...VIZ_IDS],
    complete2: (first) => (first === 'default' ? [...VIZ_IDS] : []),
    run: (args) => {
      const a = args[0]?.toLowerCase()
      if (!a) return setStatus(`visualizer ${settings.value.vizMode}, default ${settings.value.vizDefault} (${VIZ_IDS.join(', ')})`)
      if (a === 'default') {
        const id = args[1]?.toLowerCase() ?? settings.value.vizMode
        if (!hasViz(id)) throw new CommandError(`unknown Visualizer '${id}' (${VIZ_IDS.join(', ')})`)
        return setVizDefault(id)
      }
      if (!hasViz(a)) throw new CommandError(`unknown Visualizer '${a}' (${VIZ_IDS.join(', ')})`)
      settings.value = { ...settings.value, vizMode: a }
      setStatus(`visualizer ${a}`, 'ok')
    },
  },
  {
    name: 'social',
    aliases: [],
    usage: ':social <on|off>',
    summary: 'turn Social mode on or off',
    group: 'Social and Account',
    complete: () => ['on', 'off'],
    run: (args) => setSocialEnabled(onOff(args[0]?.toLowerCase(), settings.value.socialEnabled)),
  },
  {
    name: 'notify',
    aliases: [],
    usage: ':notify <on|off>',
    summary: 'notifications for new chat messages in your Station Room while this tab is in the background (asks the browser for permission)',
    group: 'Social and Account',
    complete: () => ['on', 'off'],
    run: (args) => setChatNotify(onOff(args[0]?.toLowerCase(), settings.value.chatNotify)),
  },
  {
    name: 'live',
    aliases: [],
    usage: ':live [refresh]',
    summary: 'open Discover → Live; refresh asks the relays for who is listening again (key r in Live)',
    group: 'Social and Account',
    complete: () => ['refresh'],
    run: (args) => {
      const sub = args[0]?.toLowerCase()
      if (sub && sub !== 'refresh') throw new CommandError('usage: :live [refresh]')
      if (!settings.peek().socialEnabled) return setStatus('Live needs Social mode · turn it on in Settings → Social', 'warn')
      gotoTab('discover')
      setDiscoverView('live')
      if (sub === 'refresh') refreshLive()
    },
  },
  {
    name: 'nick',
    aliases: [],
    usage: ':nick <name>',
    summary: 'set your nickname',
    group: 'Social and Account',
    run: (_a, cmd) => {
      if (!cmd.rest) return setStatus(`you are ${account.value?.label ?? 'nobody yet'}`)
      const nick = cmd.rest.replace(/^["']|["']$/g, '').slice(0, 24)
      setNick(nick)
      setStatus(`nick ${nick}`, 'ok')
    },
  },
  {
    name: 'newpersona',
    aliases: [],
    usage: ':newpersona',
    summary: 'start over with a new Account key, name and avatar (asks first)',
    group: 'Social and Account',
    run: () => void requestNewPersona(),
  },
  {
    name: 'relay',
    aliases: [],
    usage: ':relay <list|add <url>|rm <url>|reset>',
    summary: 'list, add or remove the Nostr relays, or reset them to the defaults',
    group: 'Social and Account',
    complete: () => ['list', 'add', 'rm', 'reset'],
    run: (args) => {
      const sub = args[0]?.toLowerCase() ?? 'list'
      const url = args[1]?.trim()
      const cur = settings.value.relays
      if (sub === 'list') return setStatus(`relays: ${cur.join(' · ')}`)
      if (sub === 'reset') {
        settings.value = { ...settings.value, relays: [...DEFAULT_RELAYS] }
        return setStatus('relays reset', 'ok')
      }
      if (sub !== 'add' && sub !== 'rm') throw new CommandError('usage: :relay <list|add <url>|rm <url>|reset>')
      if (!url) throw new CommandError(`usage: :relay ${sub} <url>`)
      if (sub === 'add') {
        if (!validRelayUrl(url)) throw new CommandError(`'${url}' is not a wss:// URL (ws:// only for localhost)`)
        if (cur.includes(url)) throw new CommandError('relay already listed')
        settings.value = { ...settings.value, relays: [...cur, url] }
        return setStatus(`relay added: ${url}`, 'ok')
      }
      if (!cur.includes(url)) throw new CommandError(`'${url}' is not in the relay list`)
      settings.value = { ...settings.value, relays: cur.filter((x) => x !== url) }
      setStatus(`relay removed: ${url}`, 'ok')
    },
  },
  {
    name: 'mute',
    aliases: [],
    usage: ':mute <handle>',
    summary: 'hide a Listener\u2019s messages and Presence (M mutes the audio)',
    group: 'Social and Account',
    run: (_a, cmd) => {
      if (!cmd.rest) throw new CommandError('usage: :mute <handle>')
      const pk = findPubkey(cmd.rest, [...listeners.value, ...roomMessages.value])
      if (!pk) throw new CommandError(`no Listener '${cmd.rest}' seen yet`)
      mutePubkey(pk)
      setStatus(`muted ${cmd.rest}`, 'ok')
    },
  },
  {
    name: 'unmute',
    aliases: [],
    usage: ':unmute <handle>',
    summary: 'show a muted Listener again',
    group: 'Social and Account',
    run: (_a, cmd) => {
      const h = cmd.rest.replace(/^@/, '').toLowerCase()
      if (!h) throw new CommandError('usage: :unmute <handle>')
      const pk = mutes.value.find((m) => m.startsWith(h)) ?? findPubkey(h, [...listeners.value, ...roomMessages.value])
      if (!pk || !mutes.value.includes(pk)) throw new CommandError(`'${cmd.rest}' is not muted`)
      unmutePubkey(pk)
      setStatus(`unmuted ${cmd.rest}`, 'ok')
    },
  },
  {
    name: 'export',
    aliases: [],
    usage: ':export <json|m3u|link|qr|eq [name]>',
    summary: 'export Favorites and settings, or the EQ profiles (all, or one by name) as a file',
    group: 'Data',
    complete: () => ['json', 'm3u', 'link', 'qr', 'eq'],
    complete2: (first) => (first === 'eq' ? eqProfiles.value.map((p) => p.name) : []),
    run: (args, cmd) => {
      const k = args[0]?.toLowerCase()
      if (k === 'eq') {
        try {
          exportEqProfiles(cmd.rest.replace(/^\S+\s*/, '').replace(/^(["'])(.*)\1$/, '$2').trim() || undefined)
        } catch (e) {
          throw new CommandError(e instanceof Error ? e.message : String(e))
        }
        return
      }
      if (k && !['json', 'm3u', 'link', 'qr'].includes(k)) throw new CommandError('usage: :export <json|m3u|link|qr|eq [name]>')
      openExport(k as 'json' | 'm3u' | 'link' | 'qr' | undefined)
    },
  },
  { name: 'import', aliases: [], usage: ':import', summary: 'import a backup, M3U or PLS', group: 'Data', run: () => openImport() },
  {
    name: 'install',
    aliases: [],
    usage: ':install',
    summary: 'install MonkaleFM as an app',
    group: 'App',
    run: () => {
      const ev = installPrompt.value as (Event & { prompt?: () => Promise<void> }) | null
      if (!ev || typeof ev.prompt !== 'function') throw new CommandError('install is not available (already installed, or this browser does not offer it)')
      installPrompt.value = null
      return ev.prompt()
    },
  },
  { name: 'reload', aliases: [], usage: ':reload', summary: 'reload the page (picks up a new Release)', group: 'App', run: () => void applyUpdate() },
  { name: 'about', aliases: [], usage: ':about', summary: 'show the welcome page', group: 'App', run: () => void (disclaimerOpen.value = true) },
  {
    name: 'help',
    aliases: ['h', '?'],
    usage: ':help [search]',
    summary: 'key and command reference; :help search opens the search guide',
    group: 'App',
    run: (args) => (args[0]?.toLowerCase() === 'search' ? openSearchGuide() : void (helpOpen.value = true)),
  },
  {
    name: 'q',
    aliases: ['quit', 'exit'],
    usage: ':q',
    summary: 'stop playback and show the idle splash',
    group: 'App',
    run: () => {
      stop()
      splashOpen.value = true
    },
  },
]

/** The commands of this build. A native Shell is installed already, so it has no `:install`. */
export const COMMANDS: readonly CommandDef[] = isShell ? ALL_COMMANDS.filter((c) => c.name !== 'install') : ALL_COMMANDS

// ---------- lookup ----------

const BY_WORD = new Map<string, CommandDef>()
for (const c of COMMANDS) {
  BY_WORD.set(c.name, c)
  for (const a of c.aliases) BY_WORD.set(a, c)
}

/** Every word that completes at the start of a line (names and aliases of 2+ letters). */
export const COMMAND_WORDS: readonly string[] = [...BY_WORD.keys()].filter((w) => w.length > 1 && /^[a-z]/.test(w)).sort()

/** Exact name or alias, else an unambiguous prefix of a command name. */
export function resolveCommand(word: string): CommandDef | undefined {
  const w = word.toLowerCase()
  const exact = BY_WORD.get(w)
  if (exact) return exact
  if (!w) return undefined
  const hits = COMMANDS.filter((c) => c.name.startsWith(w))
  return hits.length === 1 ? hits[0] : undefined
}

// ---------- completion ----------

export function commonPrefix(words: readonly string[]): string {
  if (words.length === 0) return ''
  let p = words[0]
  for (const w of words) while (!w.startsWith(p)) p = p.slice(0, -1)
  return p
}

export interface Completion {
  /** The line after completing as far as is unambiguous. */
  line: string
  /** Remaining candidates (more than one when ambiguous). */
  candidates: string[]
}

/** Tab completion for the text after `:`. Completes command words, then the first argument. */
export function completeLine(line: string): Completion {
  const sp = line.search(/\s/)
  if (sp < 0) {
    const hits = COMMAND_WORDS.filter((w) => w.startsWith(line.toLowerCase()))
    if (hits.length === 0) return { line, candidates: [] }
    if (hits.length === 1) return { line: `${hits[0]} `, candidates: hits }
    return { line: commonPrefix(hits), candidates: hits }
  }
  const word = line.slice(0, sp)
  const def = resolveCommand(word)
  const after = line.slice(sp).replace(/^\s+/, '')
  const gap = after.search(/\s/)
  if (def?.complete2 && gap >= 0) {
    // after the first argument: its own candidates, matched on the rest of the line (names may hold spaces)
    const first = after.slice(0, gap)
    const frag = after.slice(gap).replace(/^\s+/, '')
    const hits2 = def.complete2(first.toLowerCase()).filter((w) => w.toLowerCase().startsWith(frag.toLowerCase()))
    if (hits2.length === 0) return { line, candidates: [] }
    const head2 = `${word} ${first} `
    return { line: head2 + (hits2.length === 1 ? hits2[0] : commonPrefix(hits2)), candidates: hits2 }
  }
  if (!def?.complete || gap >= 0) return { line, candidates: [] }
  const hits = def.complete().filter((w) => w.toLowerCase().startsWith(after.toLowerCase()))
  if (hits.length === 0) return { line, candidates: [] }
  const head = `${word} `
  if (hits.length === 1) return { line: head + hits[0], candidates: hits }
  return { line: head + commonPrefix(hits), candidates: hits }
}

// ---------- execution ----------

/** Run one command line (text after `:`). Errors go to the status line. */
export function executeCommand(line: string): Promise<void> {
  const cmd = parseCommandLine(line)
  if (!cmd.name) return Promise.resolve()
  const def = resolveCommand(cmd.name)
  if (!def) {
    setStatus(`unknown command: ${cmd.name} (try :help)`, 'error')
    return Promise.resolve()
  }
  const fail = (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e)
    setStatus(`:${def.name}: ${msg}`, 'error')
  }
  try {
    const r = def.run(cmd.args, cmd)
    return r instanceof Promise ? r.catch(fail) : Promise.resolve()
  } catch (e) {
    fail(e)
    return Promise.resolve()
  }
}
