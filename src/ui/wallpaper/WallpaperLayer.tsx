// The background picture, mounted once behind the app: a fixed full-viewport scene canvas or the user's <img>, plus the dim overlay.
// Motion is opt-in and slow: at most 12 frames a second, only with "animate scene" on, paused while the document is hidden.
import { useEffect, useRef } from 'preact/hooks'
import { render } from 'preact'
import { effect, signal } from '@preact/signals'
import { settings } from '../../core/store'
import { getTheme } from '../../themes'
import { Raster } from './raster'
import { getScene } from './scenes'
import { initWallpaperState, pictureUrl, resolvedWallpaper } from './state'
import './wallpaper.css'

/** Longest animation frame rate. */
export const MAX_FPS = 12
const SCENE_SEED = 20261209
const SCENE_LONG = 180

/** The internal size for a viewport: 180 px on the short side, the long side follows the aspect (8 px steps, 180..480). */
export function sceneSize(vw: number, vh: number): { w: number; h: number } {
  const aspect = vw > 0 && vh > 0 ? vw / vh : 16 / 9
  const long = Math.max(SCENE_LONG, Math.min(480, Math.round((SCENE_LONG * Math.max(aspect, 1 / aspect)) / 8) * 8))
  return aspect >= 1 ? { w: long, h: SCENE_LONG } : { w: SCENE_LONG, h: long }
}

/** The scene's internal size for the current window. Updated (debounced) on resize. */
const viewSize = signal(sceneSize(window.innerWidth, window.innerHeight))

function SceneCanvas(props: { scene: string; themeId: string; animate: boolean; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const g = canvas?.getContext('2d')
    if (!canvas || !g) return
    const def = getTheme(props.themeId)
    const inst = getScene(props.scene).create({ w: props.w, h: props.h, seed: SCENE_SEED, tokens: { ...def.tokens, dark: def.dark } })
    const r = new Raster(props.w, props.h)
    const img = new ImageData(r.data, props.w, props.h)
    const draw = (t: number) => {
      inst.frame(r, t)
      g.putImageData(img, 0, 0)
    }
    draw(0)
    if (!props.animate || !inst.animated) return
    let timer = 0
    let elapsed = 0
    let from = 0
    const tick = () => {
      draw(elapsed + (performance.now() - from) / 1000)
      timer = window.setTimeout(tick, 1000 / MAX_FPS)
    }
    const run = () => {
      from = performance.now()
      tick()
    }
    const onVisibility = () => {
      if (document.hidden) {
        window.clearTimeout(timer)
        elapsed += (performance.now() - from) / 1000
      } else run()
    }
    if (!document.hidden) run()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [props.scene, props.themeId, props.animate, props.w, props.h])
  return <canvas ref={ref} width={props.w} height={props.h} />
}

export function WallpaperLayer() {
  const w = resolvedWallpaper.value
  const url = pictureUrl.value
  const { w: sw, h: sh } = viewSize.value
  if (!w.active) return null
  return (
    <div class="mr-wall" aria-hidden="true" style={{ '--wall-dim': String(w.dim) }}>
      {w.source === 'image' && url ? <img src={url} alt="" /> : <SceneCanvas scene={w.scene} themeId={settings.value.theme} animate={w.animate} w={sw} h={sh} />}
      <div class="mr-wall__dim" />
    </div>
  )
}

let started = false

/** Mount the layer behind the app, load the saved choices, and keep `has-wallpaper` and `--panel-alpha` on <html> in step. Call once at boot. */
export function initWallpaper(): void {
  if (started) return
  started = true
  initWallpaperState()
  const host = document.createElement('div')
  host.id = 'mr-wall-root'
  document.body.prepend(host)
  render(<WallpaperLayer />, host)
  const root = document.documentElement
  effect(() => {
    const w = resolvedWallpaper.value
    root.classList.toggle('has-wallpaper', w.active)
    if (w.active) root.style.setProperty('--panel-alpha', String(w.panelAlpha))
    else root.style.removeProperty('--panel-alpha')
  })
  let timer = 0
  window.addEventListener('resize', () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      const s = sceneSize(window.innerWidth, window.innerHeight)
      if (s.w !== viewSize.peek().w || s.h !== viewSize.peek().h) viewSize.value = s
    }, 200)
  })
}
