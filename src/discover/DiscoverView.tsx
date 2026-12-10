// The Discover page: the sub-tabs (Search | Live), then either the query bar and Station list, or the Live list of what
// other Listeners play now. The right pane is the map, or the filter column while searching. Spec §16, §20, §27.
import { useEffect, useRef, useState } from 'preact/hooks'
import { getCursor, nowPlaying, search, setCursor, settings, socialState } from '../core/store'
import type { Station } from '../core/types'
import { flagEmoji } from '../core/flags'
import { SORT_KEYS, parseQuery } from '../search'
import { StationList } from '../ui/StationList'
import { Box, Empty, WinKey } from '../ui/kit'
import { FILTER_SECTIONS, applyFilterRow, filterRows, type FilterRow } from '../ui/facetItems'
import { SubTabs, type SubTabItem } from '../ui/SubTabs'
import { facetCursor } from '../ui/state'
import { toggleMapFocus } from '../ui/actions'
import { mobile } from '../ui/mobile'
import { kbps } from '../ui/format'
import { clampIndex } from '../ui/virtual'
import { CcFlag, PersonaAvatar, chatPanelsOn, StationRoomPanel, Who, WhoIsHerePanel, chatUnread, joinStation, peekRoom, presenceSyncedAt, setSocialEnabled } from '../social'
import { openShare } from '../share'
import { MapCanvas } from './map/MapCanvas'
import { SearchBar } from './SearchBar'
import { listHeader } from './map/inview'
import {
  discoverList,
  discoverRegion,
  discoverView,
  type DiscoverViewId,
  ensureMapData,
  fetchLiveStations,
  listIsInView,
  liveGroups,
  livePrivate,
  liveNowList,
  liveNowOn,
  liveSelf,
  refreshLive,
  selectedLiveApprox,
  selectedLiveUnknown,
  filtersOpen,
  leaveSearching,
  mobilePane,
  selectedLiveGroup,
  setDiscoverView,
  searching,
  setRegion,
  settledView,
  startSelectionSync,
} from './map/state'
import { activeFacet } from './logic'
import { ALONE_NOTE, liveSelfNote, updatedText, type LiveGroup } from './live'
import './discover.css'

/** Keep a button from taking DOM focus, so the keyboard stays with the page's own focus cycle. */
const noFocus = (e: MouseEvent) => e.preventDefault()

/**
 * The sub-tabs: `‹[ Search ] [ ◉ Live 3 ]›`. Live exists only with Social mode on (user, 2026-12-10: out of sight
 * when off), so with Social mode off there is one view and no sub-tab bar at all.
 */
export function discoverSubTabs(): SubTabItem[] {
  if (!settings.value.socialEnabled) return []
  return [
    { id: 'search', label: 'Search', title: 'Find Stations by name, tag, country or place' },
    { id: 'live', label: '◉ Live', count: liveGroups.value.length, title: 'Stations other Listeners play right now' },
  ]
}

function DiscoverSubTabs() {
  if (!settings.value.socialEnabled) return null
  return (
    <SubTabs
      items={discoverSubTabs()}
      active={discoverView.value}
      onChange={(id) => {
        setDiscoverView(id as DiscoverViewId)
        setRegion('list')
      }}
      label="Discover"
    />
  )
}

// ---------- the filter column (searching) ----------

/**
 * Sort, Country, Tags, Codec, Language and Bitrate as vertical lists with counts, in one scrolling column. A click toggles
 * the token in the query; `Tab` brings the keys here (`j`/`k` move, Enter toggles). Spec §27.
 */
