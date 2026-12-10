import { describe, expect, it } from 'vitest'
import {
  BAR_FALL_TAU,
  CAMERA_DIST,
  CYCLE_SECONDS,
  MAX_RADIUS,
  MORPH_BEATS,
  MORPH_SECONDS,
  ParticlePool,
  RIPPLE_MAX,
  SHAPE_COUNT,
  SHAPE_RADIUS,
  SWELL_MAX,
  ShapeCycle,
  VU_CLIP,
  VU_LAMP_HOLD,
  VU_MAX_POS,
  VuNeedle,
  beatStrength,
  bucketCells,
  depthShade,
  fillShape,
  fitFocal,
  foldAngle,
  lampStep,
  perspectiveScale,
  rmsToVuPos,
  smooth01,
  stampCell,
  vuAngle,
  vuPosition,
  wedgeAngle,
  wedgeCount,
  PEAK_GRAVITY,
  PEAK_HOLD,
  barLayout,
  mapBars,
  quantise,
  rampBucket,
  spinDirection,
  stepBar,
  stepPeaks,
  stepsPerRow,
  warpBlock,
  warpStep,
} from './classic'

describe('barLayout', () => {
  it('fits one-cell bars with one-cell gaps and centres them', () => {
    expect(barLayout(80, 96)).toEqual({ n: 40, x0: 0 })
    expect(barLayout(81, 96)).toEqual({ n: 41, x0: 0 })
    const l = barLayout(100, 30)
    expect(l.n).toBe(30)
    expect(l.x0).toBe(Math.floor((100 - 59) / 2))
  })
  it('always keeps at least one bar, and never overflows the width', () => {
    expect(barLayout(1, 96).n).toBe(1)
    expect(barLayout(0, 0).n).toBe(1)
    for (const cols of [2, 3, 7, 40, 200]) {
      const { n, x0 } = barLayout(cols, 96)
      expect(x0 + 2 * n - 1).toBeLessThanOrEqual(Math.max(cols, 1))
    }
  })
})

describe('mapBars', () => {
  const bands = new Float32Array(96)
  it('takes the loudest band of each slice when there are fewer bars than bands', () => {
    bands.fill(0)
    bands[0] = 0.4
    bands[50] = 0.9
    bands[95] = 0.7
    const out = new Float32Array(24)
    mapBars(bands, 96, out, 24)
    expect(out[0]).toBeCloseTo(0.4)
    expect(out[Math.floor((50 * 24) / 96)]).toBeCloseTo(0.9)
    expect(out[23]).toBeCloseTo(0.7)
    expect(Math.max(...out)).toBeCloseTo(0.9)
  })
  it('puts every band in some bar: the loudest band always shows', () => {
    for (const n of [1, 7, 33, 64, 96]) {
      for (const k of [0, 13, 47, 95]) {
        bands.fill(0)
        bands[k] = 1
        const out = new Float32Array(n)
        mapBars(bands, 96, out, n)
        expect(Math.max(...out), `n=${n} band=${k}`).toBe(1)
      }
    }
  })
  it('keeps low bands left and high bands right (log order), and blends when there are more bars than bands', () => {
    for (let i = 0; i < 96; i++) bands[i] = i / 95
    const out = new Float32Array(200)
    mapBars(bands, 96, out, 200)
    for (let i = 1; i < 200; i++) expect(out[i]).toBeGreaterThanOrEqual(out[i - 1] - 1e-6)
    expect(out[0]).toBeCloseTo(0)
    expect(out[199]).toBeCloseTo(1)
  })
})

