# Contributing to MonkaleFM

MonkaleFM is a console-style web radio: Preact 11, `@preact/signals`, TypeScript 7 strict, Vite 8, bun. The easiest contributions are a new **Theme** or a new **Visualizer**: each is one file, found automatically, and checked by contract tests.

```
bun install
task dev        # dev server (or: bun run dev)
task test       # vitest; same as `bun run test`
task build      # production build into dist/ (release flow only; use --outDir elsewhere for experiments)
```

## Project layout

```
src/themes/        Theme registry: one <id>.theme.ts per Theme, index.ts, contract.test.ts
src/viz/modes/     Visualizer registry: one <id>.viz.ts per mode, index.ts, contract.test.ts
src/viz/           scheduler, analysis, painter, panel, full screen, shared renderers
src/ui/            shell, keymap, commands (`:theme`, `:viz`), Settings
src/core/          shared types, store (signals), persistence
src/audio/ src/discover/ src/social/ ...   other modules; see docs/design.md §7
```

Design rules: **[docs/design.md](docs/design.md)** (the terminal design system, keys, Themes and Visualizers) is binding.

## Add a Theme

1. Copy `src/themes/_template.theme.ts.txt` to `src/themes/<id>.theme.ts`. The id is lowercase letters, digits and `-`, and equals the file name.
2. Fill `id`, `name`, `dark` and the eight tokens: `bg surface fg muted accent accent2 warn error`. `border` is optional (derived when absent).
3. Own palette: `author: 'monkale-fm'`. Adapted palette: set `author`, `source` (repo URL) and `license` (SPDX id), and copy hex values from the official repo after checking its licence. The licence must allow reuse of the colours.
4. Run `bun run test`. Fix every message naming your file.
5. Preview: `bun run dev`, then `:theme <id>` in the command line (press `:`), or `t`/`T` to cycle. Check the Station page and Settings.

No list to edit: the file appears in `:theme` completion, `t`/`T` cycling and the Settings picker. Contributors may set `order` to place it in the cycle.

### What the Theme tests enforce

| Check | Rule |
| --- | --- |
| tokens | all eight present as `#rrggbb`, no unknown keys |
| ids | unique, lowercase, equal to the file name |
| `fg` on `bg` | contrast at least 4.5 |
| `muted` on `bg` | at least 3.0, and dimmer than `fg` |
| `accent`, `accent2`, `warn`, `error` on `bg` | at least 3.0 |
| `dark` flag | `true` means `bg` is darker than `fg`; light Themes set `false` (see `paper`) |
| `surface` | differs from `bg` |
| `border` | contrast with `bg` above 1.6 and below `muted` |
| label on a solid accent button | contrast at least 3.0 |
| credit | `source` and `license` present when `author` is not `monkale-fm` |

## Add a Visualizer

1. Copy `src/viz/modes/_template.viz.ts.txt` to `src/viz/modes/<id>.viz.ts`.
2. Fill `id`, `label`, `description` (one sentence), `needs`, then write `render`.
3. Run `bun run test`. Fix every message naming your file.
4. Preview: `bun run dev`, play a Station, then `:viz <id>`. Press `F` (Shift+f) for full screen, `v`/`V` to cycle. Try it on a mono Station too.

The contract lives in `src/viz/modes/types.ts` (`VizModeDef`, `VizFrame`, `VizCtx`), with every field documented.

```ts
export default defineViz<State>({
  id, label, description,
  needs: 'mono' | 'stereo' | 'none',
  order?,                       // position in pickers and `v` cycling
  init?(ctx): State,            // per-canvas state; allocate buffers here
  render(frame, ctx): void,     // draw one frame
  dispose?(ctx): void,
})
```

- `frame` is the shared analysis, one reused object: `bands` and `peaks` (96 log-spaced values, 0..1), `energy`, `wave` with `waveStart`/`waveLen` (mono), `left`/`right`/`samples`/`stereo` (when `needs: 'stereo'`), `beat`, `pulse` (beat flash 1..0), `now`, `dt`, and `pal` (Theme colours).
- `ctx` is the canvas: `g` (2D context), `W`/`H`, `grid` (text cells: `cols rows cw ch ox oy`), `gap`, `px`, `font`, `gen`, `mini`, `lite`, `rng`, and `state`.
- `ctx.gen` changes when the canvas size, cell grid or Theme changes. Rebuild every cache keyed on size or colour then.
- `needs: 'stereo'` modes receive a mono source as `stereo: false` with `left` equal to `right`. Draw something sensible.

