import { describe, expect, it } from 'vitest'
import { decidePath, type PathInput } from './handoff'

const base: PathInput = { ios: true, visibility: 'visible', vizVisible: false, recording: false, path: 'cors', handedOff: false }
const d = (p: Partial<PathInput>) => decidePath({ ...base, ...p })

describe('iOS background hand-off decision', () => {
  it('hidden on the graph path: hand over to the plain element', () => {
    expect(d({ visibility: 'hidden' })).toBe('to-plain')
    expect(d({ visibility: 'hidden', vizVisible: true })).toBe('to-plain')
  })
  it('hidden while recording: keep the graph and warn', () => {
    expect(d({ visibility: 'hidden', recording: true })).toBe('keep-recording')
  })
  it('hidden and already plain: nothing to do', () => {
    expect(d({ visibility: 'hidden', path: 'opaque', handedOff: true })).toBe('stay')
    expect(d({ visibility: 'hidden', path: 'opaque' })).toBe('stay')
  })
  it('visible again: back to the graph only with a Visualizer or the EQ on screen', () => {
    expect(d({ path: 'opaque', handedOff: true, vizVisible: true })).toBe('to-graph')
    expect(d({ path: 'opaque', handedOff: true, vizVisible: false })).toBe('stay')
  })
  it('a plain element chosen by the ladder (CORS failed) never switches back', () => {
    expect(d({ path: 'opaque', handedOff: false, vizVisible: true })).toBe('stay')
  })
  it('visible on the graph: no change', () => {
    expect(d({})).toBe('stay')
    expect(d({ vizVisible: true })).toBe('stay')
  })
  it('Android and desktop never switch', () => {
    expect(d({ ios: false, visibility: 'hidden' })).toBe('stay')
    expect(d({ ios: false, path: 'opaque', handedOff: true, vizVisible: true })).toBe('stay')
  })
  it('nothing playing: no change', () => {
    expect(d({ path: null, visibility: 'hidden' })).toBe('stay')
  })
})
