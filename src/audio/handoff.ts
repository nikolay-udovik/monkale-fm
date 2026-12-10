// iOS background playback (spec §5): Safari and home-screen PWAs silence Web Audio when the page is hidden or the
// phone locks, while the plain <audio> element keeps playing with lock-screen controls. This file holds the pure
// decision and the small shared flag; the engine does the switching.
import type { PathKind } from './ladder'

export type PathAction = 'stay' | 'to-plain' | 'to-graph' | 'keep-recording'

export interface PathInput {
  /** iPhone, iPad, iPadOS (see `isIOS` in ui/install). Android and desktop never switch. */
  ios: boolean
  visibility: 'visible' | 'hidden'
  /** A Visualizer or the EQ is on screen: the Station page, full screen, or the EQ drawer. */
  vizVisible: boolean
  recording: boolean
  /** Which element plays now. */
  path: PathKind | null
  /** The plain element is playing only because of an earlier hand-off (not because the CORS attempt failed). */
  handedOff: boolean
}

/**
 * Which path should play now?
 * - hidden, on the graph: hand over to the plain element, unless a Recording needs the graph (then keep it, warn once);
 * - visible, handed off earlier: back to the graph only while a Visualizer or the EQ is on screen, otherwise stay plain;
 * - everything else, and every other platform: no change.
 */
export function decidePath(i: PathInput): PathAction {
  if (!i.ios || i.path === null) return 'stay'
  if (i.visibility === 'hidden') {
    if (i.path !== 'cors') return 'stay'
    return i.recording ? 'keep-recording' : 'to-plain'
  }
  if (i.handedOff && i.path === 'opaque' && i.vizVisible) return 'to-graph'
  return 'stay'
}

export const RECORDING_HANDOFF_WARNING = 'recording keeps the EQ path; iPhone may pause when locked'
