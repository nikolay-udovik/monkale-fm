import { describe, expect, it } from 'vitest'
import {
  AUTO_MUTE_S,
  AutoMuter,
  DupFilter,
  MAX_TEXT,
  MIN_POW_ROOM,
  POW_SEND,
  RoomIngest,
  SendLimiter,
  checkReceive,
  filterView,
  prepareOutgoing,
  type ViewContext,
} from './moderation'

const NOW = 1_800_000_000
const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const C = 'c'.repeat(64)

describe('send side', () => {
  it('uses one proof-of-work level, 16 bits, for every message, and receivers ask for 12', () => {
    expect(POW_SEND).toBe(16)
    expect(MIN_POW_ROOM).toBe(12)
  })

  it('cleans, and refuses empty or over-long text', () => {
    expect(prepareOutgoing('  hi\tthere\n')).toEqual({ ok: true, text: 'hi there' })
    expect(prepareOutgoing(' \n ').ok).toBe(false)
    expect(prepareOutgoing('x'.repeat(MAX_TEXT)).ok).toBe(true)
    expect(prepareOutgoing('x'.repeat(MAX_TEXT + 1)).ok).toBe(false)
    expect(prepareOutgoing('😀'.repeat(MAX_TEXT)).ok).toBe(true)
  })

  it('allows one message per 2 s', () => {
    const l = new SendLimiter()
    expect(l.waitMs(1000)).toBe(0)
    l.mark(1000)
    expect(l.waitMs(1500)).toBe(1500)
    expect(l.waitMs(3000)).toBe(0)
  })
})

describe('receive filter', () => {
  const ok = { text: 'hello', pow: 16, at: NOW }
  it('accepts a normal message', () => expect(checkReceive(ok, NOW)).toBeNull())
  it('drops below 12 bits of PoW', () => {
    expect(checkReceive({ ...ok, pow: 11 }, NOW)).toBe('pow')
    expect(checkReceive({ ...ok, pow: 12 }, NOW)).toBeNull()
  })
  it('drops long, empty and far-future messages', () => {
    expect(checkReceive({ ...ok, text: 'x'.repeat(281) }, NOW)).toBe('long')
    expect(checkReceive({ ...ok, text: 'x'.repeat(5000) }, NOW)).toBe('long')
    expect(checkReceive({ ...ok, text: ' \u0000 ' }, NOW)).toBe('empty')
    expect(checkReceive({ ...ok, at: NOW + 61 }, NOW)).toBe('future')
    expect(checkReceive({ ...ok, at: NOW + 59 }, NOW)).toBeNull()
  })
})

describe('duplicates', () => {
  it('drops an exact repeat within 10 minutes only', () => {
    const d = new DupFilter()
    expect(d.isDuplicate(A, 'hi', 0)).toBe(false)
    expect(d.isDuplicate(A, 'hi', 599_000)).toBe(true)
    expect(d.isDuplicate(B, 'hi', 599_000)).toBe(false)
    expect(d.isDuplicate(A, 'hi', 600_000)).toBe(false)
  })
})

describe('auto-mute', () => {
  it('hides a pubkey after more than 6 messages in 60 s', () => {
    const m = new AutoMuter()
    for (let i = 0; i < 6; i++) expect(m.record(A, `m${i}`, i * 1000)).toBe(false)
    expect(m.record(A, 'm6', 7000)).toBe(true)
    expect(m.isHidden(A, 8000)).toBe(true)
    expect(m.isHidden(B, 8000)).toBe(false)
  })

  it('does not hide 6 messages spread over more than 60 s', () => {
    const m = new AutoMuter()
    for (let i = 0; i < 12; i++) expect(m.record(A, `m${i}`, i * 11_000)).toBe(false)
  })

  it('hides after 3 identical messages', () => {
    const m = new AutoMuter()
    expect(m.record(A, 'buy now', 0)).toBe(false)
    expect(m.record(A, 'buy now', 20_000)).toBe(false)
    expect(m.record(A, 'buy now', 40_000)).toBe(true)
  })

  it('lasts 30 minutes', () => {
    const m = new AutoMuter()
    for (let i = 0; i < 3; i++) m.record(A, 'x', 0)
    expect(m.hiddenKeys(0)).toEqual([A])
    expect(m.isHidden(A, AUTO_MUTE_S * 1000 - 1)).toBe(true)
    expect(m.isHidden(A, AUTO_MUTE_S * 1000)).toBe(false)
  })
})

