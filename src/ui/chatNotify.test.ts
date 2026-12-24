import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const state = { cb: null as null | ((a: unknown) => void), join: null as null | ((j: unknown) => void) }
  return { state }
})

vi.mock('../social', async () => {
  const { signal: sig } = await import('@preact/signals')
  return {
    onRoomArrival: (cb: (a: unknown) => void) => {
      h.state.cb = cb
      return () => {}
    },
    onRoomJoin: (cb: (j: unknown) => void) => {
      h.state.join = cb
      return () => {}
    },
    roomStation: sig<{ uuid: string; name: string } | null>(null),
  }
})
vi.mock('../discover/map/state', async () => {
  const { signal: sig } = await import('@preact/signals')
  return { liveGroups: sig<{ stationUuid: string }[]>([]), setDiscoverView: vi.fn() }
})
vi.mock('./actions', () => ({ gotoTab: vi.fn() }))
vi.mock('./chime', () => ({ playChime: vi.fn(() => true) }))

import { DEFAULT_SETTINGS, account, cursors, settings, status } from '../core/store'
import { roomStation } from '../social'
import { liveGroups, setDiscoverView } from '../discover/map/state'
import { gotoTab } from './actions'
import { playChime } from './chime'
import {
  BODY_MAX,
  BUNDLE_MS,
  chatNotifyValue,
  initChatNotify,
  notificationBody,
  notifyPermission,
  openChatRoom,
  setChatNotify,
} from './chatNotify'

const UUID = '96062a7b-0601-11e8-ae97-52543be04c81'
const arrival = (text: string, over: { uuid?: string; name?: string; label?: string } = {}) => ({
  message: { id: Math.random().toString(36), stationUuid: over.uuid ?? UUID, pubkey: 'c'.repeat(64), label: over.label ?? 'GlitchRonin', text, at: 1, pow: 16, mine: false },
  station: { uuid: over.uuid ?? UUID, name: over.name ?? 'Jazz FM' },
})
const send = (a: ReturnType<typeof arrival>) => h.state.cb!(a)

class FakeNotification {
  static permission: NotificationPermission = 'granted'
  static requestPermission = vi.fn(async () => FakeNotification.permission)
  static made: FakeNotification[] = []
  onclick: null | (() => void) = null
  close = vi.fn()
  constructor(
    public title: string,
    public options: Record<string, unknown>,
  ) {
    FakeNotification.made.push(this)
  }
}

let hidden = true
let focused = false
const showNotification = vi.fn(async () => {})

function setWorker(reg: unknown) {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => reg, addEventListener: vi.fn(), startMessages: vi.fn() },
  })
}

const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  hidden = true
  focused = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  document.hasFocus = () => focused
  document.title = 'monkale-fm'
  FakeNotification.permission = 'granted'
  FakeNotification.made = []
  FakeNotification.requestPermission.mockClear()
  vi.stubGlobal('Notification', FakeNotification)
  showNotification.mockClear()
  setWorker(null)
  notifyPermission.value = 'granted'
  settings.value = { ...DEFAULT_SETTINGS, chatNotify: true, socialEnabled: true, notifyMessages: true }
  status.value = null
  initChatNotify()
  // back in the foreground: resets the counter and any waiting update from the previous test
  hidden = false
  focused = true
  document.dispatchEvent(new Event('visibilitychange'))
  hidden = true
  focused = false
  document.title = 'monkale-fm'
  vi.mocked(gotoTab).mockClear()
  vi.mocked(setDiscoverView).mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('setting', () => {
  it('is off by default', () => {
    expect(DEFAULT_SETTINGS.chatNotify).toBe(false)
    settings.value = { ...DEFAULT_SETTINGS }
    expect(chatNotifyValue()).toBe('off')
  })
})