describe('bar dynamics', () => {
  it('rises almost at once and falls slowly and smoothly', () => {
    const up = stepBar(0, 1, 1 / 30)
    expect(up).toBeGreaterThan(0.7)
    const down = stepBar(1, 0, 1 / 30)
    expect(down).toBeGreaterThan(0.8)
    expect(down).toBeLessThan(1)
    let v = 1
    let prev = 2
    for (let i = 0; i < 30; i++) {
      v = stepBar(v, 0, 1 / 30)
      expect(v).toBeLessThan(prev)
      prev = v
    }
    expect(v).toBeCloseTo(Math.exp(-1 / BAR_FALL_TAU), 1)
  })
  it('is frame-rate independent and never overshoots', () => {
    let a = 1
    for (let i = 0; i < 60; i++) a = stepBar(a, 0.2, 1 / 60)
    let b = 1
    for (let i = 0; i < 15; i++) b = stepBar(b, 0.2, 1 / 15)
    expect(a).toBeCloseTo(b, 5)
    expect(stepBar(0.5, 0.5, 0.1)).toBe(0.5)
    expect(stepBar(0.1, 0.9, 10)).toBeLessThanOrEqual(0.9)
  })
})

describe('stepPeaks (peak dots under gravity)', () => {
  const peak = new Float32Array(2)
  const vel = new Float32Array(2)
  const hold = new Float32Array(2)
  it('jumps to a louder bar and holds, then accelerates down', () => {
    peak.fill(0)
    vel.fill(0)
    hold.fill(0)
    stepPeaks(peak, vel, hold, [0.8, 0.3], 2, 1 / 30)
    expect(peak[0]).toBeCloseTo(0.8)
    expect(peak[1]).toBeCloseTo(0.3)
    // The bar drops to 0; the dot holds for PEAK_HOLD seconds.
    const low = [0, 0]
    let t = 0
    while (t < PEAK_HOLD - 0.1) {
      stepPeaks(peak, vel, hold, low, 2, 1 / 30)
      t += 1 / 30
    }
    expect(peak[0]).toBeCloseTo(0.8)
    // After the hold it falls, and each step falls farther than the one before (gravity).
    let prev = peak[0]
    let lastDrop = 0
    let steps = 0
    for (let i = 0; i < 40 && peak[0] > 0; i++) {
      stepPeaks(peak, vel, hold, low, 2, 1 / 30)
      const drop = prev - peak[0]
      if (drop > 0 && peak[0] > 0.01) {
        expect(drop).toBeGreaterThan(lastDrop - 1e-6)
        lastDrop = drop
        steps++
      }
      prev = peak[0]
    }
    expect(steps).toBeGreaterThan(5)
    expect(lastDrop).toBeCloseTo(PEAK_GRAVITY * (1 / 30) * (1 / 30) * steps, 2) // v = g t, so a step falls g dt^2 per step so far
  })
  it('never sinks below the bar and stops on it', () => {
    peak.fill(0.5)
    vel.fill(0)
    hold.fill(0)
    for (let i = 0; i < 300; i++) {
      stepPeaks(peak, vel, hold, [0.2, 0.45], 2, 1 / 30)
      expect(peak[0]).toBeGreaterThanOrEqual(0.2 - 1e-6)
      expect(peak[1]).toBeGreaterThanOrEqual(0.45 - 1e-6)
    }
    expect(peak[0]).toBeCloseTo(0.2)
    expect(peak[1]).toBeCloseTo(0.45)
  })
  it('only touches the first n entries', () => {
    peak.fill(0.3)
    vel.fill(0)
    hold.fill(0)
    stepPeaks(peak, vel, hold, [1, 1], 1, 0.1)
    expect(peak[0]).toBe(1)
    expect(peak[1]).toBeCloseTo(0.3, 6)
  })
})

describe('quantising', () => {
  it('rounds a level to whole steps and clamps', () => {
    expect(quantise(0.5, 16)).toBe(8)
    expect(quantise(-1, 16)).toBe(0)
    expect(quantise(2, 16)).toBe(16)
  })
  it('gives at least 16 levels on any canvas', () => {
    for (const rows of [1, 2, 3, 4, 10, 40]) expect(rows * stepsPerRow(rows, 16)).toBeGreaterThanOrEqual(16)
  })
})

