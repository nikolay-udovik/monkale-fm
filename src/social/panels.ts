// Whether the chat and Social panels are on screen: only while Social mode is on (the Station Room needs it).
import { computed } from '@preact/signals'
import { settings } from '../core/store'

/** True when the Station Room and "who's here" are shown. False: layouts drop their chat column. */
export const chatPanelsOn = computed(() => settings.value.socialEnabled)

/** Non-reactive read, for key handlers. */
export const chatPanelsShown = (): boolean => settings.peek().socialEnabled
