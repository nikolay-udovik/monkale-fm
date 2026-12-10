// One requestAnimationFrame loop for every Visualizer canvas.
// Each canvas has its own fps cap; hidden documents and off-screen canvases are skipped.
import { signal } from '@preact/signals'
import { settings } from '../core/store'
import { log } from '../core/log'

export interface Job {
  canvas: HTMLCanvasElement
  /** Current fps cap; read each frame so settings changes apply at once. */
  fps(): number
  /** Canvas backing-store size changed (device px). */
  resize(wDev: number, hDev: number, dpr: number): void
  /** Draw one frame. `dt` in seconds. */
  draw(now: number, dt: number): void
  /** Optional: this frame's draw time in ms, for self-limiting. */
  cost?(ms: number): void
}

export interface VizStats {
  /** Measured loop frames per second. */
  fps: number
  /** Mean total draw time per frame, ms. */
  costMs: number
  canvases: number
}

/** Updated twice a second, only while settings.showFps is on. */
export const vizStats = signal<VizStats>({ fps: 0, costMs: 0, canvases: 0 })

interface Entry {
  job: Job
  last: number
  visible: boolean
  sized: boolean
  ro: ResizeObserver | null
  io: IntersectionObserver | null
}

const entries: Entry[] = []
let raf = 0
let statFrames = 0
let statCost = 0
let statSince = 0

/** Most device pixels one canvas may have: big canvases (full screen on a 4K display) get a lower DPR, small ones keep the real one. */
export const MAX_CANVAS_PX = 6_000_000
export const MAX_DPR = 4

export function dprNow(): number {
  return Math.min(MAX_DPR, Math.max(1, globalThis.devicePixelRatio || 1))
}

/** The DPR a canvas of `cssW` x `cssH` CSS px is drawn at: the display's, lowered only to stay under MAX_CANVAS_PX. */
export function dprFor(cssW: number, cssH: number, dpr: number = dprNow()): number {
  const area = cssW * cssH
  if (area <= 0 || area * dpr * dpr <= MAX_CANVAS_PX) return dpr
  return Math.max(1, Math.sqrt(MAX_CANVAS_PX / area))
}

function anyActive(): boolean {
  for (let i = 0; i < entries.length; i++) if (entries[i].visible && entries[i].sized) return true
  return false
}

function ensureLoop(): void {
  if (raf || typeof document === 'undefined' || document.hidden || !anyActive()) return
  raf = requestAnimationFrame(tick)
}

function publishStats(now: number): void {
  if (statSince === 0) {
    statSince = now
    return
  }
  const span = now - statSince
  if (span < 500) return
  if (settings.peek().showFps && statFrames > 0) {
    vizStats.value = {
      fps: Math.round((statFrames * 1000) / span),
      costMs: Math.round((statCost / statFrames) * 100) / 100,
      canvases: entries.length,
    }
  }
  statFrames = 0
  statCost = 0
  statSince = now
}

function tick(now: number): void {
  raf = 0
  let drew = false
  let cost = 0
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    if (!e.visible || !e.sized) continue
    const interval = 1000 / Math.max(1, e.job.fps())
    const since = now - e.last
    if (since < interval - 2) continue
    // Keep the cadence on the frame grid; a slightly early frame (within the slack) just restarts the clock.
    e.last = e.last === 0 || since > interval * 2 || since < interval ? now : now - (since % interval)
    const t0 = performance.now()
    try {
      e.job.draw(now, Math.min(0.25, since / 1000))
    } catch (err) {
      log('viz', `draw failed: ${err instanceof Error ? err.message : String(err)}`, 'error')
      e.visible = false
    }
    const took = performance.now() - t0
    cost += took
    e.job.cost?.(took)
    drew = true
  }
  if (drew) {
    statFrames++
    statCost += cost
  }
  publishStats(now)
  ensureLoop()
}

function onVisibility(): void {
  if (document.hidden) {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  } else {
    statSince = 0
    ensureLoop()
  }
}

let wired = false
function wire(): void {
  if (wired || typeof document === 'undefined') return
  wired = true
  document.addEventListener('visibilitychange', onVisibility)
}

/** Add a canvas to the loop. Returns the unregister function. */
export function register(job: Job): () => void {
  wire()
  const e: Entry = { job, last: 0, visible: true, sized: false, ro: null, io: null }

  const measure = (entries?: ResizeObserverEntry[]): void => {
    const cssW = job.canvas.clientWidth
    const cssH = job.canvas.clientHeight
    const dpr = dprFor(cssW, cssH)
    let w = Math.round(cssW * dpr)
    let h = Math.round(cssH * dpr)
    // The browser's own device-pixel size of the box: exact at fractional DPRs and page zoom, so nothing is resampled.
    // Trusted only when it agrees with CSS size x DPR (some emulated displays report CSS pixels here).
    const dp = entries?.[entries.length - 1]?.devicePixelContentBoxSize?.[0]
    if (dp && dpr === dprNow() && Math.abs(dp.inlineSize - w) <= 2 && Math.abs(dp.blockSize - h) <= 2) {
      w = dp.inlineSize
      h = dp.blockSize
    }
    if (w < 2 || h < 2) {
      e.sized = false
      return
    }
    if (job.canvas.width !== w || job.canvas.height !== h) {
      job.canvas.width = w
      job.canvas.height = h
    }
    job.resize(w, h, dpr)
    e.sized = true
    e.last = 0
    ensureLoop()
  }

  if (typeof ResizeObserver !== 'undefined') {
    e.ro = new ResizeObserver((list) => measure(list))
    try {
      e.ro.observe(job.canvas, { box: 'device-pixel-content-box' })
    } catch {
      e.ro.observe(job.canvas) // Safari and old Firefox: no device-pixel box
    }
  }
  if (typeof IntersectionObserver !== 'undefined') {
    e.io = new IntersectionObserver((list) => {
      const last = list[list.length - 1]
      if (!last) return
      e.visible = last.isIntersecting
      if (e.visible) {
        e.last = 0
        ensureLoop()
      }
    })
    e.io.observe(job.canvas)
  }
  entries.push(e)
  measure()
  log('viz', `canvas registered (${entries.length} active)`, 'debug')

  return () => {
    e.ro?.disconnect()
    e.io?.disconnect()
    const i = entries.indexOf(e)
    if (i >= 0) entries.splice(i, 1)
    if (entries.length === 0 && raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }
}
