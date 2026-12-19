// Zoom levels the renderer and the map state share. Pure constants, so render.ts needs no app state.

/** From this zoom the map draws state and province borders (state.ts fetches them then). */
export const ADMIN1_ZOOM = 4
/** From this zoom it also names the states and provinces, where cities and Stations leave room. */
export const ADMIN1_NAMES_ZOOM = 8
