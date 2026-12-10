import { TerrainRenderer } from '../render-dots'
import { legacyViz } from './_legacy'

export default legacyViz(
  { id: 'terrain', label: 'terrain', description: 'Scrolling spectrum history as ridge lines in perspective.', needs: 'mono', order: 60 },
  () => new TerrainRenderer(),
)
