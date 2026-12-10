// VU: twin analog VU meters, L and R, in the style of a hi-fi deck (original code, no borrowed art). Each meter is an arc scale
// from -20 to +3 VU drawn in text cells, with tick marks, a red zone above 0 VU, a needle drawn as a cell line from the pivot
// and a peak lamp that lights on clipping and holds for a second. The needle follows classic VU ballistics: a damped second-order
// response that reaches 99% in about 300 ms, overshoots by 1.5% and glides back. The scale is linear in voltage, as on a real
// meter, so 0 VU sits at about 71% of the arc. Colours: muted and fg for the scale, error for the red zone and the lamp.
//
// Reads the stereo frame (`needs: 'stereo'`). A mono source arrives with L equal to R: both meters then read the same signal and
// the mode says so. prefers-reduced-motion keeps the needles but removes the overshoot and slows them (a critically damped,
// gentler response), so nothing swings past its mark.
import {
  VU_CLIP,
  VU_MAJOR,
  VU_TICKS,
  VuNeedle,
  lampStep,
  reducedMotionQuery,
  rmsToVuPos,
  vuAngle,
  vuPosition,
} from '../classic'
import type { Grid } from '../cells'
import type { Pal } from '../types'
import { defineViz } from './types'

/** Half the sweep of the scale, radians from straight up. About 54 degrees each way. */
const SWEEP = 0.95
/** Samples read per channel per frame, at most. */
const MAX_SAMPLES = 512
/** Gentler needle for prefers-reduced-motion: no overshoot. */
const CALM_OMEGA = 5

interface State {
  left: VuNeedle
  right: VuNeedle
  lampL: number
  lampR: number
  reduced: MediaQueryList | null
}

export default defineViz<State>({
  id: 'vu',
  label: 'vu',
  description: 'Twin analog VU meters, L and R: arc scale, red zone, needles with real VU ballistics and peak lamps.',
  needs: 'stereo',
  order: 190,
  init: () => ({ left: new VuNeedle(), right: new VuNeedle(), lampL: 0, lampR: 0, reduced: reducedMotionQuery() }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, font } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    const pal = frame.pal
    const dt = frame.dt
    const reduced = s.reduced !== null && s.reduced.matches

    // Level of each channel: RMS for the needle, sample peak for the lamp.
    const n = Math.min(frame.samples, frame.left.length, frame.right.length)
    const stride = n > MAX_SAMPLES ? Math.floor(n / MAX_SAMPLES) : 1
    let sqL = 0
    let sqR = 0
    let pkL = 0
    let pkR = 0
    let cnt = 0
    for (let i = 0; i < n; i += stride) {
      const l = frame.left[i]
      const r = frame.right[i]
      sqL += l * l
      sqR += r * r
      const a = l < 0 ? -l : l
      const b = r < 0 ? -r : r
      if (a > pkL) pkL = a
      if (b > pkR) pkR = b
      cnt++
    }
    const rmsL = cnt > 0 ? Math.sqrt(sqL / cnt) : 0
    const rmsR = cnt > 0 ? Math.sqrt(sqR / cnt) : 0
    if (reduced) {
      s.left.step(rmsToVuPos(rmsL), dt, CALM_OMEGA, 1)
      s.right.step(rmsToVuPos(rmsR), dt, CALM_OMEGA, 1)
    } else {
      s.left.step(rmsToVuPos(rmsL), dt)
      s.right.step(rmsToVuPos(rmsR), dt)
    }
    s.lampL = lampStep(s.lampL, pkL >= VU_CLIP, dt)
    s.lampR = lampStep(s.lampR, pkR >= VU_CLIP, dt)

    g.font = font
    g.textBaseline = 'middle'
    g.textAlign = 'center'

    const mw = Math.max(1, Math.floor((cols - 1) / 2))
    drawMeter(g, grid, pal, 0, mw, rows, s.left.pos, s.lampL > 0, 'L')
    drawMeter(g, grid, pal, cols - mw, mw, rows, s.right.pos, s.lampR > 0, 'R')

    if (!frame.stereo && frame.samples > 0 && rows >= 6) {
      g.fillStyle = pal.muted
      g.fillText('mono source: L = R', ox + (cols * cw) / 2, oy + ch / 2)
    }
    g.textBaseline = 'alphabetic'
    g.textAlign = 'start'
  },
})

/** Fill the text cell that holds the grid-relative point (x, y) in px. Points off the grid are skipped. */
function pushCell(g: CanvasRenderingContext2D, grid: Grid, x: number, y: number): void {
  const c = Math.floor(x / grid.cw)
  const r = Math.floor(y / grid.ch)
  if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return
  g.rect(grid.ox + c * grid.cw, grid.oy + r * grid.ch, grid.cw, grid.ch)
}

/** Draw a chain of cells along the ray at angle `a` (from straight up) from radius r0 to r1 around (px, py), in grid-relative px. */
function ray(g: CanvasRenderingContext2D, grid: Grid, px: number, py: number, a: number, r0: number, r1: number, step: number): void {
  const sa = Math.sin(a)
  const ca = Math.cos(a)
  const len = r1 - r0
  const k = Math.max(1, Math.ceil(len / step))
  for (let j = 0; j <= k; j++) {
    const r = r0 + (len * j) / k
    pushCell(g, grid, px + sa * r, py - ca * r)
  }
}

