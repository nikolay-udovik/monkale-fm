// Background picture state (spec §22). Its own module and its own localStorage key, not part of core settings.
// `wallpaperSettings` holds only what the user chose; anything unset is derived from the active Theme and the device (see resolveWallpaper).
import { computed, effect, signal } from '@preact/signals'
import { readJSON, writeJSON } from '../../core/persist'
import { setStatus, settings } from '../../core/store'
import { getTheme } from '../../themes'
import type { ThemeDef } from '../../themes'
import { touch } from '../mobile'
import { downscaleImage } from './image'
import { wallpaperStore } from './store'

export const WALLPAPER_KEY = 'mr:v1:wallpaper'
export type WallpaperSource = 'none' | 'scene' | 'image'
export const SOURCES: readonly WallpaperSource[] = ['none', 'scene', 'image']
/** Dim overlay on the picture: 0 to 0.8, default 0.35. */
export const DEFAULT_DIM = 0.35
export const MAX_DIM = 0.8
/** Panel opacity over a picture for a Theme that does not set its own (any Theme can show a picture). High, to keep text readable. */
export const FALLBACK_PANEL_ALPHA = 0.9
/** The scene used when the Theme names none. */
export const DEFAULT_SCENE = 'sakura-dusk'

/** What the user chose. A missing field means "default": the Theme's scene when it has one, 35% dim, animation on desktop only. */
export interface WallpaperSettings {
  source?: WallpaperSource
  dim?: number
  animate?: boolean
}

export const wallpaperSettings = signal<WallpaperSettings>({})
/** An object URL of the stored picture, or null. */
export const pictureUrl = signal<string | null>(null)

export interface ResolvedWallpaper {
  /** What the user picked (or the default): 'image' may still have no picture yet. */
  source: WallpaperSource
  /** True when something is drawn: a scene, or a picture that exists. Panels turn translucent only then. */
  active: boolean
  scene: string
  dim: number
  panelAlpha: number
  animate: boolean
}

export function cleanSettings(raw: unknown): WallpaperSettings {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const out: WallpaperSettings = {}
  if (o.source === 'none' || o.source === 'scene' || o.source === 'image') out.source = o.source
  if (typeof o.dim === 'number' && Number.isFinite(o.dim)) out.dim = Math.max(0, Math.min(MAX_DIM, Math.round(o.dim * 100) / 100))
  if (typeof o.animate === 'boolean') out.animate = o.animate
  return out
}

/** Pure: the settings the layer follows, from the stored choices, the active Theme and the device. */
export function resolveWallpaper(s: WallpaperSettings, theme: ThemeDef, env: { hasPicture: boolean; phone: boolean; reducedMotion?: boolean }): ResolvedWallpaper {
  const source = s.source ?? (theme.wallpaper ? 'scene' : 'none')
  const active = source === 'scene' || (source === 'image' && env.hasPicture)
  return {
    source,
    active,
    scene: theme.wallpaper?.scene ?? DEFAULT_SCENE,
    dim: s.dim ?? (source === 'scene' ? (theme.wallpaper?.dim ?? DEFAULT_DIM) : DEFAULT_DIM),
    panelAlpha: theme.wallpaper?.panelAlpha ?? FALLBACK_PANEL_ALPHA,
    animate: s.animate ?? !(env.phone || env.reducedMotion),
  }
}

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

export const resolvedWallpaper = computed(() =>
  resolveWallpaper(wallpaperSettings.value, getTheme(settings.value.theme), { hasPicture: pictureUrl.value != null, phone: touch.value, reducedMotion: reducedMotion() }),
)

function patch(p: WallpaperSettings): void {
  wallpaperSettings.value = cleanSettings({ ...wallpaperSettings.value, ...p })
}

export function setSource(source: WallpaperSource): void {
  patch({ source })
}

export function setDim(dim: number): void {
  patch({ dim })
}

export function setAnimate(animate: boolean): void {
  patch({ animate })
}

function setPictureBlob(blob: Blob | null): void {
  const prev = pictureUrl.peek()
  pictureUrl.value = blob ? URL.createObjectURL(blob) : null
  if (prev) URL.revokeObjectURL(prev)
}

/** Load the stored picture, if any, into `pictureUrl`. */
export async function loadPicture(): Promise<void> {
  try {
    setPictureBlob(await wallpaperStore().get())
  } catch {
    setPictureBlob(null)
  }
}

/** Shrink, store and show a picture the user chose. Rejects with a readable message when it cannot. */
export async function usePicture(file: Blob): Promise<void> {
  const blob = await downscaleImage(file)
  await wallpaperStore().put(blob)
  setPictureBlob(blob)
  setSource('image')
}

export async function removePicture(): Promise<void> {
  await wallpaperStore().clear()
  setPictureBlob(null)
  // Back to the default for this Theme.
  if (wallpaperSettings.peek().source === 'image') {
    const { source: _gone, ...rest } = wallpaperSettings.peek()
    void _gone
    wallpaperSettings.value = rest
  }
}

/** Open the file picker. Must be called from a click or key press. */
export function pickPicture(): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = () => {
    const f = input.files?.[0]
    if (!f) return
    setStatus('preparing your picture…')
    usePicture(f).then(
      () => setStatus('background picture set. It stays in this browser', 'ok'),
      (e: unknown) => setStatus(`could not use that picture: ${e instanceof Error ? e.message : String(e)}`, 'error'),
    )
  }
  input.click()
}

let inited = false

/** Read the saved choices and the picture, and keep them saved. Returns the disposer. */
export function initWallpaperState(): () => void {
  if (!inited) {
    inited = true
    wallpaperSettings.value = cleanSettings(readJSON<unknown>(WALLPAPER_KEY, {}))
    void loadPicture()
  }
  let first = true
  return effect(() => {
    const v = wallpaperSettings.value
    if (first) first = false
    else writeJSON(WALLPAPER_KEY, v)
  })
}

/** Test hook. */
export function resetWallpaperState(): void {
  inited = false
  wallpaperSettings.value = {}
  setPictureBlob(null)
}
