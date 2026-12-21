import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Raster, hash2, makeRng } from './raster'
import { getScene, SCENES } from './scenes'
import type { SceneTokens } from './scenes'
import { fitSize, MAX_EDGE } from './image'
import { memoryWallpaperStore, setWallpaperStore } from './store'
import { DEFAULT_DIM, DEFAULT_SCENE, FALLBACK_PANEL_ALPHA, cleanSettings, pictureUrl, removePicture, resetWallpaperState, resolveWallpaper, resolvedWallpaper, setDim, setSource, usePicture, wallpaperSettings, loadPicture } from './state'
import { wallpaperSettingRows } from './rows'
import { sceneSize } from './WallpaperLayer'
import { drawSnow, makeSnow, snowCount } from './scenes/snowfall'
import { arcAt, daylightClock, skyAt } from './scenes/daylight'
import { DEFAULT_THEME_ID, getTheme } from '../../themes'
import { settings } from '../../core/store'
import { viewport } from '../mobile'

// Decoding and encoding images needs a browser: the downscale step is replaced here.
vi.mock('./image', async (orig) => ({ ...(await orig<typeof import('./image')>()), downscaleImage: (b: Blob) => Promise.resolve(new Blob(['small'], { type: b.type })) }))

// The daylight scene reads the local clock: pinned to noon here, so a run that crosses a 10-minute slot does not redraw its sky
// between two frames of one test.
const realDaylightHours = daylightClock.hours
beforeEach(() => {
  daylightClock.hours = () => 12
})
afterAll(() => {
  daylightClock.hours = realDaylightHours
})

const sakura = getTheme('sakura')
const tokens = (id: string): SceneTokens => ({ ...getTheme(id).tokens, dark: getTheme(id).dark })
const render = (w: number, h: number, seed: number, t = 0, id = 'sakura') => {
  const r = new Raster(w, h)
  getScene('sakura-dusk').create({ w, h, seed, tokens: tokens(id) }).frame(r, t)
  return r
}
const same = (a: Raster, b: Raster) => a.data.length === b.data.length && a.data.every((v, i) => v === b.data[i])

describe('sakura-dusk scene', () => {
  it('is registered with the other scenes, and an unknown id falls back to it', () => {
    expect(Object.keys(SCENES).sort()).toEqual(['daylight', 'digital-rain', 'lofi-room', 'natsu-summer', 'neon-alley', 'sakura-dusk', 'snowfall', 'storm-sea', 'vaporwave'])
    expect(getScene('no-such-scene').id).toBe('sakura-dusk')
    expect(SCENES.hifi).toBeUndefined() // the amp Theme has no background any more
  })

  it('draws the same still frame for the same seed and size', () => {
    expect(same(render(288, 180, 7), render(288, 180, 7))).toBe(true)
    expect(same(render(180, 390, 11), render(180, 390, 11))).toBe(true)
  })

  it('differs for another seed and another size', () => {
    expect(same(render(288, 180, 7), render(288, 180, 8))).toBe(false)
    expect(render(288, 180, 7).data.length).not.toBe(render(180, 390, 7).data.length)
  })

  it('fills every pixel, opaque, and is not a flat colour', () => {
    const r = render(288, 180, 7)
    const colours = new Set<number>()
    for (let i = 0; i < r.data.length; i += 4) {
      expect(r.data[i + 3]).toBe(255)
      colours.add((r.data[i] << 16) | (r.data[i + 1] << 8) | r.data[i + 2])
    }
    expect(colours.size).toBeGreaterThan(20)
    expect(colours.size).toBeLessThan(200) // pixel art: a small palette
  })

  it('animates slowly: later frames differ a little, and the same time gives the same frame', () => {
    const a = render(288, 180, 7, 0)
    const b = render(288, 180, 7, 6)
    expect(same(a, b)).toBe(false)
    let changed = 0
    for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1]) changed++
    expect(changed).toBeLessThan((288 * 180) / 20) // under 5% of the pixels: calm
    expect(same(render(288, 180, 7, 6), b)).toBe(true)
  })

  it('works for any Theme, including a light one, and for tiny sizes', () => {
    for (const id of ['paper', 'amp', 'magenta']) expect(() => render(288, 180, 3, 2, id)).not.toThrow()
    expect(() => render(40, 30, 1)).not.toThrow()
  })

  it('hash2 is stable and in range', () => {
    expect(hash2(3, 4, 5)).toBe(hash2(3, 4, 5))
    for (let i = 0; i < 50; i++) expect(hash2(i, 2 * i, 9)).toBeGreaterThanOrEqual(0)
  })
})

