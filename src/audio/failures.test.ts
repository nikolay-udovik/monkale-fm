import { beforeEach, describe, expect, it } from 'vitest'
import { FAILURES_KEY, FAILURE_TTL_MS, clearPlayFailure, failureFor, failureTitle, markPlayFailure, playFailures, pruneFailures } from './failures'

beforeEach(() => {
  localStorage.clear()
  playFailures.value = {}
})

describe('play failures', () => {
  it('are set with the reason and persisted', () => {
    markPlayFailure('u1', 'Could not play (2 URLs tried): no route', 1000)
    expect(playFailures.value.u1).toEqual({ reason: 'Could not play (2 URLs tried): no route', at: 1000 })
    expect(JSON.parse(localStorage.getItem(FAILURES_KEY)!).u1.reason).toContain('no route')
  })

  it('are cleared by a success, and only that Station', () => {
    markPlayFailure('u1', 'a')
    markPlayFailure('u2', 'b')
    clearPlayFailure('u1')
    expect(Object.keys(playFailures.value)).toEqual(['u2'])
    expect(Object.keys(JSON.parse(localStorage.getItem(FAILURES_KEY)!))).toEqual(['u2'])
    clearPlayFailure('nope') // no-op
  })

  it('expire after 24 h', () => {
    const t0 = 1_000_000
    markPlayFailure('u1', 'a', t0)
    expect(failureFor('u1', playFailures.value, t0 + FAILURE_TTL_MS - 1)).toBeDefined()
    expect(failureFor('u1', playFailures.value, t0 + FAILURE_TTL_MS)).toBeUndefined()
  })

  it('stored entries older than 24 h or malformed are dropped on load', () => {
    const now = 5_000_000_000
    const p = pruneFailures({ old: { reason: 'x', at: now - FAILURE_TTL_MS - 1 }, fresh: { reason: 'y', at: now - 1000 }, bad: { reason: 3 }, junk: 'z' }, now)
    expect(Object.keys(p)).toEqual(['fresh'])
    expect(pruneFailures(null)).toEqual({})
  })

  it('marking prunes stale entries', () => {
    markPlayFailure('old', 'x', 1)
    markPlayFailure('new', 'y', 1 + FAILURE_TTL_MS + 10)
    expect(Object.keys(playFailures.value)).toEqual(['new'])
  })

  it('has the row tooltip', () => {
    expect(failureTitle({ reason: 'no route', at: 1 })).toBe("didn't play here last time: no route · try again")
  })
})
