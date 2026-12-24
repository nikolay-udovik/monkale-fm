// Social mode and the Account. Owner: social agent. Spec §11, §21, research/03 + research/22.
// Transport seam: transport.ts (types) and nostr.ts (the Nostr implementation). Everything else is Nostr-agnostic.
export type { PresencePayload, SocialTransport, Unsubscribe } from './transport'
export { initAccount, setNick, newPersona, personaOfAccount } from './account'
export { initSocial, refreshPresence, presenceSyncedAt, peekRoom, peekStation, roomMessagesFor, roomStatsFor, chatUnread, markChatRead, requestNewPersona, hasConsent, recordConsent, socialBlockedReason, setSocialEnabled, sendRoomMessage, mutePubkey, unmutePubkey, joinStation, onRoomArrival, onRoomJoin, roomStation, type RoomArrival, type RoomJoin } from './engine'
export { SocialModals } from './SocialModals'
export { chatPanelsOn, chatPanelsShown } from './panels'
export { StationRoomPanel, WhoIsHerePanel, roomOnKey, listenersOn, type RoomRef } from './SocialView'
export { LISTENING_STATES } from './presence'
export { PersonaAvatar, PersonaTag, Who, CcFlag } from './PersonaAvatar'
export { myCountry, shownCountry, resolveListenerCountry, countryName, countryEntries, filterCountries, validCc, setListenerCountry, countryLabel } from './country'
export { countryPicker, askConfirm } from './modals'
export { personaName, personaTag, personaColors, personaSprite } from './persona'
