---
name: add-theme
description: Add a Theme to monkale-fm, a new color scheme or palette, including one adapted from an open-source terminal theme. Use for "add a theme", "new theme", "port the X palette", "dark/light theme".
---

# Add a Theme

A Theme is one file, `src/themes/<id>.theme.ts`. The registry finds it by glob, so the file alone adds it to `:theme`, `t`/`T` cycling and the Settings picker. `src/themes/contract.test.ts` checks it.

1. Pick the id: lowercase letters, digits and `-`. The file name is `<id>.theme.ts`.
2. Copy `src/themes/_template.theme.ts.txt` to that path. Its comments are the field reference; `src/themes/types.ts` documents each token.
3. Choose the palette.
   - Original: `author: 'monkale-fm'`.
   - Adapted from another project: fetch the hex values and the licence from the official repo, then set `author`, `source` (repo URL) and `license` (SPDX id). Take colours from the repo; never from memory.
4. Keep `docs/design.md` in mind: flat terminal colours used like an ANSI palette. A Theme has no gradients, glow or translucency.
5. Run `bun run test src/themes`. Each failure message begins with your file path. Adjust tokens until every check passes (thresholds: `CONTRIBUTING.md`, "What the Theme tests enforce").
6. Run `npx tsc --noEmit`. It must be clean.
7. Preview with `bun run dev` and `:theme <id>`: look at the Station page and Settings. Done when the tests and the typecheck pass and the page reads well.

Edit only your own file. The registry, `src/ui/themes.ts` and the tests stay untouched.


## Wallpaper Themes (the one translucency exception)

A Theme may declare `wallpaper: { scene, panelAlpha, dim? }` (see `sakura.theme.ts` and `docs/design.md`). Only then do docked panels become translucent over the background picture. No blur on panels; text, borders and selection stay opaque. The contract test checks contrast of the panel colour blended at `panelAlpha` over black and over white. Scenes live in `src/ui/wallpaper/scenes/` and must be original art (no third-party images).

A new picture means a new scene: write `src/ui/wallpaper/scenes/<name>.ts` (`defineScene`, helpers in `scenes/kit.ts`), register it in `scenes/index.ts`, and add it to the `describe.each` list in `src/ui/wallpaper/wallpaper.test.ts` (determinism for the same seed and size, opaque pixels, calm animation). Original art only, at the low internal size, landscape and portrait. Existing examples: `sakura-dusk`, `neon-alley`, `vaporwave`, `lofi-room`, `natsu-summer`, `snowfall`.