describe('permission', () => {
  beforeEach(() => {
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
  })
  it('granted: asks once, turns on', async () => {
    FakeNotification.permission = 'default'
    FakeNotification.requestPermission.mockImplementationOnce(async () => (FakeNotification.permission = 'granted'))
    notifyPermission.value = 'default'
    await setChatNotify(true)
    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1)
    expect(settings.value.chatNotify).toBe(true)
    expect(chatNotifyValue()).toBe('on')
  })
  it('already granted: does not ask again', async () => {
    await setChatNotify(true)
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled()
    expect(settings.value.chatNotify).toBe(true)
  })
  it('denied: setting back to off, status says how to allow', async () => {
    FakeNotification.permission = 'default'
    FakeNotification.requestPermission.mockImplementationOnce(async () => (FakeNotification.permission = 'denied'))
    notifyPermission.value = 'default'
    await setChatNotify(true)
    expect(settings.value.chatNotify).toBe(false)
    expect(status.value?.text).toBe('notifications blocked by the browser · allow them in site settings')
    expect(chatNotifyValue()).toBe('blocked')
  })
  it('unsupported: setting stays off with a message', async () => {
    vi.stubGlobal('Notification', undefined)
    await setChatNotify(true)
    expect(settings.value.chatNotify).toBe(false)
    expect(notifyPermission.value).toBe('unsupported')
    expect(status.value?.text).toBe('this browser has no notifications')
  })
  it('off turns it off', async () => {
    settings.value = { ...settings.value, chatNotify: true }
    await setChatNotify(false)
    expect(settings.value.chatNotify).toBe(false)
  })
  it('a stored "on" without permission goes back to off', async () => {
    notifyPermission.value = 'denied'
    settings.value = { ...settings.value, chatNotify: true }
    expect(settings.value.chatNotify).toBe(false)
  })
})

describe('when to notify', () => {
  it('hidden tab: one notification with title, body and icon', async () => {
    send(arrival('hello there'))
    await flush()
    expect(FakeNotification.made).toHaveLength(1)
    const n = FakeNotification.made[0]!
    expect(n.title).toBe('Jazz FM · Station Room')
    expect(n.options.body).toBe('GlitchRonin: hello there')
    expect(n.options.tag).toBe(`room:${UUID}`)
    expect(n.options.renotify).toBe(false)
    expect(String(n.options.icon)).toMatch(/\/icons\/icon-192\.png$/)
  })
  it('visible but unfocused still notifies', async () => {
    hidden = false
    focused = false
    send(arrival('hi'))
    await flush()
    expect(FakeNotification.made).toHaveLength(1)
  })
  it('visible and focused: nothing, no title counter', async () => {
    hidden = false
    focused = true
    send(arrival('hi'))
    await flush()
    expect(FakeNotification.made).toHaveLength(0)
    expect(document.title).toBe('monkale-fm')
  })
  it('Social mode off: nothing', async () => {
    settings.value = { ...settings.value, socialEnabled: false }
    send(arrival('hi'))
    await flush()
    expect(FakeNotification.made).toHaveLength(0)
    expect(document.title).toBe('monkale-fm')
  })
  it('setting off: nothing and a quiet title', async () => {
    await setChatNotify(false)
    send(arrival('hi'))
    await flush()
    expect(FakeNotification.made).toHaveLength(0)
    expect(document.title).toBe('monkale-fm')
  })
  it('uses the service worker registration when one is active', async () => {
    setWorker({ active: {}, showNotification })
    send(arrival('hi'))
    await flush()
    expect(showNotification).toHaveBeenCalledTimes(1)
    expect(showNotification.mock.calls[0]).toMatchObject([
      'Jazz FM · Station Room',
      { body: 'GlitchRonin: hi', tag: `room:${UUID}`, renotify: false, data: { uuid: UUID, name: 'Jazz FM' } },
    ])
    expect(FakeNotification.made).toHaveLength(0)
  })
  it('a registration that is not active falls back to new Notification', async () => {
    setWorker({ active: null, showNotification })
    send(arrival('hi'))
    await flush()
    expect(showNotification).not.toHaveBeenCalled()
    expect(FakeNotification.made).toHaveLength(1)
  })
})