describe('warpStep', () => {
  const COLS = 21
  const ROWS = 11
  const mk = () => new Float32Array(COLS * ROWS)
  const at = (b: Float32Array, c: number, r: number) => b[r * COLS + c]
  const cc = (COLS - 1) / 2
  const cr = (ROWS - 1) / 2

  it('is the identity at zoom 1, no turn, no decay', () => {
    const src = mk()
    for (let i = 0; i < src.length; i++) src[i] = (i * 37 % 100) / 100
    const dst = mk()
    warpStep(src, dst, COLS, ROWS, 2, 1, 0, 1, true)
    for (let i = 0; i < src.length; i++) expect(dst[i]).toBeCloseTo(src[i], 5)
  })
  it('moves content outward when zooming in, and decays it', () => {
    const src = mk()
    src[cr * COLS + (cc + 4)] = 1
    const dst = mk()
    warpStep(src, dst, COLS, ROWS, 2, 2, 0, 0.5, false)
    // A source cell 4 to the right of centre appears 8 to the right at zoom 2 (out of range here: 8 > 10 is not), value decayed.
    expect(at(dst, cc + 8, cr)).toBeCloseTo(0.5)
    expect(at(dst, cc + 4, cr)).toBe(0)
  })
  it('turns about the centre in true (aspect-corrected) distance', () => {
    const src = mk()
    // A quarter turn: a point 6 cells right moves to 6 cell-widths below = 3 rows (aspect 2: a row is two cell-widths).
    src[cr * COLS + (cc + 6)] = 1
    const dst = mk()
    warpStep(src, dst, COLS, ROWS, 2, 1, -Math.PI / 2, 1, false)
    let best = -1
    let bc = 0
    let brr = 0
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (at(dst, c, r) > best) { best = at(dst, c, r); bc = c; brr = r }
    expect(best).toBeCloseTo(1)
    expect(Math.abs(bc - cc)).toBeLessThanOrEqual(1) // a row is two cells wide, so the nearest cell may be one column off
    expect(brr).toBe(cr - 3)
  })
  it('reads nothing outside the buffer: out-of-range samples are 0, values stay finite and within 0..max*decay', () => {
    const src = mk()
    src.fill(1)
    const dst = mk()
    for (const [zoom, ang, smooth] of [[0.5, 0.3, true], [1.7, -2.5, true], [1, 1, false], [3, Math.PI, true], [0.2, 0, false]] as const) {
      dst.fill(7)
      warpStep(src, dst, COLS, ROWS, 2, zoom, ang, 0.9, smooth)
      for (let i = 0; i < dst.length; i++) {
        expect(Number.isFinite(dst[i])).toBe(true)
        expect(dst[i]).toBeGreaterThanOrEqual(0)
        expect(dst[i]).toBeLessThanOrEqual(0.9 + 1e-6)
      }
    }
    // Zooming out to a fifth leaves the far corners empty.
    warpStep(src, dst, COLS, ROWS, 2, 0.2, 0, 1, true)
    expect(at(dst, 0, 0)).toBe(0)
    expect(at(dst, COLS - 1, ROWS - 1)).toBe(0)
    expect(at(dst, cc, cr)).toBeGreaterThan(0.9)
  })
  it('handles a 1 x 1 buffer', () => {
    const a = new Float32Array([1])
    const b = new Float32Array(1)
    warpStep(a, b, 1, 1, 2, 1.5, 0.4, 0.8, true)
    expect(b[0]).toBeCloseTo(0.8)
  })
})

