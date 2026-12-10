// Adapter: wraps a class-based renderer (render-*.ts) as a VizModeDef render(frame, ctx).
import type { Frame, Renderer } from '../types'
import type { VizCtx, VizFrame, VizModeDef } from './types'

interface LegacyState {
  r: Renderer
  f: Frame
}

type Meta = Pick<VizModeDef, 'id' | 'label' | 'description' | 'needs' | 'order'>

/** `make(mini)` builds the renderer for one canvas; the Station page mini box may use a different one. */
export function legacyViz(meta: Meta, make: (mini: boolean) => Renderer): VizModeDef<LegacyState> {
  return {
    ...meta,
    init(ctx: VizCtx<LegacyState>) {
      return {
        r: make(ctx.mini),
        f: {
          g: ctx.g,
          W: ctx.W,
          H: ctx.H,
          grid: ctx.grid,
          gap: ctx.gap,
          px: ctx.px,
          pal: undefined as unknown as Frame['pal'],
          a: undefined as unknown as Frame['a'],
          now: 0,
          dt: 0,
          gen: ctx.gen,
          mini: ctx.mini,
          lite: ctx.lite,
          pulse: 0,
        },
      }
    },
    render(frame: VizFrame, ctx: VizCtx<LegacyState>) {
      const f = ctx.state.f
      f.g = ctx.g
      f.W = ctx.W
      f.H = ctx.H
      f.grid = ctx.grid
      f.gap = ctx.gap
      f.px = ctx.px
      f.pal = frame.pal
      f.a = frame.a
      f.now = frame.now
      f.dt = frame.dt
      f.gen = ctx.gen
      f.mini = ctx.mini
      f.lite = ctx.lite
      f.pulse = frame.pulse
      ctx.state.r.draw(f)
    },
  }
}
