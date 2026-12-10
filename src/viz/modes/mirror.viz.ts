import { MirrorRenderer } from '../render-bars'
import { legacyViz } from './_legacy'

export default legacyViz(
  { id: 'mirror', label: 'mirror', description: 'The spectrum mirrored around the middle line.', needs: 'mono', order: 20 },
  () => new MirrorRenderer(),
)