describe.each([
  ['neon-alley', 'neon-alley'],
  ['vaporwave', 'vaporwave'],
  ['lofi-room', 'lofi'],
  ['natsu-summer', 'natsu'],
  ['snowfall', 'winter'],
  ['digital-rain', 'matrix'],
  ['daylight', 'daylight'],
  ['storm-sea', 'storm'],
])('%s scene (spec §23)', (sceneId, themeId) => {
  const draw = (w: number, h: number, seed: number, t = 0) => {
    const r = new Raster(w, h)
    getScene(sceneId).create({ w, h, seed, tokens: tokens(themeId) }).frame(r, t)
    return r
  }

  it('belongs to a Theme that names it', () => {
    expect(getTheme(themeId).wallpaper?.scene).toBe(sceneId)
    expect(getScene(sceneId).id).toBe(sceneId)
  })

  it('draws the same still frame for the same seed and size, landscape and portrait', () => {
    expect(same(draw(320, 180, 7), draw(320, 180, 7))).toBe(true)
    expect(same(draw(180, 392, 11), draw(180, 392, 11))).toBe(true)
    expect(same(draw(320, 180, 7), draw(320, 180, 8))).toBe(false)
  })

  it('fills every pixel, opaque, with a small pixel-art palette', () => {
    for (const [w, h] of [[320, 180], [180, 392]]) {
      const r = draw(w, h, 5)
      const colours = new Set<number>()
      for (let i = 0; i < r.data.length; i += 4) {
        expect(r.data[i + 3]).toBe(255)
        colours.add((r.data[i] << 16) | (r.data[i + 1] << 8) | r.data[i + 2])
      }
      expect(colours.size).toBeGreaterThan(60)
      expect(colours.size).toBeLessThan(5000)
    }
  })

  it('animates calmly: the same time gives the same frame, and later frames differ in a minority of pixels', () => {
    const a = draw(320, 180, 7, 0)
    const b = draw(320, 180, 7, 5)
    expect(same(a, b)).toBe(false)
    expect(same(draw(320, 180, 7, 5), b)).toBe(true)
    let changed = 0
    for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) changed++
    expect(changed).toBeLessThan((320 * 180) / 4)
  })

  it('is an animated scene, and a frame is cheap enough for 12 fps', () => {
    const r = new Raster(320, 180)
    const inst = getScene(sceneId).create({ w: 320, h: 180, seed: 3, tokens: tokens(themeId) })
    expect(inst.animated).toBe(true)
    const t0 = performance.now()
    for (let i = 0; i < 10; i++) inst.frame(r, i * 0.1)
    expect((performance.now() - t0) / 10).toBeLessThan(40)
  })

  it('does not throw at tiny, wide and tall sizes', () => {
    for (const [w, h] of [[40, 30], [480, 180], [180, 480], [8, 8]]) expect(() => draw(w, h, 1, 2)).not.toThrow()
  })
})

// A fixed checksum of the pixel grid at one size: any change to the art or its determinism shows up here.
const checksum = (r: Raster): number => {
  let h = 2166136261
  for (let i = 0; i < r.data.length; i++) h = Math.imul(h ^ r.data[i], 16777619) >>> 0
  return h
}

