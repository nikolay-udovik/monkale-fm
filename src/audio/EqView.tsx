// The Equalizer, expanded over the Station page's Visualizer area (spec §30): console-style vertical sliders built from
// block characters, a response curve, a mini spectrum, the preset and profile list, the preamp and on/off. The sliders
// grow with the pane. The Station page wraps it in a titled Box.
import { useEffect, useRef, useState } from 'preact/hooks'
import { effect, signal } from '@preact/signals'
import { Badge, Btn, WinKey } from '../ui/kit'
import { VizCanvas } from '../viz'
import './eq.css'
import { EQ_BANDS } from '../core/types'
import type { KeyInput } from '../core/types'
import { eq, eqProfiles, getCursor, nowPlaying, palette, setCursor, setStatus } from '../core/store'
import { clamp } from '../core/util'
import {
  EQ_PRESET_NAMES,
  EQ_RANGE,
  activeProfile,
  applyPreset,
  cyclePreset,
  deleteProfile,
  findProfile,
  loadProfile,
  profileModified,
  renameProfile,
  saveProfile,
  setBandGain,
  setPreamp,
  toggleEq,
} from './eq'
import { exportEqProfiles } from './eqFile'
import { curveDb, gainAtY, logFreqs } from './eqCurve'
import { getGraph } from './graph'

/** Columns: 0..9 = bands, 10 = preamp (drawn last). */
const COLS = EQ_BANDS.length + 1
const PRE = EQ_BANDS.length
const ROWS = 13 // default: 2 dB per row, half blocks give 1 dB steps
const MIN_ROWS = 9 // odd, so a 0 dB row exists; the pane clamps 8..28
const MAX_ROWS = 27

export function freqLabel(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : String(hz)
}

export function dbLabel(db: number): string {
  return (db > 0 ? `+${db}` : db < 0 ? `${db}` : ' 0').padStart(3)
}

/** Slider rows that fit `heightPx` of grid (labels excluded by the caller), clamped and kept odd. */
export function rowsForHeight(heightPx: number, rowPx: number): number {
  const n = Math.floor(heightPx / Math.max(1, rowPx))
  const r = clamp(Number.isFinite(n) ? n : ROWS, MIN_ROWS, MAX_ROWS)
  return r % 2 === 0 ? r - 1 : r
}

/** `rows` (odd) text rows for one slider; top = +12 dB, middle = 0 dB. With 13 rows each is 2 dB. */
export function sliderRows(gain: number, rows = ROWS): string[] {
  const g = clamp(gain, -EQ_RANGE, EQ_RANGE)
  const step = (2 * EQ_RANGE) / (rows - 1)
  const half = step / 2
  const mid = (rows - 1) / 2
  const eps = 1e-9
  const out: string[] = []
  for (let i = 0; i < rows; i++) {
    const level = EQ_RANGE - step * i
    let cell = ' ░ '
    if (i === mid) cell = '▬▬▬'
    else if (i < mid) {
      if (level <= g + eps) cell = '███'
      else if (g > 0 && level - half <= g + eps) cell = '▄▄▄'
    } else {
      if (level >= g - eps) cell = '███'
      else if (g < 0 && level + half >= g - eps) cell = '▀▀▀'
    }
    out.push(cell)
  }
  return out
}

function valueOf(col: number): number {
  const s = eq.value
  return col === PRE ? s.preamp : (s.gains[col] ?? 0)
}

function adjust(col: number, delta: number): void {
  const v = clamp(valueOf(col) + delta, -EQ_RANGE, EQ_RANGE)
  if (col === PRE) setPreamp(v)
  else setBandGain(col, v)
}

function sel(): number {
  return clamp(getCursor('eq'), 0, COLS - 1)
}

/** The profile a key acts on: the row that has focus, else the one in use. */
function targetProfile(): string | undefined {
  const row = (typeof document !== 'undefined' ? document.activeElement : null)?.closest?.('[data-eq-profile]')
  return row?.getAttribute('data-eq-profile') ?? activeProfile()?.name
}

/** Profile name being renamed inline (the row shows an input), or null. */
export const renaming = signal<string | null>(null)

function fail(e: unknown): void {
  setStatus(e instanceof Error ? e.message : String(e), 'error')
}

export function startRename(name?: string): boolean {
  const n = name ?? targetProfile()
  if (!n || !findProfile(n)) return setStatus('no profile selected: click a ★ profile first', 'info'), true
  renaming.value = findProfile(n)!.name
  return true
}