describe('warp helpers', () => {
  it('flips the spin every N beats', () => {
    expect([0, 3, 4, 7, 8, 12].map((b) => spinDirection(b, 4))).toEqual([1, 1, -1, -1, 1, -1])
  })
  it('picks a block size that keeps the buffer under the cap', () => {
    expect(warpBlock(120, 40, 14000)).toBe(1)
    const k = warpBlock(400, 120, 14000)
    expect(k).toBeGreaterThan(1)
    expect(Math.ceil(400 / k) * Math.ceil(120 / k)).toBeLessThanOrEqual(14000)
  })
  it('buckets intensity 0 (not drawn) to levels-1', () => {
    expect(rampBucket(0, 12, 0.07)).toBe(0)
    expect(rampBucket(0.07, 12, 0.07)).toBe(0)
    expect(rampBucket(0.08, 12, 0.07)).toBe(1)
    expect(rampBucket(1, 12, 0.07)).toBe(11)
    expect(rampBucket(5, 12, 0.07)).toBe(11)
    expect(rampBucket(NaN, 12, 0.07)).toBe(0)
  })
})

describe('VU scale', () => {
  it('is linear in voltage: +3 at the end, 0 VU near 71%, -20 near 7%', () => {
    expect(vuPosition(3)).toBeCloseTo(1, 6)
    expect(vuPosition(0)).toBeCloseTo(0.7079, 3)
    expect(vuPosition(-20)).toBeCloseTo(0.0708, 3)
    let prev = 0
    for (const db of [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3]) {
      expect(vuPosition(db)).toBeGreaterThan(prev)
      prev = vuPosition(db)
    }
  })
  it('puts the reference level at 0 VU and caps the target', () => {
    expect(rmsToVuPos(0)).toBe(0)
    expect(rmsToVuPos(Math.pow(10, -12 / 20))).toBeCloseTo(vuPosition(0), 6)
    expect(rmsToVuPos(1)).toBe(VU_MAX_POS)
  })
  it('sweeps the needle from -sweep to +sweep', () => {
    expect(vuAngle(0, 0.9)).toBeCloseTo(-0.9)
    expect(vuAngle(1, 0.9)).toBeCloseTo(0.9)
    expect(vuAngle(0.5, 0.9)).toBeCloseTo(0)
  })
})

describe('VuNeedle ballistics', () => {
  const run = (target: number, secs: number, dt = 1 / 100) => {
    const n = new VuNeedle()
    let first99 = -1
    let max = 0
    for (let t = 0; t < secs; t += dt) {
      n.step(target, dt)
      if (first99 < 0 && n.pos >= 0.99 * target) first99 = t + dt
      if (n.pos > max) max = n.pos
    }
    return { n, first99, max }
  }
  it('reaches 99% of a step in about 300 ms', () => {
    const { first99 } = run(0.7, 1)
    expect(first99).toBeGreaterThan(0.25)
    expect(first99).toBeLessThan(0.36)
  })
  it('overshoots slightly (about 1.5%) and then settles', () => {
    const { n, max } = run(0.7, 3)
    expect(max).toBeGreaterThan(0.7 * 1.005)
    expect(max).toBeLessThan(0.7 * 1.03)
    expect(n.pos).toBeCloseTo(0.7, 3)
  })
  it('returns smoothly to zero when the signal stops, without going below it', () => {
    const n = new VuNeedle()
    for (let i = 0; i < 100; i++) n.step(0.7, 0.01)
    let prev = n.pos
    for (let i = 0; i < 300; i++) {
      n.step(0, 0.01)
      expect(n.pos).toBeGreaterThanOrEqual(0)
      expect(n.pos).toBeLessThanOrEqual(prev + 1e-3)
      prev = n.pos
    }
    expect(n.pos).toBeLessThan(0.01)
  })
  it('is independent of the frame rate (exact step) and stable at huge dt', () => {
    const a = new VuNeedle()
    for (let i = 0; i < 60; i++) a.step(0.5, 1 / 60)
    const b = new VuNeedle()
    for (let i = 0; i < 15; i++) b.step(0.5, 1 / 15)
    expect(a.pos).toBeCloseTo(b.pos, 6)
    const c = new VuNeedle()
    c.step(0.9, 0.25)
    c.step(0.9, 10)
    expect(Number.isFinite(c.pos)).toBe(true)
    expect(c.pos).toBeCloseTo(0.9, 4)
  })
  it('never passes its stops, and a critically damped needle does not overshoot', () => {
    const n = new VuNeedle()
    n.step(5, 0.1)
    for (let i = 0; i < 20; i++) n.step(5, 0.05)
    expect(n.pos).toBeLessThanOrEqual(VU_MAX_POS)
    const c = new VuNeedle()
    let max = 0
    for (let i = 0; i < 300; i++) {
      c.step(0.6, 0.01, 5, 1)
      max = Math.max(max, c.pos)
    }
    expect(max).toBeLessThanOrEqual(0.6 + 1e-9)
    expect(c.pos).toBeCloseTo(0.6, 2)
  })
})

