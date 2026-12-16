# Design rules

monkale-fm looks like a well-configured modern terminal (Ghostty, kitty, WezTerm): a crisp monospace grid, flat colour, no gimmicks. These rules are binding for every screen, on desktop, tablet and phone. Contract tests enforce what can be checked; reviewers enforce the rest.

## 1. The terminal look

1. **Grid.** One monospace font at one base size (plus bold, and at most one larger size for the wordmark). No proportional fonts anywhere, including inputs, buttons, badges and modals. Spacing in `ch` / `lh`; elements align to character cells.
2. **Colour.** Only Theme tokens, used like an ANSI palette: `fg`, `bg`, `muted` (dim), and accents used sparingly for meaning. No gradients except inside data Visualizers.
3. **No effects.** No glow, `box-shadow`, `text-shadow`, blur or `backdrop-filter`, and no `border-radius` (0 everywhere). Circles appear only as text glyphs (`●`, `○`).
4. **Borders.** 1 px lines in the border token, with box titles inline on the top border. A focused pane uses the `fg` or accent colour, never a glow.
5. **Controls** look like terminal UI: `[ label ]` text or a bordered cell. Hover and focus use reverse video or an underline, never a filled pill. At most one solid accent button per screen. Touch targets get padding but still read as text.
6. **Selection** is reverse video, like a terminal list. The playing item gets a `▶` in the accent colour.
7. **Motion.** Only the blinking block cursor in inputs, and live data (Visualizers, meters, elapsed time). No eased animation: zoom, pan, toasts and hover transitions are instant.
8. **Map.** Character-cell art: dim dot land, faint dotted borders, crisp glyphs for Stations `●`, Favorites `♥`, Listeners `◆`, the playing Station `▶` in a reverse-video cell, clusters as `[12]`. Same monospace font for labels.
9. **Images** (covers, avatars, favicons): square, inside a 1 px box, no rounded corners. Pixel sprites stay pixel-crisp (`image-rendering: pixelated`).
10. **Status line**: vim / tmux style: a mode block on the left, segments separated by `│`, flat.

### The one exception: wallpaper Themes

A Theme may have a background picture (an original, procedural pixel-art scene). Over it the panels are translucent (`panelAlpha` 0.72 to 0.85), with no blur. The contract tests check that text stays readable on the panel colour blended over both black and white pixels. Nothing else may be translucent.

## 2. Keyboard

- **Keys** cover every frequent action, one key each. **`:` commands** exist only for actions with an argument, or that are rare or risky. No command duplicates a single-key action.
- **Window keys** show in brackets before the window title (`[s] STATIONS`, `[m] MAP`, `[v] VISUALIZER`): muted brackets, accent letter.
- **`?`** toggles a key-label overlay: every actionable control shows its key as one badge style (`data-key`). `:help` is the full reference.
- Every key needs a label (`data-key`), a key-guide entry and a Help row. A control with a key and no label is a bug.
- Phones and tablets show no key labels; everything works by touch.

## 3. Visualizers

- Cell-quantised, and **nothing allocated per frame** (preallocate typed arrays).
- Colours come from the Theme ramp `accent2 → warn → error`, so every Visualizer works in every Theme.
- Respect `prefers-reduced-motion`.
- One file per mode in `src/viz/modes/<id>.viz.ts`, found automatically. `panel` is an ordinary mode (the default). See [CONTRIBUTING.md](../CONTRIBUTING.md).

## 4. Themes

- One file per Theme in `src/themes/<id>.theme.ts`: eight flat tokens (`bg surface fg muted accent accent2 warn error`), optionally `border`.
- Contrast is checked automatically (fg 4.5, muted / accent / status colours 3.0).
- Adapted palettes credit their source and licence in the file.

## 5. Settings and text

- Settings holds **only settings**: a toggle, a choice, a text input or a button. Explanations live in About, once.
- Hints are 9 words or fewer, or absent. Plain English, no jargon.
- What other Listeners can see, and what leaves the browser, is explained in the Social readme and the consent dialog, from one shared component.

## 6. Layout

- **Phone** (touch, under 600 px): single column, bottom navigation, accordion Settings.
- **Tablet and foldables** (touch, 600 to 1279 px): the desktop's two panes with 44 px targets. Folding and unfolding switch layouts live.
- **Desktop**: everything else.
- Layouts are decided by size and pointer, in `src/ui/mobile.ts` (`layoutFor`).

## 7. Code layout

```
src/core/      shared types, the store (signals), persistence. Change deliberately.
src/api/       Radio Browser client
src/search/    query language, planning, fuzzy fallback, "lucky"
src/audio/     player, EQ, ICY and now-playing, recording
src/viz/       Visualizers and their scheduler
src/discover/  Discover: search, map, Live
src/station/   Now playing (a sheet over the pages)
src/library/   Favorites and History
src/social/    Nostr: Presence, Station Rooms, Persona
src/themes/    Theme registry
src/ui/        shell, keymap, commands, Settings
src/data/      export, import, share links
src/extras/    covers, pixel art, the world map
```

Each module exposes its public surface through its `index.ts`; import other modules only through it. No new dependencies without discussion.
