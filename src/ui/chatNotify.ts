// Opt-in chat notifications (setting `chatNotify`, off by default): a desktop or phone notification and an unread count
// in the tab title while this tab is in the background. What is told (user, 2026-12-24): a message that mentions you
// (`notifyMentions`, on), any new message in an open Station Room (`notifyMessages`, off), someone starting to play your
// Station (`notifyJoins`, off).
// The engine decides what is a fresh message from someone else (no own, muted or backlog messages); this module decides
// whether anyone should be told: setting on, Social mode on, permission granted, tab hidden or unfocused.
import { shell } from '../core/shell'
import { effect, signal, untracked } from '@preact/signals'
import { playChime } from './chime'
import { log } from '../core/log'
import { clip, cleanText } from '../core/sanitize'
import { account, setCursor, setStatus, settings } from '../core/store'
import type { Settings } from '../core/types'
import { mentions } from '../social/mentions'
import { onRoomArrival, onRoomJoin, roomStation, type RoomArrival, type RoomJoin } from '../social'
import { liveGroups, setDiscoverView } from '../discover/map/state'
import { gotoTab } from './actions'

export type NotifyPermission = NotificationPermission | 'unsupported'

/** At most one notification per Room in this window; further messages update it (same tag). */
export const BUNDLE_MS = 30_000
export const BODY_MAX = 120
/** The message a service worker posts to the page when a notification is clicked. */
export const OPEN_ROOM_MESSAGE = 'OPEN_ROOM'
const ICON = './icons/icon-192.png'

const readPermission = (): NotifyPermission => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)

/** The browser's permission, kept in a signal so the Settings row follows it. */
export const notifyPermission = signal<NotifyPermission>(readPermission())

/** Settings row value: `blocked` when the browser says no, else the setting. */
export function chatNotifyValue(): 'on' | 'off' | 'blocked' {
  if (notifyPermission.value === 'denied') return 'blocked'
  return settings.value.chatNotify ? 'on' : 'off'
}

/**
 * Turn chat notifications on or off. Turning on asks the browser for permission, so call it from a user gesture. A denied
 * or unsupported browser puts the setting back to off and says why.
 */
export async function setChatNotify(on: boolean): Promise<void> {
  const patch = (v: boolean) => {
    if (settings.peek().chatNotify !== v) settings.value = { ...settings.peek(), chatNotify: v }
  }
  if (!on) {
    patch(false)
    return
  }
  let perm = readPermission()
  if (perm === 'unsupported') {
    notifyPermission.value = perm
    patch(false)
    setStatus('this browser has no notifications', 'warn')
    return
  }
  if (perm === 'default') {
    try {
      perm = await Notification.requestPermission()
    } catch {
      perm = readPermission()
    }
  }
  notifyPermission.value = perm
  if (perm !== 'granted') {
    patch(false)
    setStatus('notifications blocked by the browser · allow them in site settings', 'warn')
    return
  }
  patch(true)
  setStatus('chat notifications on', 'ok')
}

// ---------- when to tell ----------

const inBackground = (): boolean => document.hidden || !document.hasFocus()

/** Setting on, Social mode on and the tab in the background: the title counter runs. */
const counting = (): boolean => settings.peek().chatNotify && settings.peek().socialEnabled && inBackground()

/** Plain text of one message line for a notification body: no control characters, one line, about 120 characters. */
export function notificationBody(label: string, text: string): string {
  return clip(`${cleanText(label)}: ${cleanText(text)}`, BODY_MAX)
}

interface RoomNote {
  /** When this Room's notification was last shown or updated (ms). */
  lastAt: number
  /** Messages in the current window, the shown one included. */
  count: number
  /** How many of them the notification already covers. */
  shown: number
  last: RoomArrival | null
  timer: ReturnType<typeof setTimeout> | undefined
}

const rooms = new Map<string, RoomNote>()
let unread = 0
let baseTitle = ''

function setUnread(n: number): void {
  if (n > 0 && unread === 0) baseTitle = document.title
  unread = n
  if (n > 0) document.title = `(${n}) ${baseTitle}`
  else if (baseTitle) {
    document.title = baseTitle
    baseTitle = ''
  }
}

/** Forget the counter and any waiting update: the Listener is back. */
function clearPending(): void {
  setUnread(0)
  for (const r of rooms.values()) clearTimeout(r.timer)
  rooms.clear()
}

function iconUrl(): string {
  try {
    return new URL(ICON, document.baseURI).href
  } catch {
    return ICON
  }
}

interface RoomData {
  uuid: string
  name: string
}

async function deliver(title: string, body: string, data: RoomData, tag = `room:${data.uuid}`): Promise<void> {
  const sound = settings.peek().chatSound
  const options: NotificationOptions & { renotify: boolean } = {
    body,
    silent: sound, // our own chime replaces the system sound, so there is one sound, not two
    tag,
    renotify: false,
    icon: iconUrl(),
    badge: iconUrl(),
    data,
  }
  if (sound) playChime()
  // A browser shows it through the service worker; the apps have their own Notification (Android: shim.js, desktop: Electron).
  if (!shell) {
    try {
      const reg = await navigator.serviceWorker?.getRegistration?.()
      if (reg?.active) {
        await reg.showNotification(title, options)
        return
      }
    } catch (e) {
      log('social', `service worker notification failed: ${String(e)}`, 'warn')
    }
  }
  try {
    const n = new Notification(title, options)
    n.onclick = () => {
      n.close()
      shell?.focus?.()
      openChatRoom(data.uuid)
    }
  } catch (e) {
    log('social', `notification failed: ${String(e)}`, 'warn')
  }
}

