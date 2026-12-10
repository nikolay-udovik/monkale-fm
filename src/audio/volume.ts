// Volume maths shared by keys, `:vol`, the status-line meter and the sliders. Pure, so it is unit-tested.
import { clamp } from '../core/util'

/** One key press or `+`/`-` click moves the volume by this much (0..1). */
export const VOLUME_STEP = 0.05

/** Coerce to 0..1, whole percent. Non-numbers become 0. */
export function normVolume(v: number): number {
  return Math.round(clamp(Number.isFinite(v) ? v : 0, 0, 1) * 100) / 100
}

/** Volume after moving by `delta` (0..1 units), whole percent. Works from the stored volume, also while muted. */
export function stepVolumeValue(current: number, delta: number): number {
  return normVolume((Number.isFinite(current) ? current : 0) + delta)
}

/** The level the Listener hears: 0 while muted. */
export function effectiveVolume(volume: number, muted: boolean): number {
  return muted ? 0 : normVolume(volume)
}

/** `vol 60%`, or `muted`. */
export function volumeText(volume: number, muted: boolean): string {
  return muted ? 'muted' : `vol ${Math.round(normVolume(volume) * 100)}%`
}

export type VolumeArg = { ok: true; volume: number } | { ok: false; error: string }

/** The argument of `:vol`: `60`, `60%`, `+10`, `-10`. Relative values are percentage points of `current` (0..1). */
export function parseVolumeArg(arg: string, current: number): VolumeArg {
  const raw = arg.trim().replace(/%$/, '')
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n)) return { ok: false, error: `volume must be a number 0-100, got '${arg}'` }
  const rel = raw.startsWith('+') || raw.startsWith('-')
  return { ok: true, volume: normVolume((rel ? Math.round(current * 100) + n : n) / 100) }
}

/** Pointer position across a meter (left edge, width, both in px) as a 0..1 volume, snapped to `steps` notches. */
export function volumeFromPointer(x: number, left: number, width: number, steps = 20): number {
  if (!(width > 0)) return 0
  const f = clamp((x - left) / width, 0, 1)
  return normVolume(Math.round(f * steps) / steps)
}

/** A wheel notch over a volume control: up (negative deltaY) is louder. 0 for no movement. */
export function wheelVolumeDelta(deltaY: number): number {
  return deltaY < 0 ? VOLUME_STEP : deltaY > 0 ? -VOLUME_STEP : 0
}
