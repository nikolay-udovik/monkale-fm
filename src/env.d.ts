// Build constants defined in vite.config.ts (`define`). Same commit gives the same value: no build timestamp.
/** Short commit of the build, plus `-dirty` when the source differs from it; `dev` without git. */
declare const __BUILD_COMMIT__: string
/** Commit date, YYYY-MM-DD; empty without git. */
declare const __BUILD_DATE__: string
