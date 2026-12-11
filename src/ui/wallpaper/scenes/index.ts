import type { SceneDef } from './types'
import sakuraDusk from './sakuraDusk'
import neonAlley from './neonAlley'
import vaporwave from './vaporwave'
import lofiRoom from './lofiRoom'
import natsuSummer from './natsuSummer'
import snowfall from './snowfall'
import digitalRain from './digitalRain'

export type { SceneDef, SceneInstance, SceneOptions, SceneTokens } from './types'

/** Every scene a Theme's `wallpaper.scene` can name. */
export const SCENES: Readonly<Record<string, SceneDef>> = { [sakuraDusk.id]: sakuraDusk, [neonAlley.id]: neonAlley, [vaporwave.id]: vaporwave, [lofiRoom.id]: lofiRoom, [natsuSummer.id]: natsuSummer, [snowfall.id]: snowfall, [digitalRain.id]: digitalRain }

/** The scene with this id, or the default one for an unknown id. */
export function getScene(id: string): SceneDef {
  return SCENES[id] ?? sakuraDusk
}