describe('peak lamp', () => {
  it('lights on a hit, holds for about 1 s, then goes out', () => {
    let t = lampStep(0, true, 1 / 30)
    expect(t).toBe(VU_LAMP_HOLD)
    let secs = 0
    while (t > 0 && secs < 3) {
      t = lampStep(t, false, 1 / 30)
      secs += 1 / 30
    }
    expect(secs).toBeGreaterThan(0.95)
    expect(secs).toBeLessThan(1.1)
    expect(lampStep(0, false, 0.1)).toBe(0)
  })
  it('restarts the hold on a new hit; clipping is near full scale', () => {
    expect(lampStep(0.2, true, 0.1)).toBe(VU_LAMP_HOLD)
    expect(VU_CLIP).toBeGreaterThan(0.9)
    expect(VU_CLIP).toBeLessThan(1)
  })
})

describe('3D shapes and projection (superscope)', () => {
  const N = 960
  const pts = new Float32Array(N * 3)
  it('every shape has the same point count and stays inside the unit sphere', () => {
    for (let k = 0; k < SHAPE_COUNT; k++) {
      fillShape(k, pts, N)
      let max = 0
      for (let i = 0; i < N; i++) {
        const x = pts[i * 3]
        const y = pts[i * 3 + 1]
        const z = pts[i * 3 + 2]
        expect(Number.isFinite(x + y + z), `shape ${k} point ${i}`).toBe(true)
        max = Math.max(max, Math.hypot(x, y, z))
      }
      expect(max, `shape ${k}`).toBeLessThanOrEqual(SHAPE_RADIUS + 1e-6)
      expect(max, `shape ${k} fills the space`).toBeGreaterThan(0.85)
    }
  })
  it('the largest radius with full swell and ripple is bounded and sits in front of the camera', () => {
    expect(MAX_RADIUS).toBeCloseTo((1 + SWELL_MAX) * (1 + RIPPLE_MAX), 9)
    expect(MAX_RADIUS).toBeLessThan(CAMERA_DIST)
  })
  it('perspective: 1 at the centre plane, nearer is bigger, always finite', () => {
    expect(perspectiveScale(0)).toBe(1)
    expect(perspectiveScale(-1)).toBeGreaterThan(1)
    expect(perspectiveScale(1)).toBeLessThan(1)
    expect(Number.isFinite(perspectiveScale(-CAMERA_DIST))).toBe(true)
  })
  it('projected points stay inside the canvas half-extent at any rotation, at full swell', () => {
    const half = 100
    const f = fitFocal(half)
    for (let k = 0; k < SHAPE_COUNT; k++) {
      fillShape(k, pts, N)
      for (const yaw of [0, 0.7, 1.9, 3.1]) {
        for (const pitch of [0, 0.45, 1.2, -0.8]) {
          const cy = Math.cos(yaw)
          const sy = Math.sin(yaw)
          const cp = Math.cos(pitch)
          const sp = Math.sin(pitch)
          for (let i = 0; i < N; i++) {
            const x = pts[i * 3] * MAX_RADIUS
            const y = pts[i * 3 + 1] * MAX_RADIUS
            const z = pts[i * 3 + 2] * MAX_RADIUS
            const x1 = x * cy + z * sy
            const z1 = -x * sy + z * cy
            const y2 = y * cp - z1 * sp
            const z2 = y * sp + z1 * cp
            const s = perspectiveScale(z2) * f
            expect(Math.abs(x1 * s)).toBeLessThanOrEqual(half + 1e-6)
            expect(Math.abs(y2 * s)).toBeLessThanOrEqual(half + 1e-6)
          }
        }
      }
    }
  })
  it('shades nearer points brighter, from 0 to 1', () => {
    expect(depthShade(-1, 1)).toBe(1)
    expect(depthShade(1, 1)).toBe(0)
    expect(depthShade(0, 1)).toBeCloseTo(0.5)
    expect(depthShade(-5, 1)).toBe(1)
    expect(depthShade(5, 1)).toBe(0)
  })
  it('smooth01 eases from 0 to 1', () => {
    expect(smooth01(0)).toBe(0)
    expect(smooth01(1)).toBe(1)
    expect(smooth01(0.5)).toBeCloseTo(0.5)
    expect(smooth01(0.1)).toBeLessThan(0.1)
  })
})

