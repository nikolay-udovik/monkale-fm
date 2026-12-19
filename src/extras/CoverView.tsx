// Cover art. Pixel mode (default): the found cover turned into 16 or 24-colour pixel art in Theme colours (grid 32 to
// 80 by size), seeded pixel art when there is no cover or the picture cannot be read (most Station favicons lack CORS
// headers, and the raw favicon is never shown in pixel mode). Image mode: the real picture, drawn over seeded art that
// stays visible until the picture has loaded and for good when it is blocked, fails or never answers.
// Rule (spec §10, §22): while a Station is loaded the frame is never empty; seeded art is the floor in both modes.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import type { NowPlaying, Station } from '../core/types'
import { cover, nowPlaying, palette, settings } from '../core/store'
import { hexToRgb } from '../themes/palette'
import { safeHttpsUrl } from '../core/sanitize'
import { gridFor, pixelateCached, type PixelArt } from './pixel'
import { loadGrid, peekGrid } from './pixelload'
import { seedArtCached } from './seedart'
import { faviconFor } from './covers'
import './cover.css'

/** Square sizes in px: xs = the player bar thumbnail (fills its box; grid 32), sm = compact (40), md = sidebar (64), lg = large (80), xl = full screen (80, shrinks to fit its container). Multiples of the grid cell so cells stay square (xs is scaled by its box). */
export const COVER_PX = { xs: 48, sm: 120, md: 192, lg: 320, xl: 480 } as const

type Size = keyof typeof COVER_PX

/** What the art is seeded with: the artist and track when known, else the raw stream title. */
export function trackSeed(np: Pick<NowPlaying, 'artist' | 'track' | 'title'>): string | undefined {
  return np.artist && np.track ? `${np.artist} - ${np.track}` : np.title || undefined
}

export interface CoverArtProps {
  size?: Size
  station: Pick<Station, 'uuid' | 'name'> | null
  /** The found picture, if any. */
  url?: string
  source?: 'itunes' | 'caa' | 'wiki' | 'provider' | 'favicon'
  link?: string
  /** Track title for the seeded art. */
  title?: string
}

/** The side the Listener flipped the big cover to, for one Station; otherwise Settings → Appearance → Cover shows. */
export const coverFlip = signal<{ uuid: string; side: 'song' | 'logo' } | null>(null)

/** The side the cover shows now. Pure but for the signals. */
export function coverSide(uuid: string | undefined): 'song' | 'logo' {
  const f = coverFlip.value
  return f && f.uuid === uuid ? f.side : settings.value.coverShows
}

/**
 * The Station's current cover, from the cover signal. With `flip` (the big cover on the Station page) and both a song cover
 * and a Station logo, a click flips between them (user, 2026-12-18).
 */
export function CoverView(props: { size?: Size; flip?: boolean }) {
  const c = cover.value
  const np = nowPlaying.value
  const uuid = np.station?.uuid
  const logo = faviconFor(np.station)
  const song = c && c.source !== 'favicon' ? c : null
  const both = !!(logo && song)
  const side = coverSide(uuid)
  const pick = both && side === 'logo' ? { url: logo, source: 'favicon' as const, link: undefined } : c
  const art = <CoverArt size={props.size} station={np.station} url={pick?.url} source={pick?.source} link={pick?.link} title={trackSeed(np)} />
  if (!props.flip || !both || !uuid) return art
  const other = side === 'logo' ? 'song' : 'logo'
  return (
    <button
      class="mr-cover-flip"
      onClick={() => (coverFlip.value = { uuid, side: other })}
      title={other === 'logo' ? "show the Station's logo" : "show the song's cover"}
      aria-label={other === 'logo' ? "Cover: the song's. Show the Station's logo" : "Cover: the Station's logo. Show the song's cover"}
    >
      {art}
    </button>
  )
}