describe('RoomIngest', () => {
  const msg = (text: string, over = {}) => ({ text, pow: 18, at: NOW, pubkey: A, mine: false, ...over })

  it('accepts, then drops duplicates', () => {
    const r = new RoomIngest()
    expect(r.check(msg('hi'), NOW * 1000)).toBe('ok')
    expect(r.check(msg('hi'), NOW * 1000 + 1000)).toBe('duplicate')
  })

  it('auto-mutes on the third identical message', () => {
    const r = new RoomIngest()
    expect(r.check(msg('spam'), NOW * 1000)).toBe('ok')
    expect(r.check(msg('spam'), NOW * 1000 + 1)).toBe('duplicate')
    expect(r.check(msg('spam'), NOW * 1000 + 2)).toBe('auto-muted')
    expect(r.check(msg('different'), NOW * 1000 + 3)).toBe('auto-muted')
  })

  it('does not mistake a burst of old history for a flood', () => {
    const r = new RoomIngest()
    for (let i = 0; i < 10; i++) expect(r.check(msg(`m${i}`, { at: NOW - 3600 + i * 120 }), NOW * 1000)).toBe('ok')
  })

  it('never judges own messages by flood or duplicate rules', () => {
    const r = new RoomIngest()
    for (let i = 0; i < 10; i++) expect(r.check(msg('same', { mine: true }), NOW * 1000)).toBe('ok')
  })

  it('applies the receive filter first', () => {
    expect(new RoomIngest().check(msg('hi', { pow: 5 }), NOW * 1000)).toBe('pow')
  })
})

describe('auto-mute is retroactive', () => {
  it('hides all 8 messages of a pubkey that bursts 8 messages in a second, with their Presence', () => {
    const muted: string[] = []
    const r = new RoomIngest((pk) => muted.push(pk))
    const stored: { pubkey: string; text: string }[] = []
    const verdicts: string[] = []
    const nowMs = NOW * 1000
    for (let i = 0; i < 8; i++) {
      const text = `burst ${i}`
      const v = r.check({ text, pow: 13, at: NOW, pubkey: A, mine: false }, nowMs + i * 100)
      verdicts.push(v)
      if (v === 'ok' || v === 'auto-muted') stored.push({ pubkey: A, text })
    }
    expect(verdicts).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'auto-muted', 'auto-muted'])
    expect(muted).toEqual([A]) // announced once
    const ctx: ViewContext = {
      muted: new Set(),
      autoMuted: (pk) => r.auto.isHidden(pk, nowMs + 1000),
    }
    const v = filterView(stored, ctx)
    expect(v.shown).toEqual([])
    expect(v.muted).toBe(8)
    // Presence too.
    expect(filterView([{ pubkey: A }, { pubkey: B }], ctx).shown).toEqual([{ pubkey: B }])
    // After 30 minutes everything is visible again.
    const later: ViewContext = { ...ctx, autoMuted: (pk) => r.auto.isHidden(pk, nowMs + AUTO_MUTE_S * 1000 + 1000) }
    expect(filterView(stored, later).shown).toHaveLength(8)
  })

  it('never hides the own pubkey', () => {
    const ctx: ViewContext = { muted: new Set(), self: A, autoMuted: () => true }
    expect(filterView([{ pubkey: A }], ctx).shown).toHaveLength(1)
  })
})

describe('mutes', () => {
  it('filterView applies manual mutes, never to self, and counts them', () => {
    const ctx: ViewContext = { muted: new Set([C, A]), self: A }
    const items = [{ pubkey: A }, { pubkey: B }, { pubkey: C }]
    const r = filterView(items, ctx)
    expect(r.shown.map((x) => x.pubkey)).toEqual([A, B])
    expect(r.muted).toBe(1)
  })
})
