import { LightningRenderer } from '../render-fx'
import { legacyViz } from './_legacy'

export default legacyViz(
  { id: 'lightning', label: 'lightning', description: 'Bolts strike on beats and on a timer.', needs: 'mono', order: 90 },
  () => new LightningRenderer(),
)