describe('bundling', () => {
  it('at most one per 30 s per Room: the rest update it under the same tag', async () => {
    send(arrival('one'))
    await flush()
    send(arrival('two'))
    send(arrival('three'))
    await flush()
    expect(FakeNotification.made).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(BUNDLE_MS - 1)
    expect(FakeNotification.made).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(FakeNotification.made).toHaveLength(2)
    expect(FakeNotification.made[1]!.options.body).toBe('3 new messages')
    expect(FakeNotification.made[1]!.options.tag).toBe(FakeNotification.made[0]!.options.tag)
    expect(FakeNotification.made[1]!.options.renotify).toBe(false)
  })
  it('a single follow-up inside the window shows its own text, later', async () => {
    send(arrival('one'))
    await vi.advanceTimersByTimeAsync(10_000)
    send(arrival('two'))
    await flush()
    expect(FakeNotification.made).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(BUNDLE_MS)
    expect(FakeNotification.made.map((n) => n.options.body)).toEqual(['GlitchRonin: one', '2 new messages'])
  })
  it('after a quiet 30 s the next message is shown at once', async () => {
    send(arrival('one'))
    await vi.advanceTimersByTimeAsync(BUNDLE_MS)
    send(arrival('two'))
    await flush()
    expect(FakeNotification.made.map((n) => n.options.body)).toEqual(['GlitchRonin: one', 'GlitchRonin: two'])
  })
  it('Rooms are bundled separately', async () => {
    send(arrival('a', { uuid: 'u1', name: 'One' }))
    send(arrival('b', { uuid: 'u2', name: 'Two' }))
    await flush()
    expect(FakeNotification.made.map((n) => n.options.tag)).toEqual(['room:u1', 'room:u2'])
  })
  it('the waiting update is dropped when the Listener comes back', async () => {
    send(arrival('one'))
    send(arrival('two'))
    await flush()
    hidden = false
    focused = true
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(BUNDLE_MS * 2)
    expect(FakeNotification.made).toHaveLength(1)
  })
})

describe('text', () => {
  it('is plain text and cut to about 120 characters', () => {
    const body = notificationBody('Glitch\nRonin', `<b>hi</b>‮\u0007\n\n${'x'.repeat(300)}`)
    expect(body).not.toMatch(/[\n‮\u0007]/)
    expect([...body].length).toBeLessThanOrEqual(BODY_MAX)
    expect(body.startsWith('Glitch Ronin: <b>hi</b>')).toBe(true)
  })
  it('keeps a short message whole', () => {
    expect(notificationBody('Bob', 'hey')).toBe('Bob: hey')
  })
  it('a Station name with control characters is cleaned in the title', async () => {
    send(arrival('hi', { name: 'Jazz\nFM\u0007' }))
    await flush()
    expect(FakeNotification.made[0]!.title).toBe('Jazz FM · Station Room')
  })
})

describe('title counter', () => {
  it('counts messages while in the background and resets when back', async () => {
    send(arrival('one'))
    expect(document.title).toBe('(1) monkale-fm')
    send(arrival('two'))
    send(arrival('three'))
    expect(document.title).toBe('(3) monkale-fm')
    hidden = false
    focused = true
    window.dispatchEvent(new Event('focus'))
    expect(document.title).toBe('monkale-fm')
    hidden = true
    focused = false
    send(arrival('four'))
    expect(document.title).toBe('(1) monkale-fm')
  })
  it('does not reset while the tab is still unfocused', () => {
    send(arrival('one'))
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(document.title).toBe('(1) monkale-fm')
  })
  it('turning the setting off clears it', async () => {
    send(arrival('one'))
    await setChatNotify(false)
    expect(document.title).toBe('monkale-fm')
  })
  it('counts without a permission only when the setting is on (it cannot be on without one)', () => {
    settings.value = { ...settings.value, chatNotify: false }
    send(arrival('one'))
    expect(document.title).toBe('monkale-fm')
  })
})

