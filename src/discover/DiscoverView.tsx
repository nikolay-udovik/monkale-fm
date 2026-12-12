// The Discover page: the sub-tabs (Search | Live), then either the query bar and Station list, or the Live list of what
// other Listeners play now. The right pane is the map, or the filter column while searching. Spec §16, §20, §27.
import { useEffect, useRef, useState } from 'preact/hooks'
import { getCursor, nowPlaying, results, search, setCursor, settings, socialState } from '../core/store'
import type { Station } from '../core/types'
import { flagEmoji } from '../core/flags'
import { canLoadMore, ensureVocab, findFilters, fmtCount, loadMore, loadingMore, parseQuery, runSearch, vocab, type FoundFilter } from '../search'
import { StationList } from '../ui/StationList'
import { Box, Empty, WinKey } from '../ui/kit'
import { FILTER_SECTIONS, PANEL_SORTS, activeSort, allFilterRows, applyFilterRow, filterRows, isSectionHead, openFilterSections, type FilterRow } from '../ui/facetItems'
import { SubTabs, type SubTabItem } from '../ui/SubTabs'
import { facetCursor } from '../ui/state'
import { toggleMapFocus } from '../ui/actions'
import { mobile, touch } from '../ui/mobile'
import { kbps } from '../ui/format'
import { clampIndex } from '../ui/virtual'
import { CcFlag, PersonaAvatar, chatPanelsOn, StationRoomPanel, Who, WhoIsHerePanel, chatUnread, joinStation, peekRoom, presenceSyncedAt, setSocialEnabled } from '../social'
import { openShare } from '../share'
import { MapCanvas } from './map/MapCanvas'
import { SearchBar } from './SearchBar'
import { listHeader } from './map/inview'
import {
  toggleFilters,
  showOnMap,
  backToList,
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
/** What a found filter is, in the find box's right column. */
const FOUND_KIND: Record<FoundFilter['kind'], string> = { countries: 'country', languages: 'language', tags: 'genre' }

/**
 * The find box over the filter column: finds a country, a language or a genre by name in the whole directory (not only in the
 * Stations showing), so `ukr` lists Ukraine. A click, a tap or Enter (the first match) adds it to the search; a second time removes it.
 */
function FilterFind(props: { pq: ReturnType<typeof parseQuery>; find: string; setFind: (s: string) => void }) {
  useEffect(() => void ensureVocab(), [])
  const found = props.find.trim() ? findFilters(props.find, vocab.value, 40) : []
  const pick = (f: FoundFilter) => {
    applyFilterRow({ kind: f.kind, value: f.value, label: f.label, count: f.count })
    props.setFind('')
  }
  return (
    <>
      <input
        class="dc-ffind"
        type="search"
        enterkeyhint="search"
        placeholder="find a country, genre or language"
        aria-label="Find a country, genre or language"
        spellcheck={false}
        autocomplete="off"
        value={props.find}
        onInput={(e) => props.setFind(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && found[0]) {
            e.preventDefault()
            pick(found[0])
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            if (props.find) props.setFind('')
            else e.currentTarget.blur()
          }
        }}
      />
      {props.find.trim() !== '' && (
        <div class="dc-fcol__sec">
          <div class="dc-fcol__h">IN THE DIRECTORY</div>
          {found.length === 0 && <div class="dc-fcol__note tone-muted">{vocab.value.countries.length ? 'Nothing found.' : 'Loading the list…'}</div>}
          {found.map((f) => {
            const on = activeFacet(props.pq, f.kind, f.value)
            const flag = f.kind === 'countries' ? flagEmoji(f.value) : ''
            return (
              <button key={`${f.kind}:${f.value}`} role="option" aria-selected={on} data-kind={f.kind} class={`dc-frow${on ? ' is-on' : ''}`} tabIndex={-1} onMouseDown={noFocus} onClick={() => pick(f)} title={`${on ? 'Remove' : 'Add'} ${f.label}`}>
                <span class="dc-frow__mark" aria-hidden="true">
                  {touch.value ? (on ? '[x]' : '[ ]') : on ? '●' : ' '}
                </span>
                <span class="dc-frow__label">
                  {flag && <span class="c-flag" aria-hidden="true">{flag} </span>}
                  {f.label}
                  <span class="tone-muted"> · {FOUND_KIND[f.kind]}</span>
                </span>
                <span class="dc-frow__n">{fmtCount(f.count)}</span>
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}

export function FilterColumn() {
  const rows = filterRows()
  const all = allFilterRows()
  const open = openFilterSections.value
  const region = discoverRegion.value
  const cur = Math.min(facetCursor.value, Math.max(0, rows.length - 1))
  const pq = parseQuery(search.value.query)
  const selRef = useRef<HTMLButtonElement>(null)
  const [find, setFind] = useState('')
  useEffect(() => {
    if (region === 'filters') selRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [cur, region, rows])
  const sortOn = activeSort(search.value.query)
  const active = (r: FilterRow): boolean => (r.kind === 'sort' ? sortOn === r.value : activeFacet(pq, r.kind, r.value))
  useEffect(() => void ensureVocab(), [])
  return (
    <div class="dc-fcol" role="listbox" aria-label="Filters">
      <FilterFind pq={pq} find={find} setFind={setFind} />
      {find.trim() === '' && all.length <= PANEL_SORTS.length && <div class="dc-fcol__note tone-muted">Filters by value appear once there are results.</div>}
      {FILTER_SECTIONS.map((sec) => {
        if (find.trim() !== '') return null
        const mine = rows.map((r, i) => ({ r, i })).filter((x) => x.r.kind === sec.kind)
        if (sec.kind !== 'sort') {
          // The section's header row opens and closes it (a click, or Enter on it); collapsed, it names what is picked in it.
          const head = mine.find((x) => isSectionHead(x.r))
          if (!head) return null
          const isOpen = open.has(sec.kind)
          const picked = all.filter((r) => r.kind === sec.kind && active(r)).map((r) => r.label)
          const sel = region === 'filters' && head.i === cur
          return (
            <div class="dc-fcol__sec" key={sec.kind}>
              <button
                ref={sel ? selRef : undefined}
                class={`dc-fcol__h dc-fcol__toggle${isOpen ? ' is-open' : ''}${sel ? ' is-sel' : ''}`}
                aria-expanded={isOpen}
                tabIndex={-1}
                onMouseDown={noFocus}
                onClick={() => {
                  facetCursor.value = head.i
                  applyFilterRow(head.r)
                }}
              >
                <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> {sec.title}
                {picked.length > 0 && <span class="dc-fcol__picked"> · {picked.join(', ')}</span>}
              </button>
              {mine.filter((x) => !isSectionHead(x.r)).map(({ r, i }) => renderRow(r, i))}
            </div>
          )
        }
        if (mine.length === 0) return null
        return (
          <div class="dc-fcol__sec" key={sec.kind}>
            <div class="dc-fcol__h">{sec.title}</div>
            {mine.map(({ r, i }) => renderRow(r, i))}
          </div>
        )
      })}
    </div>
  )

  function renderRow(r: FilterRow, i: number) {
    const on = active(r)
    const sel = region === 'filters' && i === cur
    return (
      <button
        key={`${r.kind}:${r.value}`}
        ref={sel ? selRef : undefined}
        role="option"
        data-kind={r.kind}
        aria-selected={on}
        class={`dc-frow${on ? ' is-on' : ''}${sel ? ' is-sel' : ''}`}
        tabIndex={-1}
        onMouseDown={noFocus}
        onClick={() => {
          facetCursor.value = i
          applyFilterRow(r)
        }}
        title={r.kind === 'sort' ? `Sort by ${r.label}` : `${on ? 'Remove' : 'Add'} ${r.label}`}
      >
        <span class="dc-frow__mark" aria-hidden="true">
          {touch.value && r.kind !== 'sort' ? (on ? '[x]' : '[ ]') : on ? '●' : ' '}
        </span>
        <span class="dc-frow__label">
          {r.kind === 'countries' && flagEmoji(r.value) && <span class="c-flag" aria-hidden="true">{flagEmoji(r.value)} </span>}
          {r.label}
        </span>
        {r.count != null && <span class="dc-frow__n">{r.count}</span>}
      </button>
    )
  }
}

/** The search list nears its end: fetch the next page from the directory (all of it is reachable, a page at a time). */
const nextPage = (): void => {
  if (canLoadMore.peek() && !loadingMore.peek()) void loadMore()
}

/** Header of the list box: `results · 120 Stations`, or `in view · 8× · 37 Stations` while the map is zoomed in. */
function ListHeader() {
  const inview = listIsInView.value
  const n = discoverList.value.length
  const fuzzy = !inview && search.value.fuzzy
  const q = search.value.query
  const kind = !q.trim() ? 'top' : canLoadMore.value ? 'capped' : 'results'
  const more = !inview && !fuzzy ? (loadingMore.value ? ' · loading more…' : canLoadMore.value ? ' · more as you scroll' : '') : ''
  const text = (fuzzy ? `results · no exact match · ${n} close ${n === 1 ? 'match' : 'matches'}` : listHeader(inview, settledView.value.zoom, n, kind)) + more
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
        {mobile.value && chatPanelsOn.value && (
          // Phone: this Station's chat over the whole page (a back button returns to the list).
          <button
            class="mr-act dc-live__chat"
            tabIndex={-1}
            onMouseDown={noFocus}
            onClick={(e) => {
              e.stopPropagation()
              setCursor('discover', props.i)
              mobilePane.value = 'chat'
            }}
          >
            chat{chatUnread(g.stationUuid) > 0 ? ` ${chatUnread(g.stationUuid)}` : ''}
          </button>
        )}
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

/**
 * Phone: the list is the page, with no List | Map | Chat switch. Over the list: the filters button (search) or the Live status.
 * Over the map or a chat (opened from a Station's map button or a live Station's chat button): a way back to the list.
 */
function MobileBar() {
  const pane = mobilePane.value
  const live = liveNowOn.value
  if (pane !== 'list') {
    const g = selectedLiveGroup.value
    return (
      <div class="dc-mbar">
        <button class="mr-btn dc-mbar__back" onClick={backToList}>
          ‹ list
        </button>
        <span class="dc-mbar__title">{pane === 'chat' ? `chat · ${g?.stationName.trim() || 'Station'}` : 'map'}</span>
      </div>
    )
  }
  if (live) return settings.value.socialEnabled ? <div class="dc-mbar">{<LiveStatus />}</div> : null
  return (
    <div class="dc-mbar dc-mbar--end">
      <button class="mr-btn dc-filtertoggle" tabIndex={-1} onMouseDown={noFocus} onClick={() => (filtersOpen.value = !filtersOpen.value)} title="Sort and filter the results">
        filters
      </button>
    </div>
  )
}

/**
 * The phone's filter sheet: full screen over the page, closed by ✕, Esc or "Show Stations". A line says how it works; values are
 * [x] / [ ] rows (a tap adds the filter to the search, a second tap removes it), sort keys a row of chips. Clear keeps typed words.
 */
function FilterSheet() {
  const q = search.value.query
  const pq = parseQuery(q)
  const n = results.value.length
  const close = () => (filtersOpen.value = false)
  const busy = search.value.status === 'loading'
  return (
    <div class="dc-sheet" role="dialog" aria-label="Filters">
      <div class="dc-sheet__head">
        <span class="tone-accent">FILTERS</span>
        <button class="mr-btn dc-sheet__x" aria-label="Close filters" onClick={close}>
          ✕
        </button>
      </div>
      <div class="dc-sheet__how tone-muted">Tap to add a filter, tap again to remove it.</div>
      <FilterColumn />
      <div class="dc-sheet__foot">
        <button class="mr-btn dc-sheet__clear" disabled={q.trim() === pq.name.trim()} onClick={() => void runSearch(pq.name)}>
          Clear filters
        </button>
        <button class="mr-btn dc-sheet__go" onClick={close}>
          {busy ? 'searching…' : n === 0 ? 'Show list' : 'Show Stations'}
        </button>
      </div>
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
      <MobileBar />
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
            onNearEnd={inview ? undefined : nextPage}
            onMap={showOnMap}
          />
        )}
      </div>
      {!live && filtersOpen.value && <FilterSheet />}
    </div>
  )
}

/**
 * The right pane's title as two tabs, `[m] MAP │ [f] FILTERS`: the pane shows one of them, the other is a click (or its key) away,
 * so the filters are in sight before anyone presses Tab. The one on screen is lit.
 */
function PaneTabs(props: { active: 'map' | 'filters' }) {
  return (
    <span class="dc-panetabs">
      {/* With the filters on screen, Esc also brings the map back (its `?` label sits on the map tab). */}
      <span class={props.active === 'map' ? 'is-on' : ''} data-key={props.active === 'filters' ? 'Esc' : undefined}>
        <MapTitle />
      </span>
      <span class="dc-panetabs__sep" aria-hidden="true">
        {' │ '}
      </span>
      <button class={`dc-maptitle${props.active === 'filters' ? ' is-on' : ''}`} tabIndex={-1} onMouseDown={noFocus} onClick={toggleFilters} title="Sort and filter the results (f)" data-key="Tab">
        <WinKey k="f" />
        Filters
      </button>
    </span>
  )
}

/** The map box title, `[m] MAP` (the focus key, always visible, spec §29). A click gives the map the keys, like the key. */
function MapTitle() {
  return (
    <button
      class="dc-maptitle"
      tabIndex={-1}
      onMouseDown={noFocus}
      onClick={toggleMapFocus} title="Give the map the keys (m again: back)">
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
                onNearEnd={inview ? undefined : nextPage}
              />
            )}
          </div>
        </Box>
        {filters ? (
          <Box
            title={<PaneTabs active="filters" />}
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
          <Box title={live ? <MapTitle /> : <PaneTabs active="map" />} focused={region === 'map'} class="dc-mapbox">
            <MapCanvas />
          </Box>
        )}
      </div>
    </div>
  )
}
