// Axis maths for the Visualizer panel's spectrum: where the Hz ticks and dB gridlines go. Pure.
import { DB_CEIL, DB_FLOOR, FMAX, FMIN } from './analysis'

/** Hz labels along the spectrum's bottom edge. */
export const HZ_TICKS: readonly number[] = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 16000]

/** Position of `hz` on the log axis from FMIN to FMAX, 0..1 (clamped). Same law as the band edges, so bars and ticks line up. */
export function hzFrac(hz: number, fmin = FMIN, fmax = FMAX): number {
  if (!(hz > fmin)) return 0
  if (hz >= fmax) return 1
  return Math.log(hz / fmin) / Math.log(fmax / fmin)
}

/** The frequency at fraction `f` of the log axis. Inverse of hzFrac. */
export function fracHz(f: number, fmin = FMIN, fmax = FMAX): number {
  return fmin * Math.pow(fmax / fmin, Math.min(1, Math.max(0, f)))
}

export function hzLabel(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : String(hz)
}

export interface HzTick {
  hz: number
  label: string
  /** px from the plot's left edge. */
  x: number
}

/** Ticks placed on a plot `plotW` px wide. */
export function hzTicks(plotW: number, ticks: readonly number[] = HZ_TICKS): HzTick[] {
  return ticks.map((hz) => ({ hz, label: hzLabel(hz), x: hzFrac(hz) * plotW }))
}

/**
 * Drop the ticks whose label would touch the previous kept one. `charW` is the width of one label character in px.
 * The drawer shifts an edge label inward to keep it on the plot (`plotW`): the check uses that shifted place, so a narrow
 * plot's "16k" does not land on "10k".
 */
export function fitTicks(ticks: readonly HzTick[], charW: number, pad = charW, plotW = Infinity): HzTick[] {
  const out: HzTick[] = []
  let lastEnd = -Infinity
  for (const t of ticks) {
    const w = t.label.length * charW
    const x = Math.min(plotW - w / 2, Math.max(w / 2, t.x))
    const start = x - w / 2
    if (start >= lastEnd + pad) {
      out.push(t)
      lastEnd = x + w / 2
    }
  }
  return out
}

export interface DbLine {
  db: number
  /** 0 = bottom of the plot, 1 = top. Matches the bar level mapping (dbToLevel). */
  level: number
}

/** Gridlines every `step` dB strictly between the floor and the ceiling, plus the ceiling. Levels use the same scale as the bars. */
export function dbLines(step = 10, floor = DB_FLOOR, ceil = DB_CEIL): DbLine[] {
  const out: DbLine[] = []
  const span = ceil - floor
  for (let db = ceil; db > floor; db -= step) out.push({ db, level: (db - floor) / span })
  return out
}