describe('ShapeCycle', () => {
  it('holds, then morphs, and goes through every shape: about 8 s per shape', () => {
    const c = new ShapeCycle()
    const seen = new Set<number>([0])
    let t = 0
    let firstSwitch = -1
    while (t < 5 * CYCLE_SECONDS) {
      c.step(1 / 30, false)
      t += 1 / 30
      if (c.from !== 0 && firstSwitch < 0) firstSwitch = t
      seen.add(c.from)
      expect(c.t).toBeGreaterThanOrEqual(0)
      expect(c.t).toBeLessThanOrEqual(1)
    }
    expect(seen.size).toBe(SHAPE_COUNT)
    expect(firstSwitch).toBeGreaterThan(CYCLE_SECONDS - 0.2)
    expect(firstSwitch).toBeLessThan(CYCLE_SECONDS + 0.2)
  })
  it('morphs over MORPH_SECONDS', () => {
    const c = new ShapeCycle()
    let t = 0
    while (!c.morphing && t < 20) {
      c.step(1 / 30, false)
      t += 1 / 30
    }
    let m = 0
    while (c.morphing && m < 20) {
      c.step(1 / 30, false)
      m += 1 / 30
    }
    expect(m).toBeGreaterThan(MORPH_SECONDS - 0.1)
    expect(m).toBeLessThan(MORPH_SECONDS + 0.1)
  })
  it('starts the next morph early after MORPH_BEATS beats, but not at once', () => {
    const c = new ShapeCycle()
    for (let i = 0; i < MORPH_BEATS; i++) c.step(0.01, true)
    expect(c.morphing).toBe(false) // too soon after the last switch
    for (let i = 0; i < 100; i++) c.step(0.03, false)
    expect(c.morphing || c.from !== 0).toBe(true)
    const d = new ShapeCycle()
    let t = 0
    while (!d.morphing) {
      d.step(0.1, true)
      t += 0.1
    }
    expect(t).toBeLessThan(CYCLE_SECONDS - MORPH_SECONDS)
  })
  it('switches in place when reduced motion asks for it', () => {
    const c = new ShapeCycle()
    for (let i = 0; i < 400 && c.from === 0; i++) c.step(1 / 30, false, true)
    expect(c.from).toBe(1)
  })
})

