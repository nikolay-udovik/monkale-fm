// Station Room panels: "who's here" (Listeners whose Presence is on this Station) and the chat. The Station page lays them out. Spec §11, §17.
import { signal } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import { account, mode, nowPlaying, listeners, roomMessages, setStatus, settings, socialState, vizFullscreen } from '../core/store'
import type { KeyInput, ListenerPresence, RoomMessage } from '../core/types'
import { Empty } from '../ui/kit'
import { minute } from '../ui/clock'
import { relTime } from '../ui/format'
import { clamp } from '../core/util'
import { chatUnread, joinStation, markChatRead, mutePubkey, roomMessagesFor, roomStation, roomStats, roomStatsFor, sendRoomMessage, type RoomStats } from './engine'
import { ChatInput } from './ChatInput'
import { emojiOnlyCount, splitEmoji } from './emoji'
import { Who } from './PersonaAvatar'
import { myCountry } from './country'
import { LISTENING_STATES } from './presence'
import { PRESENCE_TTL_S } from './nostr-events'
import { mentions } from './mentions'
import './social.css'

/** Selected message id in the Room, or null to follow the newest. */
const selMsg = signal<string | null>(null)
let chatInput: HTMLInputElement | null = null

function selectedMessageIndex(msgs: readonly RoomMessage[]): number {
  if (msgs.length === 0) return -1
  const i = selMsg.value ? msgs.findIndex((m) => m.id === selMsg.value) : -1
  return i >= 0 ? i : msgs.length - 1
}

/** A Station Room to show: the playing Station's by default, or an explicit one (Discover → Live peeks one). */
export interface RoomRef {
  uuid: string
  name?: string
}

const roomOf = (station: RoomRef | undefined): RoomRef | null => station ?? roomStation.value
/** The playing Station's Room messages, or an explicit Station's. */
const msgsOf = (station: RoomRef | undefined): readonly RoomMessage[] => (station ? roomMessagesFor(station.uuid) : roomMessages.value)

function focusChat(station: RoomRef | undefined): boolean {
  if (!roomOf(station)) {
    setStatus('play a Station to open its Room', 'warn')
    return true
  }
  liveChatInput()?.focus()
  mode.value = 'insert'
  return true
}

/** The chat input to focus. The full-screen Visualizer shows a second Room over the page, so while it is open its input wins. */
function liveChatInput(): HTMLInputElement | null {
  if (vizFullscreen.value) {
    const fs = document.querySelector<HTMLInputElement>('.viz-fs .mr-soc__input input')
    if (fs) return fs
  }
  if (chatInput?.isConnected) return chatInput
  return document.querySelector<HTMLInputElement>('.mr-soc__input input')
}

/**
 * Keys for the Station Room, offered to the Station page: `j`/`k` pick a message, `G` follows the newest, `i` opens the
 * chat input, `x` mutes the selected message's author.
 */