export function removeProfile(name?: string): boolean {
  const n = name ?? targetProfile()
  const p = n ? findProfile(n) : undefined
  if (!p) return setStatus('no profile selected: click a ★ profile first', 'info'), true
  deleteProfile(p.name)
  setStatus(`deleted EQ profile ★ ${p.name}`, 'info')
  return true
}

/** Export one profile (by name), or all of them. */
export function exportProfiles(name?: string): void {
  try {
    exportEqProfiles(name)
  } catch (e) {
    fail(e)
  }
}

/**
 * Keys of the expanded EQ: h/l band, j/k gain, 0 reset, P next preset (profiles follow the built-ins), E on/off,
 * s save as, r rename and d delete (the focused profile, else the one in use), x export all. `e` and Esc close it (the Station page and the keymap).
 */
export function eqOnKey(k: KeyInput): boolean {
  if (k.ctrl || k.meta || k.alt) return false
  const n = Math.max(1, k.count || 1)
  const c = sel()
  switch (k.key) {
    case 'h':
    case 'ArrowLeft':
      setCursor('eq', Math.max(0, c - n))
      return true
    case 'l':
    case 'ArrowRight':
      setCursor('eq', Math.min(COLS - 1, c + n))
      return true
    case 'k':
    case 'ArrowUp':
      adjust(c, n)
      return true
    case 'j':
    case 'ArrowDown':
      adjust(c, -n)
      return true
    case '0':
      if (c === PRE) setPreamp(0)
      else setBandGain(c, 0)
      return true
    case 'P':
      cyclePreset(1)
      return true
    case 'E':
      toggleEq()
      return true
    case 's': {
      const el = document.querySelector<HTMLInputElement>('.eq-save__in')
      if (!el) return false
      el.focus()
      return true
    }
    case 'r':
      return startRename()
    case 'd':
      return removeProfile()
    case 'x':
      return exportProfiles(), true
    default:
      return false
  }
}

function setFromPointer(e: PointerEvent, col: number, rows: number): void {
  const pre = (e.currentTarget as HTMLElement).querySelector('pre')
  if (!pre) return
  const r = pre.getBoundingClientRect()
  const g = gainAtY(e.clientY - r.top, r.height, rows, EQ_RANGE)
  if (g === valueOf(col)) return
  if (col === PRE) setPreamp(g)
  else setBandGain(col, g)
}

function Column(props: { col: number; selected: boolean; off: boolean; rows: number; rowPx: number }) {
  const { col } = props
  const v = valueOf(col)
  const label = col === PRE ? 'PRE' : freqLabel(EQ_BANDS[col]!)
  return (
    <div
      class={`eq-col${col === PRE ? ' is-pre' : ''}${props.selected ? ' is-sel' : ''}${props.off ? ' is-off' : ''}`}
      onClick={() => setCursor('eq', col)}
      onWheel={(e) => {
        e.preventDefault()
        setCursor('eq', col)
        adjust(col, e.deltaY < 0 ? 1 : -1)
      }}
      // Press and drag the column to set its gain (mouse, touch and pen); the wheel steps by 1 dB.
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        e.currentTarget.setPointerCapture?.(e.pointerId)
        setCursor('eq', col)
        setFromPointer(e, col, props.rows)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) return
        setFromPointer(e, col, props.rows)
      }}
      title={`${label}: ${v} dB (drag or wheel to change)`}
    >
      <div class="eq-db">{dbLabel(v)}</div>
      <pre style={{ lineHeight: `${props.rowPx}px` }}>{sliderRows(v, props.rows).join('\n')}</pre>
      <div class="eq-hz">{label.padStart(3)}</div>
    </div>
  )
}

// ---------- response curve ----------

const CURVE_DB = 15 // vertical range shown; gridlines at +-12, +-6 and 0