describe('wedge mirroring (kaleido)', () => {
  it('folds every angle into the first wedge', () => {
    for (const n of [6, 8]) {
      const w = (2 * Math.PI) / n
      for (let a = -10; a < 10; a += 0.173) {
        const f = foldAngle(a, n)
        expect(f).toBeGreaterThanOrEqual(0)
        expect(f).toBeLessThanOrEqual(w + 1e-9)
      }
    }
  })
  it('is invariant under rotating by a wedge and under reflecting across a wedge edge', () => {
    for (const n of [6, 8]) {
      const w = (2 * Math.PI) / n
      for (let a = 0.01; a < w; a += 0.05) {
        for (let k = 0; k < n; k++) {
          // A drawn angle `a` in wedge 0 shows up at wedgeAngle(a, k, n); folding it must give `a` back.
          expect(foldAngle(wedgeAngle(a, k, n), n)).toBeCloseTo(a, 9)
        }
        expect(foldAngle(-a, n)).toBeCloseTo(a, 9) // reflection about the axis at 0
        expect(foldAngle(2 * w - a, n)).toBeCloseTo(a, 9) // and about the edge at w
      }
    }
  })
  it('places the n copies at n distinct angles, even wedges as drawn, odd ones reflected', () => {
    const n = 6
    const w = (2 * Math.PI) / n
    const a = 0.3
    expect(wedgeAngle(a, 0, n)).toBeCloseTo(a)
    expect(wedgeAngle(a, 1, n)).toBeCloseTo(2 * w - a)
    expect(wedgeAngle(a, 2, n)).toBeCloseTo(2 * w + a)
    const seen = new Set<string>()
    for (let k = 0; k < n; k++) seen.add((wedgeAngle(a, k, n) % (2 * Math.PI)).toFixed(6))
    expect(seen.size).toBe(n)
  })
  it('stamped cells mirror: the buffer is symmetric about the wedge axis', () => {
    const C = 41
    const buf = new Float32Array(C * C)
    const n = 6
    const w = (2 * Math.PI) / n
    const mid = (C - 1) / 2
    for (let q = 0; q < 40; q++) {
      const phi = 0.05 + (0.9 * w * q) / 40
      const r = 4 + q / 3
      for (let k = 0; k < n; k++) {
        const a = wedgeAngle(phi, k, n)
        stampCell(buf, C, C, mid + Math.cos(a) * r, mid + Math.sin(a) * r, 1)
      }
    }
    // Mirror across the x axis (the wedge-0 edge): (x, y) <-> (x, -y) about the centre.
    let lit = 0
    let diff = 0
    for (let y = 0; y < C; y++) {
      for (let x = 0; x < C; x++) {
        const v = buf[y * C + x]
        if (v > 0) lit++
        if (v !== buf[(C - 1 - y) * C + x]) diff++
      }
    }
    expect(lit).toBeGreaterThan(60)
    expect(diff).toBeLessThanOrEqual(Math.ceil(lit * 0.1)) // rounding of cell centres only
  })
  it('uses 6 wedges, then 8 after 24 beats, then 6 again', () => {
    expect(wedgeCount(0)).toBe(6)
    expect(wedgeCount(23)).toBe(6)
    expect(wedgeCount(24)).toBe(8)
    expect(wedgeCount(47)).toBe(8)
    expect(wedgeCount(48)).toBe(6)
  })
})

describe('stampCell and bucketCells', () => {
  it('raises a cell to a level, never lowers it, and ignores off-buffer positions', () => {
    const b = new Float32Array(12)
    stampCell(b, 4, 3, 1.2, 1.4, 0.5)
    expect(b[1 * 4 + 1]).toBe(0.5)
    stampCell(b, 4, 3, 1, 1, 0.3)
    expect(b[5]).toBe(0.5)
    stampCell(b, 4, 3, -2, 1, 1)
    stampCell(b, 4, 3, 1, 9, 1)
    expect(b.reduce((a, v) => a + v, 0)).toBeCloseTo(0.5)
  })
  it('sorts every cell into exactly one bucket', () => {
    const buf = Float32Array.from([0, 0.2, 0.5, 0.9, 1, 0.01])
    const bucket = new Uint8Array(6)
    const start = new Uint32Array(9)
    const fill = new Uint32Array(8)
    const order = new Uint32Array(6)
    bucketCells(buf, 6, 8, 0.05, false, bucket, start, fill, order)
    expect(start[8]).toBe(6)
    expect(bucket[0]).toBe(0)
    expect(bucket[5]).toBe(0)
    expect(bucket[4]).toBe(7)
    expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5])
    for (let b = 0; b < 8; b++) for (let k = start[b]; k < start[b + 1]; k++) expect(bucket[order[k]]).toBe(b)
  })
})

