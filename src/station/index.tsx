// Station page: the room for what's playing. Owner: station agent. Spec §17, §29.
import type { TabModule } from '../core/types'
import { StationView, stationOnKey } from './StationView'

export const stationTab: TabModule = { id: 'station', label: 'STATION', View: StationView, onKey: stationOnKey }
export { StationView, stationOnKey, shownStation, playPreview } from './StationView'
export { eqDrawerOpen, setEqDrawer, toggleEqDrawer, previewSignal, EQ_DRAWER_KEY } from './state'
