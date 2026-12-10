import { MiniBarsRenderer, SpectrumRenderer } from '../render-bars'
import { legacyViz } from './_legacy'

export default legacyViz(
  { id: 'spectrum', label: 'spectrum', description: 'Segmented bars per frequency band, with slow peak-hold caps.', needs: 'mono', order: 10 },
  (mini) => (mini ? new MiniBarsRenderer() : new SpectrumRenderer()),
)
