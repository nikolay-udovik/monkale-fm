// The pages in TAB_IDS order (keys 1-3), and the Now playing sheet (`station`, not a tab: opened over a page). The EQ is in
// Now playing, the Log a Settings section.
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
