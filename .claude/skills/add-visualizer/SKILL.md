---
name: add-visualizer
description: Add a Visualizer to monkale-fm, a new audio visualization mode such as a spectrum, waveform, particle or stereo display. Use for "add a visualizer", "new viz mode", "new visualization", "another animation for the Station page".
---

# Add a Visualizer

A Visualizer is one file, `src/viz/modes/<id>.viz.ts`, with a default export from `defineViz`. The registry finds it by glob, so the file alone adds it to `:viz`, `v`/`V` cycling, the Panel and Full screen lists. `src/viz/modes/contract.test.ts` checks it.

1. Pick the id: lowercase letters, digits and `-`. The file name is `<id>.viz.ts`.
2. Copy `src/viz/modes/_template.viz.ts.txt` to that path.
3. Read the contract in `src/viz/modes/types.ts`: `VizModeDef`, `VizFrame` (the audio analysis) and `VizCtx` (canvas and cell grid). Pick `needs`: `'mono'` for most modes, `'stereo'` for L/R displays, `'none'` for audio-free ones.
4. Study the closest existing mode: `waterfall.viz.ts` (image per cell), `radial.viz.ts` (dot grid), `lightning.viz.ts` (capped dots, on the beat), `goniometer.viz.ts` (stereo).
5. Write `render` to these rules (`docs/design.md`, `CONTRIBUTING.md`):
   - Draw on `ctx.grid` cells or the 2x4 dot grid (`src/viz/cells.ts`).
   - Take colours from `frame.pal`; every fill is flat.
   - Allocate in `init` or after a `ctx.gen` change. `render` creates no objects, arrays or closures.
   - Keep all buffers in the returned `state`, per canvas.
   - Take randomness from `ctx.rng`.
   - Draw less when `ctx.lite` is true.
6. Run `bun run test src/viz`. Each failure message begins with your file path. Done when every check passes: silent, loud, stereo and mono frames, resize, no glow effects, median frame time under 4 ms.
7. Run `npx tsc --noEmit`. It must be clean.
8. Preview with `bun run dev`, play a Station, then `:viz <id>` and `F` (Shift+f) for full screen.

Edit only your own file. The registry, `painter.ts` and the tests stay untouched.