describe('ParticlePool', () => {
  it('spawns into dead slots and counts live particles', () => {
    const p = new ParticlePool(8)
    const a = p.spawn(1, 2, 3, 4, 1, 1)
    const b = p.spawn(5, 6, 0, 0, 1, 0.5)
    expect(a).not.toBe(b)
    expect(p.count).toBe(2)
    expect(p.x[a]).toBe(1)
    expect(p.vy[a]).toBe(4)
    expect(p.amp[b]).toBe(0.5)
    expect(p.span[a]).toBe(1)
  })
  it('never grows: a full pool recycles slots and count stays at the cap, arrays keep their length', () => {
    const p = new ParticlePool(400)
    for (let i = 0; i < 5000; i++) {
      p.spawn(i, i, 0, 0, 5, 1)
      expect(p.count).toBeLessThanOrEqual(400)
    }
    expect(p.count).toBe(400)
    for (const arr of [p.x, p.y, p.vx, p.vy, p.life, p.span, p.amp]) expect(arr.length).toBe(400)
  })
  it('kills particles when their life runs out and frees the slot', () => {
    const p = new ParticlePool(4)
    for (let i = 0; i < 4; i++) p.spawn(0, 0, 0, 0, 0.5, 1)
    expect(p.count).toBe(4)
    p.step(0.3, 0, 0)
    expect(p.count).toBe(4)
    p.step(0.3, 0, 0)
    expect(p.count).toBe(0)
    const s = p.spawn(1, 1, 0, 0, 1, 1)
    expect(p.life[s]).toBe(1)
    expect(p.count).toBe(1)
  })
  it('applies gravity (down is +y) and drag', () => {
    const p = new ParticlePool(2)
    const a = p.spawn(0, 0, 10, 0, 10, 1)
    for (let i = 0; i < 30; i++) p.step(1 / 30, 5, 0)
    expect(p.vx[a]).toBeCloseTo(10, 6)
    expect(p.vy[a]).toBeCloseTo(5, 4)
    expect(p.y[a]).toBeGreaterThan(0)
    const q = new ParticlePool(2)
    const b = q.spawn(0, 0, 10, 0, 10, 1)
    for (let i = 0; i < 30; i++) q.step(1 / 30, 0, 1)
    expect(q.vx[b]).toBeCloseTo(10 * Math.exp(-1), 4)
    expect(q.x[b]).toBeGreaterThan(0)
    expect(q.x[b]).toBeLessThan(10)
  })
  it('clear() empties the pool', () => {
    const p = new ParticlePool(5)
    for (let i = 0; i < 5; i++) p.spawn(0, 0, 0, 0, 1, 1)
    p.clear()
    expect(p.count).toBe(0)
    expect(p.life.every((v) => v === 0)).toBe(true)
  })
})

describe('beatStrength', () => {
  it('is between 0.3 and 1 and grows with the kick and the loudness', () => {
    const weak = beatStrength(0.3, 0.3, 0)
    const hard = beatStrength(0.9, 0.3, 0.6)
    expect(weak).toBeGreaterThanOrEqual(0.3)
    expect(hard).toBeLessThanOrEqual(1)
    expect(hard).toBeGreaterThan(weak)
    expect(beatStrength(1, 0, 1)).toBeLessThanOrEqual(1)
  })
})
