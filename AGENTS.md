# AGENTS.md

monkale-fm: a console-style web radio (single page, IPFS + ENS). Stack: Preact 11 (`class`, types from `'preact'`), `@preact/signals`, TypeScript 7 strict, Vite 8, bun. Use `task dev`, `task test`, `task build` (Taskfile.yml lists the rest).

## Where things live

- `src/core/` shared types and store; changes go through the orchestrator.
- `src/themes/` Theme registry, one `<id>.theme.ts` per Theme.
- `src/viz/modes/` Visualizer registry, one `<id>.viz.ts` per mode; `src/viz/` holds the scheduler and renderers.
- `src/ui/` shell, keymap, commands, Settings. Other modules: `docs/design.md` §7.

## Rules

- The terminal design system, `docs/design.md`, is binding: one monospace grid, flat colour from Theme tokens, no glow, shadow, blur, `border-radius` or gradients outside data Visualizers.
- Visualizers allocate nothing per frame and stay cell-quantised.
- Never build into `dist/`: it holds the pinned release. Build elsewhere: `npx vite build --outDir <dir>`.
- No new dependencies. Ask the orchestrator.

## Skills

- Adding a Theme: `.claude/skills/add-theme/SKILL.md`.
- Adding a Visualizer: `.claude/skills/add-visualizer/SKILL.md`.
- Human-facing version of both: `CONTRIBUTING.md`.
