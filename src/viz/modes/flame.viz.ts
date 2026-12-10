import { FlameRenderer } from '../render-bars'
import { legacyViz } from './_legacy'

export default legacyViz(
  { id: 'flame', label: 'flame', description: 'Rising heat from the spectrum, drawn in coarse cells.', needs: 'mono', order: 40 },
  () => new FlameRenderer(),
)