describe('click routing', () => {
  it('the playing Station: Station page', () => {
    roomStation.value = { uuid: UUID, name: 'Jazz FM' }
    openChatRoom(UUID)
    expect(gotoTab).toHaveBeenCalledWith('station')
    expect(setDiscoverView).not.toHaveBeenCalled()
  })
  it('another Room: Discover → Live with that Station selected', () => {
    roomStation.value = { uuid: 'other', name: 'Other' }
    ;(liveGroups as unknown as { value: unknown }).value = [{ stationUuid: 'x' }, { stationUuid: UUID }]
    openChatRoom(UUID)
    expect(gotoTab).toHaveBeenCalledWith('discover')
    expect(setDiscoverView).toHaveBeenCalledWith('live')
    expect(cursors.value['discover']).toBe(1)
  })
  it('a Notification click closes it and opens the Room', async () => {
    roomStation.value = { uuid: UUID, name: 'Jazz FM' }
    send(arrival('hi'))
    await flush()
    const n = FakeNotification.made[0]!
    n.onclick?.()
    expect(n.close).toHaveBeenCalled()
    expect(gotoTab).toHaveBeenCalledWith('station')
  })
})

describe('notification sound', () => {
  it('chimes with a notification and keeps the system sound silent (one sound, not two)', async () => {
    vi.mocked(playChime).mockClear()
    settings.value = { ...settings.peek(), chatSound: true }
    send(arrival('ding'))
    await flush()
    expect(playChime).toHaveBeenCalledTimes(1)
    expect(FakeNotification.made.at(-1)!.options.silent).toBe(true)
  })
  it('chatSound off: no chime, the system decides the sound', async () => {
    vi.mocked(playChime).mockClear()
    settings.value = { ...settings.peek(), chatSound: false }
    send(arrival('quiet'))
    await flush()
    expect(playChime).not.toHaveBeenCalled()
    expect(FakeNotification.made.at(-1)!.options.silent).toBe(false)
    settings.value = { ...settings.peek(), chatSound: true }
  })
})


describe('what to tell: mentions, any message, joins (user, 2026-12-24)', () => {
  const me = { pubkey: 'a'.repeat(64), label: 'Niko Ray' }
  beforeEach(() => {
    account.value = me as typeof account.value
  })
  afterEach(() => {
    account.value = null
  })

  it('by default: mentions on, any message and joins off', () => {
    expect(DEFAULT_SETTINGS.notifyMentions).toBe(true)
    expect(DEFAULT_SETTINGS.notifyMessages).toBe(false)
    expect(DEFAULT_SETTINGS.notifyJoins).toBe(false)
  })

  it('any message off: a plain message tells nothing, one that mentions you does, with its words', async () => {
    settings.value = { ...settings.peek(), notifyMessages: false, notifyMentions: true }
    send(arrival('hello all'))
    await flush()
    expect(FakeNotification.made).toHaveLength(0)
    expect(document.title).toBe('monkale-fm')
    send(arrival('@niko ray do you hear this?'))
    await flush()
    expect(FakeNotification.made).toHaveLength(1)
    expect(FakeNotification.made[0]!.title).toBe('Jazz FM · you were mentioned')
    expect(FakeNotification.made[0]!.options.body).toBe('GlitchRonin: @niko ray do you hear this?')
  })

  it('mentions off: a mention is just a message', async () => {
    settings.value = { ...settings.peek(), notifyMessages: false, notifyMentions: false }
    send(arrival('@Niko Ray hi'))
    await flush()
    expect(FakeNotification.made).toHaveLength(0)
  })

  it('joins: told only with notifyJoins on', async () => {
    const join = { pubkey: 'b'.repeat(64), label: 'NeonFox', station: { uuid: UUID, name: 'Jazz FM' } }
    settings.value = { ...settings.peek(), notifyJoins: false }
    h.state.join!(join)
    await flush()
    expect(FakeNotification.made).toHaveLength(0)
    settings.value = { ...settings.peek(), notifyJoins: true }
    h.state.join!(join)
    await flush()
    expect(FakeNotification.made).toHaveLength(1)
    expect(FakeNotification.made[0]!.title).toBe('Jazz FM · Station Room')
    expect(FakeNotification.made[0]!.options.body).toBe('NeonFox joined')
  })
})
