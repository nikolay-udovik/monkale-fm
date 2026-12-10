import { LaserRenderer } from '../render-fx'
import { legacyViz } from './_legacy'

export default legacyViz(
  { id: 'laser', label: 'laser', description: 'A beam sweeps the pane, bent by the waveform.', needs: 'mono', order: 70 },
  () => new LaserRenderer(),
)
