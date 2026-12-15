// What the phone's back button closes, topmost first (see backNav.ts). A modal before the sheet under it, a sheet before
// the pane under it, a pane before the page.
import { activeTab, helpOpen, vizFullscreen } from '../core/store'
import { confirmRequest, consentRequest, countryPicker } from '../social/modals'
import { dataModal } from '../data'
import { closeShare, shareTarget } from '../share'
import { eqSheetOpen } from '../audio'
import { setVizFullscreen } from '../viz'
import { backToList, filtersOpen, leaveSearching, mobilePane, searching } from '../discover/map/state'
import { settingsOpen } from './Settings'
import { onBack } from './backNav'

export function registerBackSteps(): void {
  // Modals and sheets.
  onBack({ open: () => !!confirmRequest.value, close: () => confirmRequest.value?.resolve(false) })
  onBack({ open: () => !!consentRequest.value, close: () => consentRequest.value?.resolve(false) })
  onBack({ open: () => countryPicker.value, close: () => (countryPicker.value = false) })
  onBack({ open: () => dataModal.value !== null, close: () => (dataModal.value = null) })
  onBack({ open: () => !!shareTarget.value, close: closeShare })
  onBack({ open: () => eqSheetOpen.value, close: () => (eqSheetOpen.value = false) })
  onBack({ open: () => helpOpen.value, close: () => (helpOpen.value = false) })
  onBack({ open: () => vizFullscreen.value, close: () => setVizFullscreen(false) })
  // Discover: the filter sheet, then the map or chat pane, then the search.
  const onDiscover = () => activeTab.value === 'discover'
  onBack({ open: () => onDiscover() && filtersOpen.value, close: () => (filtersOpen.value = false) })
  onBack({ open: () => onDiscover() && mobilePane.value !== 'list', close: backToList })
  onBack({ open: () => onDiscover() && searching.value, close: leaveSearching })
  // Settings: the open section.
  onBack({ open: () => activeTab.value === 'settings' && settingsOpen.value !== null, close: () => (settingsOpen.value = null) })
}