function show(r: RoomNote, first: boolean): void {
  const last = r.last
  if (!last) return
  const { station, message } = last
  const body = r.count > 1 ? `${r.count} new messages` : notificationBody(message.label, message.text)
  const name = cleanText(station.name) || 'Station'
  void deliver(`${name} · Station Room`, body, { uuid: station.uuid, name })
  r.lastAt = Date.now()
  // A first notification opens a window and counts as its first message; an update closes the messages it covers.
  r.count = r.shown = first ? 1 : 0
}

/** Is a fresh message worth telling? A mention of you (`notifyMentions`), else any message (`notifyMessages`). Pure. */
export function arrivalKind(text: string, s: Pick<Settings, 'notifyMentions' | 'notifyMessages'>, me: string): 'mention' | 'message' | null {
  if (s.notifyMentions && mentions(text, me)) return 'mention'
  return s.notifyMessages ? 'message' : null
}

function onArrival(a: RoomArrival): void {
  if (!counting()) return
  const kind = arrivalKind(a.message.text, settings.peek(), account.peek()?.label ?? '')
  if (!kind) return
  setUnread(unread + 1)
  if (readPermission() !== 'granted') return
  if (kind === 'mention') {
    // A mention is never folded into "N new messages": its own notification, with the words.
    const name = cleanText(a.station.name) || 'Station'
    void deliver(`${name} · you were mentioned`, notificationBody(a.message.label, a.message.text), { uuid: a.station.uuid, name }, `mention:${a.message.id}`)
    return
  }
  const key = a.station.uuid
  let r = rooms.get(key)
  if (!r) rooms.set(key, (r = { lastAt: -Infinity, count: 0, shown: 0, last: null, timer: undefined }))
  const now = Date.now()
  if (now - r.lastAt >= BUNDLE_MS && !r.timer) r.count = r.shown = 0
  r.count++
  r.last = a
  if (r.timer) return
  if (now - r.lastAt >= BUNDLE_MS) return show(r, true)
  const note = r
  note.timer = setTimeout(() => {
    note.timer = undefined
    if (counting() && readPermission() === 'granted' && note.count > note.shown) show(note, false)
  }, note.lastAt + BUNDLE_MS - now)
}

/** Someone started playing your Station (`notifyJoins`). Joins of one Room replace each other (one tag). */
function onJoin(j: RoomJoin): void {
  if (!counting() || !settings.peek().notifyJoins || readPermission() !== 'granted') return
  const name = cleanText(j.station.name) || 'Station'
  void deliver(`${name} · Station Room`, `${cleanText(j.label)} joined`, { uuid: j.station.uuid, name }, `join:${j.station.uuid}`)
}

// ---------- click ----------

/** Focus the window and open a Room: the Station page when it is the playing Station's, else Discover → Live on that Station. */
export function openChatRoom(uuid: string): void {
  try {
    window.focus()
  } catch {
    /* some browsers refuse; the page still switches */
  }
  if (roomStation.peek()?.uuid === uuid) return gotoTab('station')
  gotoTab('discover')
  setDiscoverView('live')
  const i = liveGroups.peek().findIndex((g) => g.stationUuid === uuid)
  if (i >= 0) setCursor('discover', i)
}

function onWorkerMessage(e: MessageEvent): void {
  const d = e.data as { type?: unknown; uuid?: unknown } | null
  if (d && d.type === OPEN_ROOM_MESSAGE && typeof d.uuid === 'string' && d.uuid.length > 0 && d.uuid.length <= 80) openChatRoom(d.uuid)
}

// ---------- boot ----------

let started = false

/** Boot hook: listens for fresh Room messages and for the tab coming back. Costs nothing while the setting is off. */
export function initChatNotify(): void {
  if (started) return
  started = true
  onRoomArrival(onArrival)
  onRoomJoin(onJoin)
  const back = () => {
    notifyPermission.value = readPermission()
    if (!inBackground()) clearPending()
  }
  document.addEventListener('visibilitychange', back)
  window.addEventListener('focus', back)
  window.addEventListener('blur', back)
  if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', onWorkerMessage)
    navigator.serviceWorker.startMessages?.()
  }
  // The setting follows the permission: a stored, imported or revoked "on" without it goes back to off.
  effect(() => {
    const on = settings.value.chatNotify
    const perm = notifyPermission.value
    untracked(() => {
      if (!on) return clearPending()
      if (perm !== 'granted') {
        settings.value = { ...settings.peek(), chatNotify: false }
        log('social', `chat notifications switched off: permission is ${perm}`, 'warn')
      }
    })
  })
}
