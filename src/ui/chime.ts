// The chat notification sound: a short two-note chime, synthesised with Web Audio (no sound file, nothing fetched).
// Its own small AudioContext, so it never touches the radio's graph (EQ, analyser). Throttled. User request 2026-12-10.
let ctx: AudioContext | null = null
let last = -Infinity

/** Minimum gap between two chimes, so a burst of messages makes one sound. */
export const CHIME_GAP_MS = 4000

/** Play the chime now, unless one played within `CHIME_GAP_MS`. Returns whether it played. Never throws. */
export function playChime(now = Date.now()): boolean {
  if (now - last < CHIME_GAP_MS) return false
  try {
    const AC = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return false
    ctx ??= new AC()
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    const t0 = ctx.currentTime + 0.01
    for (const [i, freq] of [880, 1318.5].entries()) {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      const at = t0 + i * 0.12
      osc.type = 'sine'
      osc.frequency.value = freq
      g.gain.setValueAtTime(0, at)
      g.gain.linearRampToValueAtTime(0.12, at + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22)
      osc.connect(g).connect(ctx.destination)
      osc.start(at)
      osc.stop(at + 0.25)
    }
    last = now
    return true
  } catch {
    return false
  }
}

/** Tests: forget the throttle and the context. */
export function resetChimeForTest(): void {
  last = -Infinity
  ctx = null
}