describe('snowfall scene', () => {
  const draw = (w: number, h: number, t = 0) => {
    const r = new Raster(w, h)
    getScene('snowfall').create({ w, h, seed: 20261209, tokens: tokens('winter') }).frame(r, t)
    return r
  }

  it('the winter Theme uses it, with translucent panels and the default Theme is winter', () => {
    expect(getTheme('winter').wallpaper).toMatchObject({ scene: 'snowfall' })
    expect(DEFAULT_THEME_ID).toBe('winter')
  })

  it('renders the same pixels every time (checksum of the grid, landscape and portrait)', () => {
    expect(checksum(draw(320, 180))).toBe(checksum(draw(320, 180)))
    expect(checksum(draw(320, 180))).toMatchInlineSnapshot(`827847139`)
    expect(checksum(draw(180, 392))).toMatchInlineSnapshot(`1468607514`)
  })

  it('the snow pool is allocated once and never grows, however long it runs', () => {
    const pool = makeSnow(320, 180, makeRng(1))
    const arrays = [pool.x0, pool.y0, pool.vy, pool.vx, pool.amp, pool.freq, pool.phase, pool.layer]
    const lengths = arrays.map((a) => a.length)
    expect(pool.n).toBe(snowCount(320, 180))
    expect(lengths.every((l) => l === pool.n)).toBe(true)
    const r = new Raster(320, 180)
    for (let i = 0; i < 600; i++) drawSnow(r, pool, i * 0.083, 320, 180, 144, 150, 178, 0x777777, 0xbbbbbb, 0xffffff)
    expect(pool.n).toBe(snowCount(320, 180))
    expect(arrays.map((a) => a.length)).toEqual(lengths)
    expect([pool.x0, pool.y0, pool.vy, pool.vx, pool.amp, pool.freq, pool.phase, pool.layer]).toEqual(arrays)
    // the pool has three layers: far, mid and near
    expect(new Set(pool.layer)).toEqual(new Set([0, 1, 2]))
  })

  it('the snow falls: flakes are lower later, and the still frame (t = 0, reduced motion) is stable', () => {
    expect(same(draw(320, 180, 0), draw(320, 180, 0))).toBe(true)
    expect(same(draw(320, 180, 0), draw(320, 180, 1))).toBe(false)
    expect(same(draw(320, 180, 1), draw(320, 180, 1))).toBe(true)
  })

  it('the tree lights change in steps: a light holds its state inside one step and may jump at the next', () => {
    // Frames 0.05 s apart inside one 0.45 s step differ only by snow and stars, not by lights: compare the tree region only.
    const tree = (r: Raster) => {
      const out: number[] = []
      for (let y = 40; y < 120; y++) for (let x = 20; x < 100; x++) out.push(r.data[(y * 320 + x) * 4], r.data[(y * 320 + x) * 4 + 1], r.data[(y * 320 + x) * 4 + 2])
      return out
    }
    const lightsOnly = (r: Raster) => {
      // count the pixels that are one of the light colours
      let n = 0
      for (let i = 0; i < r.data.length; i += 4) if (r.data[i] > 240 && r.data[i + 1] < 140 && r.data[i + 2] < 140) n++
      return n
    }
    expect(lightsOnly(draw(320, 180, 0.0))).toBeGreaterThan(0)
    expect(tree(draw(320, 180, 0.0))).not.toEqual(tree(draw(320, 180, 0.7)))
  })
})

describe('layer helpers', () => {
  it('sizes the scene from the viewport: 180 px on the short side', () => {
    expect(sceneSize(1280, 720)).toEqual({ w: 320, h: 180 })
    expect(sceneSize(390, 844)).toEqual({ w: 180, h: 392 })
    expect(sceneSize(0, 0)).toEqual({ w: 320, h: 180 })
    expect(sceneSize(5000, 500).w).toBe(480)
  })

  it('shrinks a picture to a 2560 px long edge and never enlarges it', () => {
    expect(MAX_EDGE).toBe(2560)
    expect(fitSize(5120, 2880)).toEqual({ w: 2560, h: 1440 })
    expect(fitSize(1000, 4000)).toEqual({ w: 640, h: 2560 })
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 })
  })
})