function drawCurve(cv: HTMLCanvasElement): void {
  const dpr = window.devicePixelRatio || 1
  const w = Math.max(40, Math.floor(cv.clientWidth))
  const h = Math.max(30, Math.floor(cv.clientHeight))
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr)
    cv.height = Math.round(h * dpr)
  }
  const ctx = cv.getContext('2d')
  if (!ctx) return
  const pal = palette.value
  const s = eq.value
  const live = s.enabled && nowPlaying.value.access === 'cors'
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const left = 4 * 8 // room for the dB labels
  const pw = w - left - 4
  const y = (db: number) => h / 2 - (clamp(db, -CURVE_DB, CURVE_DB) / CURVE_DB) * (h / 2 - 3)
  const fx = (hz: number) => left + (Math.log(hz / 20) / Math.log(1000)) * pw

  // band frequency ticks
  ctx.fillStyle = pal.border
  for (const f of EQ_BANDS) ctx.fillRect(Math.round(fx(f)), 0, 1, h)
  // dotted +-12 / +-6 / 0 dB gridlines
  ctx.font = getComputedStyle(document.documentElement).font || '14px monospace' // the app's one font and size
  ctx.textBaseline = 'middle'
  for (const db of [12, 6, 0, -6, -12]) {
    const gy = Math.round(y(db))
    ctx.fillStyle = db === 0 || Math.abs(db) === 12 ? pal.muted : pal.border
    for (let x = left; x < w - 4; x += 4) ctx.fillRect(x, gy, 2, 1)
    if (db === 0 || Math.abs(db) === 12) {
      ctx.fillStyle = pal.muted
      ctx.fillText(db > 0 ? `+${db}` : String(db), 2, gy)
    }
  }

  // response: the graph's own filters when they are live, else the same maths from the state
  const n = Math.max(8, Math.floor(pw / 4))
  const freqs = logFreqs(n)
  let dbs: number[]
  const g = getGraph()
  if (g && live) {
    const f32 = new Float32Array(freqs)
    const mag = new Float32Array(n)
    const ph = new Float32Array(n)
    const total = new Float32Array(n).fill(1)
    for (const f of g.filters) {
      f.getFrequencyResponse(f32, mag, ph)
      for (let i = 0; i < n; i++) total[i] = total[i]! * mag[i]!
    }
    dbs = Array.from(total, (m) => 20 * Math.log10(Math.max(m, 1e-6)) + s.preamp)
  } else {
    dbs = curveDb(s.gains, s.preamp, freqs, g?.ctx.sampleRate ?? 48000)
  }
  ctx.fillStyle = live ? pal.accent : pal.muted
  for (let i = 0; i < n; i++) {
    const x = left + (i / (n - 1)) * pw
    ctx.fillRect(Math.round(x) - 1, Math.round(y(dbs[i]!)) - 1, 3, 3)
  }
}

function Curve() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    let raf = 0
    let late: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        drawCurve(cv)
      })
    }
    const stop = effect(() => {
      eq.value
      palette.value
      nowPlaying.value.access
      schedule()
      // the audio nodes ease to new gains over ~60 ms: read them again after that
      clearTimeout(late)
      late = setTimeout(schedule, 120)
    })
    const ro = new ResizeObserver(schedule)
    ro.observe(cv)
    return () => {
      stop()
      ro.disconnect()
      clearTimeout(late)
      cancelAnimationFrame(raf)
    }
  }, [])
  return <canvas ref={ref} class="eq-curve__cv" aria-label="EQ frequency response" />
}

// ---------- presets and profiles ----------

function RenameRow(props: { name: string }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const done = (commit: boolean) => {
    const el = ref.current
    const next = el?.value ?? ''
    el?.blur() // lets the keymap leave INSERT mode before the input goes away
    renaming.value = null
    if (!commit) return
    try {
      const name = renameProfile(props.name, next)
      setStatus(`renamed EQ profile to ★ ${name}`, 'ok')
    } catch (e) {
      fail(e)
    }
  }
  return (
    <div class="eq-prow is-renaming" data-eq-profile={props.name}>
      <span class="eq-star">★</span>
      <input
        ref={ref}
        class="eq-rename"
        value={props.name}
        maxLength={32}
        aria-label={`new name for ${props.name}`}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            done(true)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            done(false)
          }
        }}
        onBlur={() => {
          if (renaming.peek() === props.name) renaming.value = null
        }}
      />
    </div>
  )
}

