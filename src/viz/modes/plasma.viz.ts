import { PlasmaRenderer } from '../render-fx'
import { legacyViz } from './_legacy'

export default legacyViz(
  { id: 'plasma', label: 'plasma', description: 'Sine interference that bends with the bands, in coarse cells.', needs: 'mono', order: 80 },
  () => new PlasmaRenderer(),
)