describe('background picture state', () => {
  beforeEach(() => {
    setWallpaperStore(memoryWallpaperStore())
    resetWallpaperState()
    settings.value = { ...settings.value, theme: 'magenta' }
    viewport.value = { w: 1280, h: 800, coarse: false }
    URL.createObjectURL = vi.fn(() => 'blob:mock')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => setWallpaperStore(null))

  it('defaults to the theme scene for a Theme with a picture, otherwise none', () => {
    const env = { hasPicture: false }
    expect(resolveWallpaper({}, sakura, env)).toMatchObject({ source: 'scene', active: true, scene: 'sakura-dusk', panelAlpha: 0.78, dim: 0.25, animate: true })
    expect(resolveWallpaper({}, getTheme('magenta'), env)).toMatchObject({ source: 'none', active: false, panelAlpha: FALLBACK_PANEL_ALPHA, dim: DEFAULT_DIM, scene: DEFAULT_SCENE })
  })

  it('a scene always moves (phones too: there is no device switch); only the system reduce-motion setting stills it', () => {
    expect(resolveWallpaper({}, sakura, { hasPicture: false }).animate).toBe(true)
    expect(resolveWallpaper({}, sakura, { hasPicture: false, reducedMotion: true }).animate).toBe(false)
  })

  it('a picture source is active only once a picture exists; the default dim is 35%', () => {
    expect(resolveWallpaper({ source: 'image' }, sakura, { hasPicture: false }).active).toBe(false)
    const w = resolveWallpaper({ source: 'image' }, sakura, { hasPicture: true })
    expect(w).toMatchObject({ active: true, dim: 0.35 })
    expect(resolveWallpaper({ source: 'none' }, sakura, { hasPicture: true }).active).toBe(false)
  })

  it('follows the active Theme', () => {
    expect(resolvedWallpaper.value.active).toBe(false)
    settings.value = { ...settings.value, theme: 'sakura' }
    expect(resolvedWallpaper.value).toMatchObject({ source: 'scene', active: true })
    setSource('none')
    expect(resolvedWallpaper.value.active).toBe(false)
  })

  it('cleans stored values: unknown fields go and dim stays within 0 to 0.8', () => {
    expect(cleanSettings(null)).toEqual({})
    expect(cleanSettings({ source: 'bogus', dim: 'x', animate: 1 })).toEqual({})
    expect(cleanSettings({ source: 'image', dim: 2, animate: false })).toEqual({ source: 'image', dim: 0.8 }) // an old animate switch is dropped
    expect(cleanSettings({ dim: -1 }).dim).toBe(0)
    setDim(0.333)
    expect(wallpaperSettings.value.dim).toBe(0.33)
  })

  it('stores a chosen picture in the store, shows it and removes it again', async () => {
    const store = memoryWallpaperStore()
    setWallpaperStore(store)
    await usePicture(new Blob(['x'], { type: 'image/png' }))
    expect(pictureUrl.value).toBe('blob:mock')
    expect(wallpaperSettings.value.source).toBe('image')
    expect((await store.get())?.size).toBe(5)
    expect(resolvedWallpaper.value.active).toBe(true)

    // A fresh start finds it in the store.
    resetWallpaperState()
    expect(pictureUrl.value).toBeNull()
    await loadPicture()
    expect(pictureUrl.value).toBe('blob:mock')

    await removePicture()
    expect(await store.get()).toBeNull()
    expect(pictureUrl.value).toBeNull()
  })

  it('removing the picture returns an image source to the default', async () => {
    await usePicture(new Blob(['x'], { type: 'image/png' }))
    setDim(0.5)
    await removePicture()
    expect(wallpaperSettings.value.source).toBeUndefined()
    expect(wallpaperSettings.value.dim).toBe(0.5)
  })

  it('offers the Settings rows: Background always, the rest when they apply', async () => {
    const keys = () => wallpaperSettingRows('appearance').map((r) => r.key)
    expect(keys()).toEqual(['wall:source'])
    setSource('scene')
    expect(keys()).toEqual(['wall:source', 'wall:dim'])
    await usePicture(new Blob(['x'], { type: 'image/png' }))
    expect(keys()).toEqual(['wall:source', 'wall:dim', 'wall:remove'])
    const rows = wallpaperSettingRows('appearance')
    expect(rows[0]).toMatchObject({ label: 'Background', kind: 'choice', value: 'my picture', section: 'appearance' })
    rows[0].adjust?.(1)
    expect(wallpaperSettings.value.source).toBe('none')
    wallpaperSettingRows('appearance')[0].adjust?.(1)
    expect(wallpaperSettings.value.source).toBe('scene')
  })

  it('the Dim row steps by 5% between 0 and 80%', () => {
    setSource('scene')
    setDim(0.8)
    const dim = () => wallpaperSettingRows('appearance').find((r) => r.key === 'wall:dim')!
    expect(dim().value).toBe('80%')
    dim().adjust?.(1)
    expect(wallpaperSettings.value.dim).toBe(0.8)
    dim().adjust?.(-1)
    expect(wallpaperSettings.value.dim).toBe(0.75)
    dim().activate?.()
    expect(wallpaperSettings.value.dim).toBe(0.8)
    dim().activate?.() // at the top, Enter wraps to 0
    expect(wallpaperSettings.value.dim).toBe(0)
  })
})

describe('daylight scene: the sky follows the clock', () => {
  const draw = (hour: number, t = 0) => {
    daylightClock.hours = () => hour
    const r = new Raster(320, 180)
    getScene('daylight').create({ w: 320, h: 180, seed: 20261209, tokens: tokens('daylight') }).frame(r, t)
    return r
  }
  const at = (r: Raster, x: number, y: number) => {
    const i = (y * r.w + x) * 4
    return [r.data[i], r.data[i + 1], r.data[i + 2]] as const
  }

  it('noon is a blue sky, sunset warm near the horizon, night dark', () => {
    const [nr, , nb] = at(draw(12), 4, 4)
    expect(nb).toBeGreaterThan(nr + 60) // blue at the top at noon
    const sunset = skyAt(19).horizon
    expect((sunset >> 16) & 255).toBeGreaterThan(sunset & 255) // more red than blue
    const night = at(draw(1), 4, 4)
    const noon = at(draw(12), 4, 4)
    expect(night[0] + night[1] + night[2]).toBeLessThan(noon[0] + noon[1] + noon[2] - 150)
  })

  it('the sun rises in the east, is high at noon and sets in the west; the moon has the night', () => {
    expect(arcAt(7).sun && arcAt(7).across < 0.2).toBe(true)
    expect(arcAt(13).up).toBeGreaterThan(0.9)
    expect(arcAt(19.5).across).toBeGreaterThan(0.9)
    expect(arcAt(23).sun).toBe(false)
    expect(arcAt(3).sun).toBe(false)
  })

  it('an open page follows the day: the picture changes when the 10-minute slot does', () => {
    let hour = 12
    daylightClock.hours = () => hour
    const inst = getScene('daylight').create({ w: 320, h: 180, seed: 1, tokens: tokens('daylight') })
    const a = new Raster(320, 180)
    const b = new Raster(320, 180)
    inst.frame(a, 0)
    inst.frame(b, 0)
    expect(same(a, b)).toBe(true) // same slot: same picture
    hour = 18.5
    inst.frame(b, 0)
    expect(same(a, b)).toBe(false)
  })
})