function Presets() {
  const s = eq.value
  const profiles = eqProfiles.value
  const ren = renaming.value
  const modified = profileModified()
  const saveRef = useRef<HTMLInputElement>(null)
  const save = () => {
    const el = saveRef.current
    if (!el) return
    try {
      const r = saveProfile(el.value)
      setStatus(`${r.replaced ? 'updated' : 'saved'} EQ profile ★ ${r.name}`, 'ok')
      el.value = ''
      el.blur()
    } catch (e) {
      fail(e)
    }
  }
  return (
    <div class="eq-presets">
      <h4>Presets</h4>
      {EQ_PRESET_NAMES.map((name) => {
        const cur = !s.profile && name === s.preset
        return (
          <button key={name} class={`eq-preset${cur ? ' is-current' : ''}`} aria-pressed={cur} onClick={() => applyPreset(name)}>
            <span>{cur ? '▶' : ' '}</span>
            <span>{name}</span>
          </button>
        )
      })}
      {!s.profile && s.preset === 'custom' && (
        <div class="eq-preset is-custom">
          <span>▶</span>
          <span>custom</span>
        </div>
      )}
      <h4>Profiles</h4>
      {profiles.length === 0 && <div class="eq-none">none yet: name this curve below</div>}
      {profiles.map((p) => {
        if (ren === p.name) return <RenameRow key={p.name} name={p.name} />
        const cur = s.profile === p.name
        return (
          <div key={p.name} class="eq-prow" data-eq-profile={p.name}>
            <button class={`eq-preset${cur ? ' is-current' : ''}`} aria-pressed={cur} onClick={() => loadProfile(p.name)} title={`load ${p.name}`}>
              <span>{cur ? '▶' : ' '}</span>
              <span class="eq-pname">
                ★ {p.name}
                {cur && modified ? '*' : ''}
              </span>
            </button>
            <button class="eq-mini" data-key={cur ? 'r' : undefined} onClick={() => (renaming.value = p.name)} title={`rename ${p.name} (r)`} aria-label={`rename ${p.name}`}>
              [r]
            </button>
            <button class="eq-mini" data-key={cur ? 'd' : undefined} onClick={() => removeProfile(p.name)} title={`delete ${p.name} (d)`} aria-label={`delete ${p.name}`}>
              [d]
            </button>
            <button class="eq-mini" onClick={() => exportProfiles(p.name)} title={`export ${p.name} as a file`} aria-label={`export ${p.name}`}>
              [x]
            </button>
          </div>
        )
      })}
      <div class="eq-saverow">
        <WinKey k="s" />
        <input
          ref={saveRef}
          class="eq-save__in"
          placeholder="save as…"
          maxLength={32}
          aria-label="save the current curve as a profile"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              save()
            }
          }}
        />
        <button class="eq-link" data-key="s" onClick={save}>
          [ save ]
        </button>
      </div>
      <button class="eq-link eq-export" data-key="x" onClick={() => exportProfiles()} disabled={profiles.length === 0} title="export every profile as one file (x)">
        <WinKey k="x" />
        export{profiles.length ? ` ${profiles.length}` : ''}
      </button>
    </div>
  )
}

/** `preset <name>` or `profile ★ name` for the header and the drawer line. */
export function eqLabel(): string {
  const s = eq.value
  return s.profile ? `★ ${s.profile}${profileModified() ? '*' : ''}` : s.preset
}

// ---------- view ----------

/** The expanded EQ body. The Station page puts it in a Box titled `[e] EQUALIZER`. */
export function EqView() {
  const s = eq.value
  const access = nowPlaying.value.access
  const c = sel()
  const live = s.enabled && access === 'cors'
  const gridRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ rows: ROWS, rowPx: 16 })

  useEffect(() => {
    const el = gridRef.current
    if (!el) return
    const measure = () => {
      const cs = getComputedStyle(el)
      const fs = parseFloat(cs.fontSize) || 14
      const lh = parseFloat(cs.lineHeight) || fs * 1.4
      // grid height minus the dB label, the Hz label and the column border
      const avail = el.clientHeight - 2 * lh - 4
      const rows = rowsForHeight(avail, fs * 1.1)
      // when the row cap is hit, stretch the rows (up to 2x) so the sliders still fill the pane
      const rowPx = clamp(avail / rows, fs * 1.1, fs * 2)
      setFit((f) => (f.rows === rows && Math.abs(f.rowPx - rowPx) < 0.5 ? f : { rows, rowPx }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <div class="eq-view">
      {access !== 'cors' && (
        <div class="eq-notice">
          {access === 'opaque' ? `No EQ for this station: its server doesn't let the page touch the sound.` : 'The EQ applies once a Station is playing.'}
        </div>
      )}
      <div class="eq-top">
        <div class="eq-grid" ref={gridRef}>
          {Array.from({ length: COLS }, (_, i) => (
            <Column key={i} col={i} selected={i === c} off={!live} rows={fit.rows} rowPx={fit.rowPx} />
          ))}
        </div>
        <Presets />
      </div>
      <div class="eq-curve">
        <Curve />
      </div>
      <div class="eq-spec">
        <VizCanvas mode="spectrum" mini />
      </div>
      <div class="eq-bar">
        <Btn onClick={toggleEq} tone={s.enabled ? 'accent2' : 'muted'} k="E">
          EQ {s.enabled ? 'on' : 'off'}
        </Btn>
        <Btn onClick={() => cyclePreset(1)} k="P">preset: {eqLabel()}</Btn>
        <span class="eq-status">
          {s.enabled ? <Badge tone="accent2">ON</Badge> : <Badge tone="muted">OFF</Badge>}
        </span>
      </div>
    </div>
  )
}