export function roomOnKey(k: KeyInput, station?: RoomRef): boolean {
  if (!settings.value.socialEnabled) return false
  if (k.ctrl || k.meta || k.alt) return false
  const n = Math.max(1, k.count || 1)
  switch (k.key) {
    case 'j':
    case 'ArrowDown':
    case 'k':
    case 'ArrowUp': {
      const d = k.key === 'j' || k.key === 'ArrowDown' ? n : -n
      const msgs = msgsOf(station)
      if (msgs.length === 0) return false
      const i = clamp(selectedMessageIndex(msgs) + d, 0, msgs.length - 1)
      selMsg.value = i >= msgs.length - 1 ? null : (msgs[i]?.id ?? null)
      return true
    }
    case 'G':
      selMsg.value = null
      return true
    case 'i':
      return focusChat(station)
    case 'x': {
      const msgs = msgsOf(station)
      const m = msgs[selectedMessageIndex(msgs)]
      if (!m) return false
      if (m.pubkey === account.value?.pubkey) setStatus('that is you', 'info')
      else {
        mutePubkey(m.pubkey)
        setStatus(`muted ${m.label} (undo in Settings)`, 'ok')
      }
      return true
    }
    default:
      return false
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * A message's time: `12:19` today, `Dec 20 12:19` on an earlier day (user, 2026-12-27: an old message read like one from today),
 * with the year when it is not this year. Pure but for the clock (`now`).
 */
export function hm(sec: number, now = Date.now()): string {
  const d = new Date(sec * 1000)
  const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const n = new Date(now)
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return t
  const day = `${MONTHS[d.getMonth()]} ${d.getDate()}`
  return d.getFullYear() === n.getFullYear() ? `${day} ${t}` : `${day} ${d.getFullYear()} ${t}`
}

/** Listeners whose Presence is on `stationUuid`. Pure. */
export function listenersOn(all: readonly ListenerPresence[], stationUuid: string | undefined): ListenerPresence[] {
  if (!stationUuid) return []
  return all.filter((p) => p.stationUuid === stationUuid)
}

/** "Who's here": the Listeners announcing this Station, with their personas. */
export function WhoIsHerePanel(props: { station?: RoomRef }) {
  const uuid = props.station?.uuid ?? nowPlaying.value.station?.uuid ?? roomStation.value?.uuid
  const self = account.value?.pubkey
  const t = Date.now()
  const np = nowPlaying.value
  const here = listenersOn(listeners.value, uuid)
  // We are in our own Station's list at once, before the relays echo our Presence back.
  const acc = account.value
  if (acc && uuid && np.station?.uuid === uuid && LISTENING_STATES.has(np.state) && settings.value.socialEnabled && !here.some((p) => p.pubkey === acc.pubkey)) {
    const at = Math.floor(t / 1000)
    here.unshift({ pubkey: acc.pubkey, label: acc.label, stationUuid: uuid, stationName: np.station.name, stationUrl: np.station.url, at, expiresAt: at + PRESENCE_TTL_S, cc: myCountry.value ?? undefined })
  }
  // You, when you are here (listening to this Station), come first.
  const mine = here.findIndex((p) => p.pubkey === self)
  if (mine > 0) here.unshift(...here.splice(mine, 1))
  void minute.value
  return (
    <div class="mr-soc__here">
      <div class="mr-soc__here-head">
        <span>who's here</span>
        <span class="dim">{here.length === 0 ? 'nobody yet' : `${here.length} ${here.length === 1 ? 'Listener' : 'Listeners'}`}</span>
      </div>
      {here.length === 0 ? (
        <div class="mr-soc__here-empty dim">Listeners in Social mode who play this Station appear here.</div>
      ) : (
        <ul class="mr-soc__who">
          {here.map((p) => (
            <li key={p.pubkey} class={`mr-soc__who-item${p.pubkey === self ? ' is-mine' : ''}`} title={`announced ${relTime(p.at * 1000, t)} ago`}>
              <Who pubkey={p.pubkey} label={p.label} size={18} cc={p.cc} />
              {p.pubkey === self && <span class="dim"> (you)</span>}
              {p.pubkey !== self && (
                <button
                  class="mr-soc__btn mr-soc__mute"
                  aria-label={`Mute ${p.label}`}
                  title="mute this Listener (undo in Settings)"
                  onClick={() => {
                    mutePubkey(p.pubkey)
                    setStatus(`muted ${p.label} (undo in Settings)`, 'ok')
                  }}
                >
                  [mute]
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function HiddenLine(props: { st: RoomStats }) {
  const st = props.st
  const parts: string[] = []
  if (st.muted > 0) parts.push(`${st.muted} muted`)
  if (st.dropped > 0) parts.push(`${st.dropped} dropped by the spam filter`)
  if (parts.length === 0) return null
  return <div class="mr-soc__hidden">{parts.join(' · ')}</div>
}

/** Message text with each emoji in its own span, so it is drawn at the text's line height (no layout jump). */
function EmojiText(props: { text: string }) {
  return (
    <>
      {splitEmoji(props.text).map((p, i) => (p.emoji ? <span key={i} class="mr-emo-ch">{p.text}</span> : p.text))}
    </>
  )
}

/** The Station Room: connection line, chat log and the input. `station` picks the Room; the default is the playing Station's. */
export function StationRoomPanel(props: { station?: RoomRef }) {
  const room = roomOf(props.station)
  const msgs = msgsOf(props.station)
  const stats = props.station ? roomStatsFor(room?.uuid) : roomStats.value
  const explicit = !!props.station
  const sel = selectedMessageIndex(msgs)
  const st = socialState.value
  const np = nowPlaying.value
  // Joined: listening to this Station. Only then may you write in its Room.
  const joined = !!room && np.station?.uuid === room.uuid && LISTENING_STATES.has(np.state)
  const connTone = st.conn === 'online' ? 'tone-accent2' : st.conn === 'error' ? 'tone-error' : 'tone-warn'
  const ref = useRef<HTMLDivElement>(null)
  const me = account.value?.label ?? ''
  // `@` suggests the people here: who plays the Station, then who wrote lately (newest first).
  const names = [...listenersOn(listeners.value, room?.uuid).map((p) => p.label), ...msgs.filter((m) => !m.system).map((m) => m.label).reverse()]
  // An explicit Station's chat is on screen here: what it holds counts as read.
  useEffect(() => {
    if (explicit && room && chatUnread(room.uuid) > 0) markChatRead(room.uuid)
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (selMsg.value === null) el.scrollTop = el.scrollHeight
    else el.querySelector('.is-sel')?.scrollIntoView({ block: 'nearest' })
  })
  return (
    <div class="mr-soc__room">
      <div class="mr-soc__bar">
        <span class={connTone}>
          {st.conn} · relays {st.connected}/{st.total}
        </span>
      </div>
      <div class="mr-soc__log" ref={ref}>
        {!room ? (
          <Empty>Play a Station to open its Station Room.</Empty>
        ) : msgs.length === 0 && stats.muted > 0 ? (
          <Empty>No visible messages.</Empty>
        ) : msgs.length === 0 ? (
          <Empty>{joined ? 'No messages yet. Say something below.' : 'No messages yet.'}</Empty>
        ) : (
          msgs.map((m, i) =>
            m.system === 'join' ? (
              // "→ Name joined": they started playing this Station (a line of ours, not a message).
              <div key={m.id} class={`mr-soc__msg mr-soc__sys${i === sel && selMsg.value !== null ? ' is-sel' : ''}`} onClick={() => (selMsg.value = m.id)}>
                <span class="t dim">{hm(m.at)}</span> <span class="dim">→ </span>
                <Who pubkey={m.pubkey} label={m.label} size={18} cc={m.cc} />
                <span class="dim"> joined</span>
              </div>
            ) : (
            <div
              key={m.id}
              class={`mr-soc__msg${i === sel && selMsg.value !== null ? ' is-sel' : ''}${!m.mine && mentions(m.text, me) ? ' is-mention' : ''}`}
              title={`${m.pubkey.slice(0, 12)}… · ${m.pow} bit PoW`}
              onClick={() => (selMsg.value = m.id)}
            >
              <span class="t dim">{hm(m.at)}</span> <span class={`who${m.mine ? ' is-mine' : ''}`}>
                <Who pubkey={m.pubkey} label={m.label} size={18} cc={m.cc} />
              </span>
              <span class="dim">: </span>
              <span class={`txt${emojiOnlyCount(m.text) > 0 ? ' is-emoji-only' : ''}`}>
                <EmojiText text={m.text} />
              </span>
            </div>
            ),
          )
        )}
      </div>
      <HiddenLine st={stats} />
      {room && !joined ? (
        // Not listening to this Station: its Room is read-only until you join.
        <div class="mr-soc__join">
          <span class="dim">Join this Station to write here.</span>
          <button class="mr-act is-primary" onClick={() => void joinStation(room.uuid, room.name)}>
            ▶ Join
          </button>
        </div>
      ) : (
        <ChatInput
          enabled={!!room}
          placeholder={room ? 'say something' : 'play a Station first'}
          send={(t) => sendRoomMessage(t, room?.uuid)}
          names={names}
          self={me}
          inputRef={(el) => {
            chatInput = el
          }}
        />
      )}
    </div>
  )
}
