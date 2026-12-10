// Visualizer registry. Every `src/viz/modes/<id>.viz.ts` is picked up here by import.meta.glob: there is no list to edit.
// The scheduler's painter, the Panel and Full screen mode lists, `v`/`V` cycling and `:viz` completion read VIZ / VIZ_IDS.
import type { VizModeDef } from './types'

export { defineViz, type VizCtx, type VizFrame, type VizModeDef, type VizNeeds } from './types'

const modules = import.meta.glob<{ default?: VizModeDef }>('./*.viz.ts', { eager: true })

/** One discovered file: its path (for error messages) and what it exported. Used by the contract test. */
export interface VizEntry {
  file: string
  def: VizModeDef
}

export const VIZ_ENTRIES: VizEntry[] = []
/** Files that did not export a usable VizModeDef. The app skips them; the contract test fails on them. */
export const VIZ_PROBLEMS: string[] = []

const seen = new Set<string>()
for (const [path, mod] of Object.entries(modules)) {
  const file = `src/viz/modes/${path.replace('./', '')}`
  const def = mod.default
  if (!def || typeof def !== 'object' || typeof def.id !== 'string' || typeof def.render !== 'function') {
    VIZ_PROBLEMS.push(`${file}: needs \`export default defineViz({ id, label, description, needs, render })\``)
    continue
  }
  if (seen.has(def.id)) {
    VIZ_PROBLEMS.push(`${file}: duplicate Visualizer id '${def.id}'`)
    continue
  }
  seen.add(def.id)
  VIZ_ENTRIES.push({ file, def })
}

VIZ_ENTRIES.sort((a, b) => (a.def.order ?? 1e6) - (b.def.order ?? 1e6) || a.def.id.localeCompare(b.def.id))

/** Every registered Visualizer, in picker order. */
export const VIZ: readonly VizModeDef[] = VIZ_ENTRIES.map((e) => e.def)
/** Ids in picker order. */
export const VIZ_IDS: readonly string[] = VIZ.map((v) => v.id)
/** The measuring view: first in the picker and the default (spec §29). */
export const PANEL_ID = 'panel'
export const DEFAULT_VIZ_ID = PANEL_ID

const byId = new Map(VIZ.map((v) => [v.id, v]))

export function hasViz(id: string): boolean {
  return byId.has(id)
}

/** The mode with this id, or the default mode when the id is unknown (an old setting, a removed file). */
export function getViz(id: string): VizModeDef {
  return byId.get(id) ?? byId.get(DEFAULT_VIZ_ID) ?? VIZ[0]
}
