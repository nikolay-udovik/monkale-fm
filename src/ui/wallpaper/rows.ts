// Settings rows for the background picture (spec §22, Settings > Appearance). Same row shape as ui/settingsModel.ts.
// Hook-up: `rows.push(...wallpaperSettingRows('appearance'))` in buildRows(), after the cover style row.
import { setStatus } from '../../core/store'
import type { SettingsSectionId } from '../state'
import type { SettingsRow } from '../settingsModel'
import { MAX_DIM, SOURCES, pickPicture, pictureUrl, removePicture, resolvedWallpaper, setAnimate, setDim, setSource, type WallpaperSource } from './state'

const LABEL: Record<WallpaperSource, string> = { none: 'none', scene: 'theme scene', image: 'my picture' }
const DIM_STEP = 0.05

function pct(v: number): string {
  return `${Math.round(v * 100)}%`
}

/** The rows for the background picture. */
export function wallpaperSettingRows(section: SettingsSectionId): SettingsRow[] {
  const w = resolvedWallpaper.value
  const has = pictureUrl.value != null

  /** Switch to `next`. 'my picture' with nothing stored yet opens the file picker, and switches once a picture is chosen. */
  const choose = (next: WallpaperSource) => {
    if (next === 'image' && !has) pickPicture()
    else setSource(next)
  }
  const step = (dir: 1 | -1) => choose(SOURCES[(SOURCES.indexOf(w.source) + dir + SOURCES.length) % SOURCES.length])

  const rows: SettingsRow[] = [
    {
      key: 'wall:source',
      section,
      label: 'Background',
      kind: 'choice',
      value: w.source === 'image' && !has ? 'my picture… (none chosen)' : LABEL[w.source],
      tone: 'accent',
      hint: 'a picture stays in this browser, never uploaded',
      adjust: step,
      activate: () => step(1),
    },
  ]
  if (w.source !== 'none') {
    const stepDim = (dir: 1 | -1) => setDim(Math.max(0, Math.min(MAX_DIM, Math.round((w.dim + dir * DIM_STEP) * 100) / 100)))
    rows.push({
      key: 'wall:dim',
      section,
      label: 'Background dim',
      kind: 'choice',
      value: pct(w.dim),
      tone: 'accent',
      hint: 'keeps text readable',
      adjust: stepDim,
      activate: () => (w.dim >= MAX_DIM ? setDim(0) : stepDim(1)),
    })
  }
  if (w.source === 'scene') {
    const flip = () => setAnimate(!w.animate)
    rows.push({
      key: 'wall:animate',
      section,
      label: 'Animate scene',
      kind: 'toggle',
      value: w.animate ? 'on' : 'off',
      tone: w.animate ? 'accent2' : 'muted',
      hint: 'slow motion, paused when the tab is hidden',
      adjust: flip,
      activate: flip,
    })
  }
  if (has) {
    rows.push({
      key: 'wall:remove',
      section,
      label: 'Remove my picture',
      kind: 'action',
      value: 'delete from this browser',
      tone: 'warn',
      activate: () => void removePicture().then(() => setStatus('background picture removed', 'ok')),
      remove: () => void removePicture().then(() => setStatus('background picture removed', 'ok')),
    })
  }
  return rows
}