### Rules for Visualizers

- Draw on the cell grid (`ctx.grid`) or the 2x4 dot grid inside each cell (`dotDims`, `dotRect` in `src/viz/cells.ts`). Edges land on whole device pixels.
- Colours come from `frame.pal`. Flat fills. No glow, `shadowBlur`, `filter`, blur or additive blending (docs/design.md). Peak caps are plain cells.
- Allocate nothing per frame: no `new`, no array literals, no closures in `render`. Reuse typed arrays held in `state`. Use `ctx.rng` instead of `Math.random()`.
- Keep per-canvas buffers in `state`. Two canvases can show your mode at the same time.
- Stay cheap: the Station page runs at 30 fps and the budget is about 8% of one core (docs/design.md §3). When `ctx.lite` is true, draw less. Cap loops (see `lightning.viz.ts` for a hard cap on the dots a bolt may hold).
- Beat flashes are on or off. Fades are limited to data shading.

### What the Visualizer tests enforce

| Check | Rule |
| --- | --- |
| ids | unique, lowercase, equal to the file name |
| metadata | `label` and `description` present, `needs` is `mono`, `stereo` or `none` |
| render | silent, loud, stereo and mono frames at 120x40 and 3x2 cells without throwing |
| resize | survives a size change, a `ctx.gen` bump, `lite`, and the mini box |
| state | per canvas: two instances do not interfere |
| effects | no `shadowBlur`, shadow colour, `filter` or `lighter` blending |
| speed | median render under 4 ms over 50 frames, on a mock canvas |
| stereo | `needs: 'stereo'` modes accept a mono source and empty input |

## Checklist before a pull request

- `bun run test` and `bun run typecheck` pass.
- The new file name equals its `id`.
- Theme: credit and licence given for any adapted palette; looked at on the Station page.
- Visualizer: looked at at 30 fps in full screen with real audio, mono and stereo.
- No new dependencies.

## For AI-assisted work

`AGENTS.md` orients coding agents. Claude Code skills `add-theme` and `add-visualizer` in `.claude/skills/` walk through the same steps.


## Wallpaper Themes (the one translucency exception)

A Theme may declare `wallpaper: { scene, panelAlpha, dim? }` (see `sakura.theme.ts` and docs/design.md). Only then do docked panels become translucent over the background picture. No blur on panels; text, borders and selection stay opaque. The contract test checks contrast of the panel colour blended at `panelAlpha` over black and over white. Scenes live in `src/ui/wallpaper/scenes/` and must be original art (no third-party images).

Four more wallpaper Themes ship with their own scenes: `neon-alley` (scene `neon-alley`), `vaporwave` (`vaporwave`), `lofi` (`lofi-room`) and `natsu` (`natsu-summer`), next to `sakura` (`sakura-dusk`).

To add a scene:

1. Write `src/ui/wallpaper/scenes/<name>.ts` with `defineScene({ id, label, create({ w, h, seed, tokens }) })`. `create` returns `{ w, h, animated, frame(raster, t) }`. `frame(r, 0)` is the still picture; later `t` (seconds) may move things calmly. Helpers for gradients, glows, polygons, sprites and blits are in `scenes/kit.ts`.
2. Register it in `scenes/index.ts`, then name its `id` in the Theme's `wallpaper.scene`.
3. Draw at the given low internal size (the layer uses 180 px on the short side: about 320x180 landscape, about 180x390 portrait). Handle both shapes. The same seed and size must give the same pixels; use `makeRng(seed)` and `hash2`, never `Math.random`.
4. Keep it original (no third-party art, no real words or brands, no people unless the spec asks), with a limited palette, a clear light source and layered depth. No random noise: shapes and dither patterns only.
5. Motion is rain, clouds, steam and similar slow things. The layer calls `frame` at most 12 times a second, paused while the tab is hidden; with the system reduce-motion setting it draws only `frame(r, 0)`.
6. `src/ui/wallpaper/wallpaper.test.ts` is where scene determinism, opacity and animation checks live. Add your scene to its `describe.each` list.
