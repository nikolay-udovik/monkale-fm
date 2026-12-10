// The four pages in TAB_IDS order (keys 1-4). Equalizer and Log are not pages: the EQ is on the Station page, the Log a Settings section.
import type { TabId, TabModule } from '../core/types'
import { TAB_IDS } from '../core/types'
import { discoverTab } from '../discover'
import { libraryTab } from '../library'
import { stationTab } from '../station'
import { settingsTab } from './Settings'

const ALL: TabModule[] = [discoverTab, stationTab, libraryTab, settingsTab]

export const TABS_BY_ID = Object.fromEntries(ALL.map((t) => [t.id, t])) as Record<TabId, TabModule>

/** Ordered as TAB_IDS. */
export const TABS: TabModule[] = TAB_IDS.map((id) => TABS_BY_ID[id])