export function CoverArt(props: CoverArtProps) {
  const size = props.size ?? 'md'
  const px = COVER_PX[size]
  const grid = gridFor(size)
  const style = settings.value.coverStyle
  const p = palette.value
  const { url, source, station } = props
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [, bump] = useState(0)
  // Image mode only: these states belong to one URL, so a new cover never inherits a broken or loaded state.
  const [badUrl, setBadUrl] = useState<string | undefined>(undefined)
  const [okUrl, setOkUrl] = useState<string | undefined>(undefined)
  // A picture whose site sends no CORS headers (most Station logos: user, 2026-12-19, MANGORADIO's mango) fails a
  // cross-origin load: it is tried once more as a plain image. Shown, never read.
  const [plainTry, setPlainTry] = useState<string | undefined>(undefined)
  // Pixel mode, the same picture: it cannot be read and matched to the Theme, so it is drawn small and scaled up, blocky, in
  // its own colours (`plain`), instead of seeded art.
  const [plain, setPlain] = useState<{ url: string; img: HTMLImageElement } | null>(null)

  const pixel = style === 'pixel'
  const raw = pixel && url ? peekGrid(url, grid) : undefined
  useEffect(() => {
    if (!pixel || !url || peekGrid(url, grid) !== undefined) return
    let dead = false
    void loadGrid(url, grid, hexToRgb(p.bg)).then(() => !dead && bump((n) => n + 1))
    return () => {
      dead = true
    }
  }, [pixel, url, grid, p.bg])

  useEffect(() => {
    if (!pixel || !url || raw !== null || plain?.url === url) return
    let dead = false
    const img = new Image()
    img.referrerPolicy = 'no-referrer'
    img.decoding = 'async'
    img.onload = () => !dead && setPlain({ url, img })
    img.src = url
    return () => {
      dead = true
    }
  }, [pixel, url, raw])
  const plainCover = pixel && !!url && raw === null && plain?.url === url

  const imageBad = !pixel && !!url && badUrl === url
  // the picture is only mounted while it can still load; it stays hidden over the seeded art until it has
  const mountImage = !pixel && !!url && !imageBad
  const showImage = mountImage && okUrl === url
  const pixelCover = pixel && !!url && !!raw
  // a real cover that is still loading (or never answers) shows seeded art meanwhile, never an empty frame
  const loading = (pixel && !!url && raw === undefined && source !== 'favicon') || (mountImage && !showImage)
  const art: PixelArt | { size: number; rgba: Uint8ClampedArray } | null = useMemo(() => {
    if (!station) return null
    if (pixelCover && url && raw) return pixelateCached(url, grid, raw, { bg: p.bg, fg: p.fg, accent: p.accent })
    return seedArtCached({ id: station.uuid, title: props.title, name: station.name, size: grid, theme: p })
  }, [station?.uuid, station?.name, props.title, pixelCover, url, raw, grid, p.bg, p.surface, p.fg, p.muted, p.accent, p.accent2, p.warn])

  useLayoutEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    try {
      const ctx = cv.getContext('2d')
      if (!ctx) return
      if (plainCover && plain) {
        // The picture, centre-cropped to a square and drawn at the grid's size: the frame scales it up blocky.
        const { img } = plain
        const side = Math.min(img.naturalWidth, img.naturalHeight)
        cv.width = grid
        cv.height = grid
        ctx.imageSmoothingEnabled = true
        ctx.fillStyle = p.bg
        ctx.fillRect(0, 0, grid, grid)
        ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, grid, grid)
        return
      }
      if (!art) return
      cv.width = art.size
      cv.height = art.size
      ctx.putImageData(new ImageData(art.rgba as Uint8ClampedArray<ArrayBuffer>, art.size, art.size), 0, 0)
    } catch {
      // no canvas (test DOM): the data-art attribute still says what is shown
    }
  }, [art, plainCover, plain, grid, p.bg])

  if (!station) return null
  const kind = showImage ? 'image' : pixelCover || plainCover ? 'pixel' : 'seed'
  const shown = kind === 'image' || kind === 'pixel'
  const via = !shown ? null : source === 'itunes' ? 'via Apple Music' : source === 'wiki' ? 'via Wikipedia' : null
  return (
    <div class={`mr-cover mr-cover--${size}`}>
      <div class="mr-cover__frame" style={{ width: `${px}px` }} data-art={kind} data-loading={loading ? '1' : undefined}>
        <canvas key={pixelCover ? 'pixel' : plainCover ? 'plain' : 'seed'} ref={canvasRef} class="mr-cover__canvas" width={grid} height={grid} hidden={showImage} />
        {mountImage && (
          <img
            key={`${url}|${plainTry === url ? 'plain' : 'cors'}`}
            class={`mr-cover__img${source === 'favicon' ? ' is-favicon' : ''}${showImage ? '' : ' is-pending'}`}
            src={url}
            alt=""
            referrerpolicy="no-referrer"
            crossorigin={plainTry === url ? undefined : 'anonymous'}
            onLoad={() => setOkUrl(url)}
            onError={() => (plainTry === url ? setBadUrl(url) : setPlainTry(url))}
          />
        )}
      </div>
      {via &&
        (safeHttpsUrl(props.link) ? (
          <a class="mr-cover__via" href={safeHttpsUrl(props.link)} target="_blank" rel="noopener noreferrer">
            {via}
          </a>
        ) : (
          <span class="mr-cover__via">{via}</span>
        ))}
    </div>
  )
}
