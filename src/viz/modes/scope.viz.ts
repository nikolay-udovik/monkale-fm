import { ScopeRenderer } from '../render-dots'
import { legacyViz } from './_legacy'

export default legacyViz(
  { id: 'scope', label: 'scope', description: 'The waveform as a dot trace with a short phosphor trail.', needs: 'mono', order: 30 },
  () => new ScopeRenderer(),
)
