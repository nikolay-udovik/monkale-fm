// Which build this is: the git commit (and its date) baked in by vite.config.ts. No build timestamp, so one commit builds to one CID.

/** Short commit, `-dirty` when the source differed from it, `dev` when git was unavailable. */
export const BUILD_COMMIT: string = typeof __BUILD_COMMIT__ === 'string' && __BUILD_COMMIT__ ? __BUILD_COMMIT__ : 'dev'
/** Commit date, `YYYY-MM-DD`, or empty. */
export const BUILD_DATE: string = typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : ''

/** `build 231b78e · 2026-12-10` (the tooltip and the About row). */
export function buildLabel(commit = BUILD_COMMIT, date = BUILD_DATE): string {
  return date ? `build ${commit} · ${date}` : `build ${commit}`
}

/** `monkale-fm build 231b78e (2026-12-10)` (what a click copies, for a bug report). */
export function buildCopyText(commit = BUILD_COMMIT, date = BUILD_DATE): string {
  return `monkale-fm build ${commit}${date ? ` (${date})` : ''}`
}