export function FilterColumn() {
  const rows = filterRows()
  const region = discoverRegion.value
  const cur = Math.min(facetCursor.value, Math.max(0, rows.length - 1))
  const pq = parseQuery(search.value.query)
  const selRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (region === 'filters') selRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [cur, region, rows])
  const active = (r: FilterRow): boolean => (r.kind === 'sort' ? pq.sort[0]?.key === r.value : activeFacet(pq, r.kind, r.value))
  return (
    <div class="dc-fcol" role="listbox" aria-label="Filters">
      {rows.length <= SORT_KEYS.length && <div class="dc-fcol__note tone-muted">Filters by value appear once there are results.</div>}
      {FILTER_SECTIONS.map((sec) => {
        const mine = rows.map((r, i) => ({ r, i })).filter((x) => x.r.kind === sec.kind)
        if (mine.length === 0) return null
        return (
          <div class="dc-fcol__sec" key={sec.kind}>
            <div class="dc-fcol__h">{sec.title}</div>
            {mine.map(({ r, i }) => {
              const on = active(r)
              const sel = region === 'filters' && i === cur
              return (
                <button
                  key={`${r.kind}:${r.value}`}
                  ref={sel ? selRef : undefined}
                  role="option"
                  aria-selected={on}
                  class={`dc-frow${on ? ' is-on' : ''}${sel ? ' is-sel' : ''}`}
                  tabIndex={-1}
                  onMouseDown={noFocus}
                  onClick={() => {
                    facetCursor.value = i
                    applyFilterRow(r)
                  }}
                  title={`${on ? 'Remove' : r.kind === 'sort' ? 'Sort by' : 'Add'} ${r.label}`}
                >
                  <span class="dc-frow__mark" aria-hidden="true">{on ? '●' : ' '}</span>
                  <span class="dc-frow__label">
                    {r.kind === 'countries' && flagEmoji(r.value) && <span class="c-flag" aria-hidden="true">{flagEmoji(r.value)} </span>}
                    {r.label}
                  </span>
                  {r.count != null && <span class="dc-frow__n">{r.count}</span>}
                </button>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

/** Header of the list box: `results · 120 Stations`, or `in view · 8× · 37 Stations` while the map is zoomed in. */
function ListHeader() {
  const inview = listIsInView.value
  const n = discoverList.value.length
  const fuzzy = !inview && search.value.fuzzy
  const text = fuzzy ? `results · no exact match · ${n} close ${n === 1 ? 'match' : 'matches'}` : listHeader(inview, settledView.value.zoom, n)
  return (
    <span class={inview ? 'tone-accent' : 'tone-muted'} title={inview ? 'The list follows the map: zoom out or press 0 for the search results' : 'The search results'}>
      {text}
    </span>
  )
}

// ---------- Live view ----------

const join = (g: LiveGroup): void => void joinStation(g.stationUuid, g.stationName)

/** Social mode is off: say what Live is for, and offer the one-click way in (the consent dialog follows). */
function LiveOff() {
  return (
    <div class="dc-off">
      <div class="dc-off__title tone-accent">◉ Live shows what other Listeners are playing right now</div>
      <p>
        See what other Listeners are playing right now, and Join them with one key. With Social mode on, you announce the Station you play, under a generated persona and your country flag (you can turn that off). It runs over open Nostr relays, and you can switch it off any time.
      </p>
      <button class="mr-act is-primary dc-off__btn" onClick={() => void setSocialEnabled(true)}>
        [ Turn on Social mode ]
      </button>
    </div>
  )
}

function LiveRow(props: { g: LiveGroup; st: Station; sel: boolean; i: number }) {
  const { g, st } = props
  const self = liveSelf.value?.pubkey
  const playing = nowPlaying.value.station?.uuid === g.stationUuid
  const flag = flagEmoji(st.countrycode)
  const max = 5
  // We are always shown (first in our group), the rest collapse to the first few.
  const shown = props.sel ? g.listeners : g.listeners.slice(0, max)
  const more = g.listeners.length - shown.length
  const meta = [st.codec ? st.codec.toUpperCase() : '', st.bitrate ? kbps(st.bitrate) : ''].filter(Boolean).join(' · ')
  return (
    <div
      class={`dc-live${props.sel ? ' is-sel' : ''}${playing ? ' is-playing' : ''}`}
      data-i={props.i}
      onClick={() => setCursor('discover', props.i)}
      onDblClick={() => join(g)}
    >
      <span class="dc-live__head">
        <span class="c-play">{playing ? '▶' : ''}</span>
        <span class="c-namecell">
          {flag && <span class="c-flag" aria-hidden="true">{flag}</span>}
          <span class="c-name">{g.stationName.trim() || st.name.trim() || '(unnamed)'}</span>
        </span>
        {meta && <span class="dc-live__meta tone-muted">{meta}</span>}
        <span class="dc-live__count tone-accent2">◆ {g.listeners.length} listening</span>
        {g.mine ? (
          <span class="dc-live__now tone-accent2" title="You are playing this Station">
            playing
          </span>
        ) : (
          <button class="mr-act is-primary" tabIndex={-1} onMouseDown={noFocus} data-key={props.sel ? 'Enter' : undefined} title="Join: tune to this Station" onClick={(e) => (e.stopPropagation(), join(g))}>
            ▶ Join
          </button>
        )}
      </span>
      <span class="dc-live__who">
        {shown.map((l) =>
          l.pubkey === self ? (
            <span class="dc-live__p dc-live__you tone-accent" key={l.pubkey}>
              <Who pubkey={l.pubkey} label={l.label} size={16} cc={l.cc} /> (you)
            </span>
          ) : props.sel ? (
            <span class="dc-live__p" key={l.pubkey}>
              <Who pubkey={l.pubkey} label={l.label} size={16} cc={l.cc} />
            </span>
          ) : (
            <span class="dc-live__p" key={l.pubkey} title={l.label}>
              <PersonaAvatar pubkey={l.pubkey} size={16} />
              <CcFlag cc={l.cc} />
            </span>
          ),
        )}
        {more > 0 && <span class="tone-muted">+{more} more</span>}
      </span>
      {g.mine && g.listeners.length === 1 && (
        <span class="dc-live__alone tone-muted">
          {ALONE_NOTE}{' '}
          <button class="mr-act" tabIndex={-1} onMouseDown={noFocus} title="Share this Station: a link to open it here" onClick={(e) => (e.stopPropagation(), openShare(st))}>
            [ share ]
          </button>
        </span>
      )}
    </div>
  )
}

/** The Live header: when Presence last arrived, how many relays are connected, and `[r] refresh`. Ticks every second. */
export function LiveStatus() {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const st = socialState.value
  return (
    <span class="dc-livestat">
      <span class="tone-muted dc-livestat__t">{updatedText(presenceSyncedAt.value, now, st.connected, st.total)}</span>
      <button class="mr-btn dc-livestat__b" tabIndex={-1} onMouseDown={noFocus} onClick={() => refreshLive()} title="Ask the relays who is listening again (also every 2 minutes)" data-key="r">
        <WinKey k="r" />
        refresh
      </button>
    </span>
  )
}

/** The Live list: Stations Listeners play (ours first, with you in it), most Listeners first. The selected row shows everyone on it. */
function LiveList() {
  const social = settings.value.socialEnabled
  const groups = liveGroups.value
  const stations = liveNowList.value
  const key = groups.map((g) => g.stationUuid).join(',')
  useEffect(() => {
    if (key) void fetchLiveStations()
  }, [key])
  const cur = clampIndex(getCursor('discover'), groups.length)
  const selRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    selRef.current?.querySelector('.is-sel')?.scrollIntoView?.({ block: 'nearest' })
  }, [cur, key])
  if (!social) return <LiveOff />
  const note = liveSelfNote(liveSelf.value, livePrivate.value)
  if (groups.length === 0) {
    return (
      <>
        {note && <div class="dc-live__note tone-muted">{note}</div>}
        <Empty>Nobody else is listening right now · share a Station to invite friends</Empty>
      </>
    )
  }
  return (
    <div class="dc-livelist" ref={selRef}>
      {note && <div class="dc-live__note tone-muted">{note}</div>}
      {groups.map((g, i) => (
        <LiveRow key={g.stationUuid} g={g} st={stations[i]!} i={i} sel={i === cur} />
      ))}
    </div>
  )
}

/** The chat of the selected live Station: who's here, the messages, the input. Subscribed whether or not you Join. */
function LiveChat() {
  const g = selectedLiveGroup.value
  if (!g) return <Empty>Nobody else is listening right now. Select a live Station to read its chat.</Empty>
  const room = { uuid: g.stationUuid, name: g.stationName }
  return (
    <div class="dc-chat" onFocusIn={() => setRegion('chat')} onMouseDown={() => setRegion('chat')}>
      {mobile.value && <div class="mr-soc__room-title">{room.name.trim() || 'Station'}</div>}
      <WhoIsHerePanel station={room} />
      <StationRoomPanel station={room} />
    </div>
  )
}

/** While the Live view is open, subscribe to the selected Station's Room (a peek: nothing is published). Leaving closes it. */
function useLivePeek(): void {
  const on = liveNowOn.value && settings.value.socialEnabled
  const g = selectedLiveGroup.value
  const uuid = on ? (g?.stationUuid ?? null) : null
  const name = g?.stationName ?? ''
  useEffect(() => {
    peekRoom(uuid, name)
  }, [uuid, name])
  useEffect(() => () => peekRoom(null), [])
}

function Segmented() {
  const pane = mobilePane.value
  const n = discoverList.value.length
  const live = liveNowOn.value
  const chat = live && chatPanelsOn.value
  const unread = chatUnread(selectedLiveGroup.value?.stationUuid)
  return (
    <div class="dc-seg">
      <div class="dc-seg__ctl" role="tablist" aria-label="Discover pane">
        <button role="tab" aria-selected={pane === 'list'} class={pane === 'list' ? 'is-on' : ''} onClick={() => (mobilePane.value = 'list')}>
          List <span class="tone-muted">{n}</span>
        </button>
        <button role="tab" aria-selected={pane === 'map'} class={pane === 'map' ? 'is-on' : ''} onClick={() => (mobilePane.value = 'map')}>
          Map
        </button>
        {chat && (
          <button role="tab" aria-selected={pane === 'chat'} class={pane === 'chat' ? 'is-on' : ''} onClick={() => (mobilePane.value = 'chat')}>
            Chat {unread > 0 && <span class="tone-warn">{unread}</span>}
          </button>
        )}
      </div>
      <div class="dc-seg__row">
        {pane === 'list' && !live && <ListHeader />}
        {pane === 'list' && live && settings.value.socialEnabled && <LiveStatus />}
        {!live && pane === 'list' && (
          <button class="mr-btn dc-filtertoggle" tabIndex={-1} onMouseDown={noFocus} onClick={() => (filtersOpen.value = !filtersOpen.value)} title="Sort and filter the results">
            [ filters ]
          </button>
        )}
      </div>
    </div>
  )
}

/** The phone's filter sheet: the column over the page, closed by ✕ or Esc. */
function FilterSheet() {
  return (
    <div class="dc-sheet" role="dialog" aria-label="Filters">
      <div class="dc-sheet__head">
        <span class="tone-accent">FILTERS</span>
        <button class="mr-btn dc-sheet__x" aria-label="Close filters" onClick={() => (filtersOpen.value = false)}>
          ✕
        </button>
      </div>
      <FilterColumn />
    </div>
  )
}

/** Phone layout: the sub-tabs and query on top (Search only), then one of List | Map. Only the visible pane is mounted. */
function MobileDiscover() {
  const list = discoverList.value
  const inview = listIsInView.value
  const live = liveNowOn.value
  const pane = mobilePane.value
  const chat = live && chatPanelsOn.value
  return (
    <div class="dc dc--m">
      <DiscoverSubTabs />
      {!live && <SearchBar />}
      <Segmented />
      <div class="dc-mpane">
        {chat && pane === 'chat' ? (
          <LiveChat />
        ) : pane === 'map' ? (
          <div class="dc-mapwrap">
            <MapCanvas />
          </div>
        ) : live ? (
          <LiveList />
        ) : (
          <StationList
            tab="discover"
            stations={list}
            empty={inview ? 'No Stations in view. Open the Map, zoom in on a city, or pan.' : 'No Stations. Type a search above, e.g. jazz or near:Berlin.'}
          />
        )}
      </div>
      {!live && filtersOpen.value && <FilterSheet />}
    </div>
  )
}

/** The map box title, `[m] MAP` (the focus key, always visible, spec §29). A click gives the map the keys, like the key. */
function MapTitle() {
  return (
    <button class="dc-maptitle" tabIndex={-1} onMouseDown={noFocus} onClick={toggleMapFocus} title="Give the map the keys (m again: back)">
      <WinKey k="m" />
      Map
      {liveNowOn.value && selectedLiveUnknown.value && <span class="tone-warn"> · location unknown</span>}
      {liveNowOn.value && selectedLiveApprox.value && <span class="tone-muted"> · approx.</span>}
    </button>
  )
}

export function DiscoverView() {
  useEffect(() => {
    ensureMapData()
    return startSelectionSync()
  }, [])
  useLivePeek()
  if (mobile.value) return <MobileDiscover />

  const region = discoverRegion.value
  const list = discoverList.value
  const inview = listIsInView.value
  const live = liveNowOn.value
  const filters = !live && searching.value
  const chat = live && chatPanelsOn.value

  return (
    <div class="dc">
      <DiscoverSubTabs />
      {!live && <SearchBar />}
      <div class="dc-main">
        <Box
          title={live ? 'Live' : 'Stations'}
          boxKey="s"
          right={live ? settings.value.socialEnabled ? <LiveStatus /> : <span class="tone-muted">Social mode off</span> : <ListHeader />}
          focused={region === 'list'}
          class="dc-list"
        >
          <div class="dc-list__body" onMouseDown={() => setRegion('list')}>
            {live ? (
              <LiveList />
            ) : (
              <StationList
                tab="discover"
                stations={list}
                empty={inview ? 'No Stations in view. Zoom out (0 resets), or pan the map.' : 'No Stations. Press / to search, e.g. near:Makhachkala'}
              />
            )}
          </div>
        </Box>
        {filters ? (
          <Box
            title="Filters"
            boxKey="Tab"
            right={
              <button
                class="mr-btn"
                tabIndex={-1}
                data-key="Esc"
                onMouseDown={noFocus}
                onClick={() => {
                  leaveSearching()
                  setRegion('list')
                }}
                title="Close the filters and show the map"
              >
                map
              </button>
            }
            focused={region === 'filters'}
            class="dc-filterbox"
          >
            <div class="dc-list__body" onMouseDown={() => setRegion('filters')}>
              <FilterColumn />
            </div>
          </Box>
        ) : chat ? (
          <div class="dc-side">
            <Box title={<MapTitle />} focused={region === 'map'} class="dc-mapbox dc-mapbox--small">
              <MapCanvas compact />
            </Box>
            <Box title={`Chat · ${selectedLiveGroup.value?.stationName.trim() || 'Station'}`} boxKey="i" focused={region === 'chat'} class="dc-chatbox">
              <LiveChat />
            </Box>
          </div>
        ) : (
          <Box title={<MapTitle />} focused={region === 'map'} class="dc-mapbox">
            <MapCanvas />
          </Box>
        )}
      </div>
    </div>
  )
}