function drawMeter(g: CanvasRenderingContext2D, grid: Grid, pal: Pal, x0: number, mw: number, h: number, pos: number, lamp: boolean, name: string): void {
  const { cw, ch, ox, oy } = grid
  const cx = (x0 + mw / 2) * cw
  const step = 0.5 * Math.min(cw, ch)
  // Radius: bounded by the height (a label row, a pivot row, a top row) and by the width (room for the labels).
  const rx = (mw * cw) / 2 - 2.5 * cw
  const ry = (h - 3) * ch
  const R = Math.min(rx / Math.sin(SWEEP), ry)
  const live = R >= 2 * ch
  let pivotRow = h - 2
  if (live) {
    const used = Math.ceil(R / ch) + 3
    const yoff = Math.max(0, Math.floor((h - used) / 2))
    pivotRow = yoff + 1 + Math.ceil(R / ch)
  }
  const cy = (pivotRow + 0.5) * ch
  const labelRow = Math.min(h - 1, pivotRow + 1)

  if (live) {
    const red = vuPosition(0)
    // Arc: muted up to 0 VU, error beyond it.
    const arcN = Math.max(8, Math.ceil((2 * SWEEP * R) / step))
    g.fillStyle = pal.muted
    g.beginPath()
    for (let j = 0; j <= arcN; j++) {
      const p = j / arcN
      if (p > red) break
      const a = vuAngle(p, SWEEP)
      pushCell(g, grid, cx + Math.sin(a) * R, cy - Math.cos(a) * R)
    }
    g.fill()
    g.fillStyle = pal.error
    g.beginPath()
    for (let j = 0; j <= arcN; j++) {
      const p = j / arcN
      if (p <= red) continue
      const a = vuAngle(p, SWEEP)
      pushCell(g, grid, cx + Math.sin(a) * R, cy - Math.cos(a) * R)
    }
    g.fill()

    // Ticks, inward from the arc: majors two cells long, minors one. Three flat colours, three fills.
    for (let pass = 0; pass < 3; pass++) {
      g.fillStyle = pass === 0 ? pal.muted : pass === 1 ? pal.fg : pal.error
      g.beginPath()
      for (let t = 0; t < VU_TICKS.length; t++) {
        const db = VU_TICKS[t]
        const p = vuPosition(db)
        const major = isMajor(db)
        const inRed = db > 0
        const want = inRed ? 2 : major ? 1 : 0
        if (want !== pass) continue
        const len = major ? 2.2 * ch : 1.1 * ch
        ray(g, grid, cx, cy, vuAngle(p, SWEEP), R - len, R - 0.4 * ch, step)
      }
      g.fill()
    }

    // Scale numbers, outside the arc, on the majors.
    for (let t = 0; t < VU_MAJOR.length; t++) {
      const db = VU_MAJOR[t]
      const a = vuAngle(vuPosition(db), SWEEP)
      const rr = R + 1.3 * ch + Math.abs(Math.sin(a)) * 1.2 * cw
      g.fillStyle = db > 0 ? pal.error : pal.muted
      g.fillText(LABELS[t], ox + cx + Math.sin(a) * rr, oy + cy - Math.cos(a) * rr)
    }

    // The needle: a cell line from the pivot, fg.
    g.fillStyle = pal.fg
    g.beginPath()
    ray(g, grid, cx, cy, vuAngle(pos, SWEEP), 0, R * 0.94, step)
    g.fill()
  } else {
    // Too small for a dial: a needle on a short scale.
    g.fillStyle = pal.fg
    g.beginPath()
    const a = vuAngle(pos, SWEEP)
    ray(g, grid, cx, cy, a, 0, Math.max(ch, 0.6 * (mw * cw) / 2), step)
    g.fill()
  }
  // Pivot cell.
  g.fillStyle = pal.fg
  g.beginPath()
  pushCell(g, grid, cx, cy)
  g.fill()

  // Label row: channel letter, scale name, peak lamp.
  const ly = oy + labelRow * ch + ch / 2
  g.fillStyle = pal.fg
  g.fillText(name, ox + (x0 + 1) * cw + cw / 2, ly)
  if (mw >= 12) {
    g.fillStyle = pal.muted
    g.fillText('VU', ox + cx, ly)
    g.fillText('PK', ox + (x0 + mw - 4) * cw + cw / 2, ly)
  }
  g.fillStyle = lamp ? pal.error : pal.border
  g.fillText(lamp ? '●' : '○', ox + (x0 + mw - 2) * cw + cw / 2, ly)
}

const LABELS: readonly string[] = ['-20', '-10', '-5', '0', '+3']

function isMajor(db: number): boolean {
  for (let i = 0; i < VU_MAJOR.length; i++) if (VU_MAJOR[i] === db) return true
  return false
}
