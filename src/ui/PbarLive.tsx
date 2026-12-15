// What moves in the player bar while a Station plays: the mini spectrum (or the generic indicator on an opaque stream),
// the cell spinner while tuning, the elapsed time, and the title marquee. Terminal style: stepped cells, Theme colours.
// prefers-reduced-motion: no bars, no spinner, no scrolling; a static `▶ playing` and the elapsed time.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { NowPlaying } from '../core/types'
import { formatElapsed } from '../core/util'
import { retryLabel } from '../audio/retry'
import { GENERIC_COLS, GENERIC_TITLE, LIVE_COLS, PBAR_ROWS, PHONE_COLS, PHONE_ROWS, PbarBars } from '../viz/pbar'
import { register } from '../viz/scheduler'
import {
  ElapsedClock,
  MARQUEE_SEP,
  MARQUEE_STEP_MS,
  SPINNER,
  SPINNER_MS,
  marqueeOffset,
  marqueePeriod,
  reducedMotion,
} from './pbarMotion'

/** Re-render the caller every `ms` while `on`. */
function useTick(ms: number, on: boolean): void {
  const [, set] = useState(0)
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => set((n) => (n + 1) & 0xffff), ms)
    return () => clearInterval(id)
  }, [ms, on])
}

/** The bars canvas. `kind` picks live or generic (a change remounts it); `frozen` holds the last levels, muted. */
function PbarCanvas(props: { kind: 'live' | 'generic'; cols: number; rows: number; frozen: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const frozen = useRef(props.frozen)
  frozen.current = props.frozen
  const job = useRef<PbarBars | null>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let b: PbarBars
    try {
      b = new PbarBars(canvas, props.kind === 'generic' ? GENERIC_COLS : props.cols, { mode: () => props.kind, frozen: () => frozen.current }, props.rows)
    } catch {
      return
    }
    job.current = b
    const off = register(b)
    return () => {
      job.current = null
      off()
    }
  }, [props.kind, props.cols, props.rows])
  useEffect(() => {
    job.current?.touch()
  }, [props.frozen])
  const cols = props.kind === 'generic' ? GENERIC_COLS : props.cols
  return <canvas ref={ref} class="mr-pbar__bars" style={{ '--cols': cols }} aria-hidden="true" />
}

function Spinner() {
  const [n, set] = useState(0)
  useEffect(() => {
    const id = setInterval(() => set((v) => v + 1), SPINNER_MS)
    return () => clearInterval(id)
  }, [])
  return <span class="mr-pbar__spin">{SPINNER[n % SPINNER.length]}</span>
}

/** Bars (or spinner or static word) plus the elapsed time. Rendered only while there is a Station and no error. */
export function LiveStrip(props: { np: NowPlaying; phone: boolean }) {
  const { np } = props
  const clock = useRef<ElapsedClock | null>(null)
  if (!clock.current) clock.current = new ElapsedClock()
  const now = Date.now()
  clock.current.sync(np.startedAt, np.state, now)
  useTick(500, np.state === 'playing' || np.state === 'reconnecting')

  const reduced = reducedMotion.value
  const paused = np.state === 'paused'
  const busy = np.state === 'loading' || np.state === 'reconnecting'
  const ms = np.state === 'loading' ? null : clock.current.read(now)
  const elapsed = ms === null ? '' : formatElapsed(ms)
  const generic = np.access !== 'cors'

  let ind
  let title: string
  if (reduced) {
    ind = <span class="mr-pbar__word">{busy ? '…' : paused ? '❚❚ paused' : '▶ playing'}</span>
    title = busy ? 'tuning' : paused ? 'paused' : 'playing'
  } else if (busy) {
    ind = <Spinner />
    title = np.state === 'loading' ? 'tuning' : retryLabel()
  } else {
    ind = <PbarCanvas kind={generic ? 'generic' : 'live'} cols={props.phone ? PHONE_COLS : LIVE_COLS} rows={props.phone ? PHONE_ROWS : PBAR_ROWS} frozen={paused} />
    title = paused ? 'paused' : generic ? GENERIC_TITLE : 'live spectrum'
  }
  return (
    <span class={`mr-pbar__live${paused ? ' is-paused' : ''}${busy ? ' is-busy' : ''}${generic && !reduced ? ' is-generic' : ''}`} data-pstate={np.state} title={title}>
      {ind}
      <span class="mr-pbar__elapsed">{elapsed}</span>
    </span>
  )
}

/**
 * The track line. When it does not fit it scrolls one cell at a time, with a `  ·  ` separator and 2 s of rest at the start of each pass.
 * `scroll` off (reduced motion, or a state line like "tuning…"): plain text, ellipsis when it does not fit.
 * `running` off (paused): the scroll holds its place.
 */
export function Marquee(props: { text: string; scroll: boolean; running: boolean; class?: string; title?: string }) {
  const outer = useRef<HTMLSpanElement>(null)
  const unit = useRef<HTMLSpanElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [tick, setTick] = useState(0)
  const scrolling = props.scroll && overflow

  const measure = () => {
    const o = outer.current
    if (!o) return
    const w = scrolling ? (unit.current?.offsetWidth ?? 0) : o.scrollWidth
    setOverflow(w > o.clientWidth + 0.5)
  }
  useLayoutEffect(measure, [props.text, props.scroll, scrolling])
  useEffect(() => {
    const o = outer.current
    if (!o || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(o)
    return () => ro.disconnect()
  }, [scrolling, props.text, props.scroll])
  useEffect(() => setTick(0), [props.text])
  useEffect(() => {
    if (!scrolling || !props.running) return
    const id = setInterval(() => setTick((t) => t + 1), MARQUEE_STEP_MS)
    return () => clearInterval(id)
  }, [scrolling, props.running])

  const shift = scrolling ? marqueeOffset(tick, marqueePeriod(props.text)) : 0
  return (
    <span ref={outer} class={`mr-marq${props.class ? ` ${props.class}` : ''}`} title={props.title ?? (overflow ? props.text : undefined)} data-scrolling={scrolling ? '1' : undefined}>
      {scrolling ? (
        <span class="mr-marq__in" style={{ transform: `translateX(-${shift}ch)` }} data-shift={shift}>
          <span ref={unit}>{props.text}</span>
          <span aria-hidden="true">{MARQUEE_SEP}</span>
          <span aria-hidden="true">{props.text}</span>
        </span>
      ) : (
        props.text
      )}
    </span>
  )
}
