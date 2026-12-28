// The Discover page: the sub-tabs (Search | Live), then either the query bar and Station list, or the Live list of what
// other Listeners play now. The right pane is the map, or the filter column while searching. Spec §16, §20, §27.
import { Fragment } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { getCursor, nowPlaying, results, search, setCursor, settings, socialState } from '../core/store'
import type { Station } from '../core/types'
import { flagEmoji } from '../core/flags'
import { canLoadMore, ensureVocab, loadMore, loadingMore, parseQuery, runSearch } from '../search'
import { StationList } from '../ui/StationList'
import { Box, Empty, WinKey } from '../ui/kit'
import { FILTER_SECTIONS, MORE_KINDS, PANEL_SORTS, activeSort, allFilterRows, allTags, applyFilterRow, filterRows, isMoreHead, isSectionHead, isTagsMore, moreFilters, openFilterSections, type FilterRow } from '../ui/facetItems'
import { SubTabs, type SubTabItem } from '../ui/SubTabs'
import { facetCursor } from '../ui/state'
import { openSearchGuide, focusMap } from '../ui/actions'
import { mobile, touch } from '../ui/mobile'
import { kbps } from '../ui/format'
import { clampIndex } from '../ui/virtual'
import { chatPanelsOn, StationRoomPanel, Who, WhoIsHerePanel, chatUnread, joinStation, peekRoom, presenceSyncedAt, roomMessagesFor, setSocialEnabled } from '../social'
import { openShare } from '../share'
import { MapCanvas } from './map/MapCanvas'
import { SearchBar } from './SearchBar'
import { listHeader } from './map/inview'
import {
  showFilters,
  showOnMap,
  backToList,
  discoverList,
  countryOnlyRows,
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
  filterColumn,
  viewPlace,
  searchActive,
  selectedLiveGroup,
  setDiscoverView,
  searching,
  setRegion,
  settledView,
  startSelectionSync,
} from './map/state'
import { activeFacet } from './logic'
import { clearSearch, listEpoch } from './searches'
import { Note, hintClosed } from '../ui/Note'
import { ALONE_NOTE, byActivity, liveSelfNote, updatedText, type LiveGroup } from './live'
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
    { id: 'live', glyph: '◉', label: 'Live', count: liveGroups.value.length, title: 'Stations other Listeners play right now' },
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
/**
 * Over the column: where to find what it does not list. One place to type: the search box above, whose suggestions take any
 * country, genre or language of the whole directory ("ukr" finds Ukraine). On a phone the sheet covers the box, so a button
 * closes the sheet and puts the caret there.
 */
function FindElsewhere() {
  if (touch.value)
    return (
      <button
        class="mr-btn dc-fcol__find"
        onClick={() => {
          filtersOpen.value = false
          setRegion('query')
        }}
      >
        ⌕ find any country or genre
      </button>
    )
  return (
    <div class="dc-fcol__note tone-muted">
      Not listed? Type a country, genre or language in the search box.
    </div>
  )
}

/**
 * First-time hints over the Stations list, each until its close ✕ (user, 2026-12-20: search is a bit complicated). One at a
 * time: zoomed in, what the area does; while typing, how suggestions work.
 */
function DiscoverHints() {
  if (listIsInView.value && !hintClosed('area'))
    return (
      <Note id="area" title="the area in view">
        The map is zoomed in{viewPlace.value ? ` on ${viewPlace.value}` : ''}: the list and the filters show only the Stations there, and a search keeps this area.{' '}
        {mobile.value ? '× reset' : '[ × reset ] or Esc'} goes back to the whole world.
        {mobile.value && mobilePane.value !== 'map' && (
          <>
            {' '}
            <button class="dc-guidelink" onClick={() => (mobilePane.value = 'map')}>
              show the map
            </button>
          </>
        )}
      </Note>
    )
  if (searching.value && !hintClosed('search'))
    return (
      <Note id="search" title="searching">
        Words search Station names. The list under the box suggests a genre, country or language: {mobile.value ? 'tap one' : '↓ or Tab, then Enter, or a click'} to
        use it. Enter alone searches the words as typed.
      </Note>
    )
  return null
}

/** The zoomed-in list is empty: say where, and how to look everywhere instead. */
/**
 * Zoomed in: the Stations of the countries in view that have no location the map knows (no coordinates, no known city),
 * "+67 in Japan without a location". A click runs that country's search (user, 2026-12-28: [116] near Tokyo, 3 in the list).
 */
function NoLocationLine() {
  const rows = countryOnlyRows.value
  if (!rows.length || searchActive.value) return null
  const shown = rows.slice(0, 3)
  return (
    <div class="dc-noloc tone-muted">
      {shown.map((r, i) => (
        <Fragment key={r.cc}>
          {i > 0 && ', '}
          <button class="dc-guidelink" onMouseDown={noFocus} onClick={() => void runSearch(`cc:${r.cc}`)} title={`Search all Stations in ${r.country}`}>
            +{r.n} in {r.country}
          </button>
        </Fragment>
      ))}
      {rows.length > shown.length && `, +${rows.length - shown.length} more countries`} without a location
    </div>
  )
}

function NothingInView() {
  const where = viewPlace.value
  return (
    <>
      {searchActive.value ? 'Nothing matching' : 'No Stations'} in view{where ? ` · ${where}` : ''}.{' '}
      <button class="dc-guidelink" onMouseDown={noFocus} onClick={() => clearSearch()}>
        reset
      </button>{' '}
      to look everywhere, or zoom out.
    </>
  )
}

/** An empty result list: nothing matched, and where to learn how to search. */
function NothingFound() {
  return (
    <>
      Nothing found.{' '}
      <button class="dc-guidelink" onMouseDown={noFocus} onClick={() => openSearchGuide()}>
        How to search
      </button>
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
  useEffect(() => {
    if (region === 'filters') selRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [cur, region, rows])
  const sortOn = activeSort(search.value.query)
  const active = (r: FilterRow): boolean => (r.kind === 'sort' ? sortOn === r.value : activeFacet(pq, r.kind, r.value))
  useEffect(() => void ensureVocab(), [])
  return (
    <div class="dc-fcol" role="listbox" aria-label="Filters">
      <FindElsewhere />
      {all.length <= PANEL_SORTS.length && <div class="dc-fcol__note tone-muted">Filters by value appear once there are results.</div>}
      {FILTER_SECTIONS.map((sec) => {
        const mine = rows.map((r, i) => ({ r, i })).filter((x) => x.r.kind === sec.kind && !isMoreHead(x.r))
        // "More" sits before the first of codec, language and bitrate: it shows or hides the three.
        const moreRow = rows.findIndex(isMoreHead)
        const moreHere = moreRow >= 0 && rows[moreRow]!.kind === sec.kind ? moreToggle(moreRow) : null
        {
          // The section's header row opens and closes it (a click, or Enter on it); collapsed, it names what is picked in it
          // (SORT BY: the order in use).
          const head = mine.find((x) => isSectionHead(x.r))
          if (!head) return moreHere
          const isOpen = open.has(sec.kind)
          const picked = all.filter((r) => r.kind === sec.kind && active(r)).map((r) => r.label)
          const sel = region === 'filters' && head.i === cur
          return (
            <Fragment key={sec.kind}>
            {moreHere}
            <div class="dc-fcol__sec">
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
            </Fragment>
          )
        }
      })}
    </div>
  )

  /** The "More" row: shows or hides codec, language and bitrate; closed, it names what is picked under it. */
  function moreToggle(i: number) {
    const isOpen = moreFilters.value
    const picked = all.filter((r) => MORE_KINDS.has(r.kind) && active(r)).map((r) => r.label)
    const sel = region === 'filters' && i === cur
    return (
      <div class="dc-fcol__sec" key="more">
        <button
          ref={sel ? selRef : undefined}
          class={`dc-fcol__h dc-fcol__toggle dc-fcol__more${isOpen ? ' is-open' : ''}${sel ? ' is-sel' : ''}`}
          aria-expanded={isOpen}
          tabIndex={-1}
          onMouseDown={noFocus}
          onClick={() => {
            facetCursor.value = i
            applyFilterRow(rows[i]!)
          }}
        >
          <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> {isOpen ? 'LESS' : 'MORE: CODEC, LANGUAGE, BITRATE'}
          {!isOpen && picked.length > 0 && <span class="dc-fcol__picked"> · {picked.join(', ')}</span>}
        </button>
      </div>
    )
  }

  function renderRow(r: FilterRow, i: number) {
    const sel = region === 'filters' && i === cur
    if (isTagsMore(r))
      return (
        <button
          key="tags-more"
          ref={sel ? selRef : undefined}
          class={`dc-frow dc-frow--more${sel ? ' is-sel' : ''}`}
          aria-expanded={allTags.value}
          tabIndex={-1}
          onMouseDown={noFocus}
          onClick={() => {
            facetCursor.value = i
            applyFilterRow(r)
          }}
        >
          <span class="dc-frow__mark" aria-hidden="true">
            {' '}
          </span>
          <span class="dc-frow__label">{r.label}</span>
        </button>
      )
    const on = active(r)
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
  const loading = !inview && !fuzzy && loadingMore.value ? ' · loading…' : ''
  const text = (fuzzy ? `results · no exact match · ${n} close ${n === 1 ? 'match' : 'matches'}` : listHeader(inview, settledView.value.zoom, n, kind, canLoadMore.value)) + loading
  const title = inview ? 'The list follows the map: zoom out or press 0 for the search results' : canLoadMore.value ? 'More Stations load as you scroll' : 'The search results'
  return (
    <span class={inview ? 'tone-accent' : 'tone-muted'} title={title}>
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

/** Names a wide row lays out before it measures (more never fit on one line). */
const LINE_MAX = 40

/**
 * Fit a row's listeners on one line: the names that do not fit are hidden and the last element (empty in the markup) says
 * "and N others", N counting those beyond `listed` too. Measured after layout and on every resize.
 */
function useFitLine(listed: number, total: number) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    const fit = () => {
      const kids = [...box.querySelectorAll<HTMLElement>('.dc-live__p')]
      const label = box.querySelector<HTMLElement>('.dc-live__others')!
      for (const k of kids) k.style.display = ''
      label.textContent = ''
      if (box.clientWidth === 0) return // hidden (half a screen): nothing to fit
      label.textContent = ` and ${total} others`
      const left = box.getBoundingClientRect().left
      const room = box.clientWidth - label.offsetWidth
      let shown = 0
      for (const k of kids) {
        if (k.getBoundingClientRect().right - left > room) break
        shown++
      }
      for (let i = shown; i < kids.length; i++) kids[i]!.style.display = 'none'
      const rest = total - shown
      label.textContent = rest > 0 ? (shown > 0 ? `and ${rest} ${rest === 1 ? 'other' : 'others'}` : `${rest} listening`) : ''
    }
    fit()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    ro?.observe(box)
    return () => ro?.disconnect()
  }, [listed, total])
  return ref
}

function LiveRow(props: { g: LiveGroup; st: Station; sel: boolean; i: number }) {
  const { g, st } = props
  const self = liveSelf.value?.pubkey
  const playing = nowPlaying.value.station?.uuid === g.stationUuid
  const flag = flagEmoji(st.countrycode)
  // A wide list names the listeners on one line, most active first, and the ones without room become "and N others"; half a
  // screen shows none, only the count (user, 2026-12-27: a narrow row was bloated, and a Station may have 100 listeners).
  // Phone: only what the row needs (user, 2026-12-19): the ▶ and the bold name already say you play it, so no "playing",
  // no "(you)" (your name is in the header), no "only you here" note and share.
  const phone = mobile.value
  const people = byActivity(phone ? g.listeners.filter((l) => l.pubkey !== self) : g.listeners, roomMessagesFor(g.stationUuid), self)
  const shown = people.slice(0, LINE_MAX)
  const lineRef = useFitLine(shown.length, people.length)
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
        <span class="dc-live__acts">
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
            !phone && (
              <span class="dc-live__now tone-accent2" title="You are playing this Station">
                playing
              </span>
            )
          ) : (
            <button class="mr-act is-primary" tabIndex={-1} onMouseDown={noFocus} data-key={props.sel ? 'Enter' : undefined} title="Join: tune to this Station" onClick={(e) => (e.stopPropagation(), join(g))}>
              ▶ Join
            </button>
          )}
        </span>
      </span>
      {shown.length > 0 && (
      <span class="dc-live__who" ref={lineRef}>
        {shown.map((l) =>
          l.pubkey === self ? (
            <span class="dc-live__p dc-live__you tone-accent" key={l.pubkey}>
              <Who pubkey={l.pubkey} label={l.label} size={16} cc={l.cc} /> (you)
            </span>
          ) : (
            <span class="dc-live__p" key={l.pubkey}>
              <Who pubkey={l.pubkey} label={l.label} size={16} cc={l.cc} />
            </span>
          ),
        )}
        <span class="dc-live__others tone-muted" />
      </span>
      )}
      {!phone && g.mine && g.listeners.length === 1 && (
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
 * Phone: the list is the page. Over the list: the Live status (search: nothing; filters are in the search row).
 * Over a chat (a live Station's chat button), or the map opened from Live: a way back to the list. The Search view's map has
 * the floating `☰ list` pill instead (MapPill).
 */
function MobileBar() {
  const pane = mobilePane.value
  const live = liveNowOn.value
  if (pane === 'map' && !live) return null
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
  // Search: nothing here, the filters button sits in the search row.
  return live && settings.value.socialEnabled ? <div class="dc-mbar">{<LiveStatus />}</div> : null
}

/**
 * The phone's Filters view, in place of the list or the map (the search box stays over it). A line says how it works; values
 * are [x] / [ ] rows (a tap adds the filter to the search, a second tap removes it), sort keys a row of chips. Clear keeps typed
 * words; "Show N Stations" goes to the list.
 */
function FilterPane() {
  const q = search.value.query
  const pq = parseQuery(q)
  const n = results.value.length
  const busy = search.value.status === 'loading'
  return (
    <div class="dc-sheet dc-sheet--pane" aria-label="Filters">
      <div class="dc-sheet__how tone-muted">Tap to add a filter, tap again to remove it.</div>
      <FilterColumn />
      <div class="dc-sheet__foot">
        <button class="mr-btn dc-sheet__clear" disabled={q.trim() === pq.name.trim()} onClick={() => void runSearch(pq.name)}>
          Clear filters
        </button>
        <button class="mr-btn dc-sheet__go" onClick={() => (filtersOpen.value = false)}>
          {busy ? 'searching…' : n === 0 ? 'List ›' : `${n} Stations ›`}
        </button>
      </div>
    </div>
  )
}

/** Phone, Search view: the three views of one search. */
type PhoneView = 'list' | 'map' | 'filters'

/** Which of them shows: the filters while they are open, else the list or the map. */
function phoneView(): PhoneView {
  return filtersOpen.value ? 'filters' : mobilePane.value === 'map' ? 'map' : 'list'
}

/**
 * Phone, Search view: `[ ☰ List ] [ ◎ Map ] [ ⚙ Filters ]` under the search box, one even bar, the view on screen lit
 * (user, 2026-12-19: a sheet for filters, a pill for the map and the page for the list was three ways to do one thing).
 * Switching keeps the map where it is: zoomed in, the list is what the map shows ([ × ] in the search box zooms out).
 */
function PhoneViewTabs() {
  const n = filterCount(search.value.query)
  return (
    <SubTabs
      items={[
        { id: 'list', glyph: '☰', label: 'List' },
        { id: 'map', glyph: '◎', label: 'Map' },
        { id: 'filters', glyph: '⚙', label: 'Filters', count: n || undefined },
      ]}
      active={phoneView()}
      onChange={(id) => {
        filtersOpen.value = id === 'filters'
        if (id !== 'filters') mobilePane.value = id as 'list' | 'map'
      }}
      label="List, map or filters"
    />
  )
}

/** How many filters the query holds (country, genre, language, codec, bitrate, sort): the Filters tab's count. Pure. */
export function filterCount(query: string): number {
  const q = parseQuery(query)
  return q.countrycodes.length + (q.country ? 1 : 0) + q.tags.length + q.languages.length + q.codecs.length + (q.bitrateMin != null || q.bitrateMax != null ? 1 : 0) + q.sort.length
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
      {!live && <PhoneViewTabs />}
      <MobileBar />
      {!live && <DiscoverHints />}
      <div class="dc-mpane">
        {chat && pane === 'chat' ? (
          <LiveChat />
        ) : !live && filtersOpen.value ? (
          <FilterPane />
        ) : pane === 'map' ? (
          <div class="dc-mapwrap">
            <MapCanvas />
          </div>
        ) : live ? (
          <LiveList />
        ) : (
          <StationList
            key={listEpoch.value}
            tab="discover"
            stations={list}
            empty={inview ? <NothingInView /> : <NothingFound />}
            onNearEnd={inview ? undefined : nextPage}
            onMap={showOnMap}
          />
        )}
        {!live && inview && pane === 'list' && !filtersOpen.value && <NoLocationLine />}
      </div>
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
      <button class={`dc-maptitle${props.active === 'filters' ? ' is-on' : ''}`} tabIndex={-1} onMouseDown={noFocus} onClick={showFilters} title="Sort and filter the results (f)" data-key="Tab">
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
      onClick={focusMap} title="Give the map the keys (m)">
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
  const three = filterColumn.value

  return (
    <div class="dc">
      <DiscoverSubTabs />
      {!live && <SearchBar />}
      <div class={`dc-main${three ? ' dc-main--three' : ''}`}>
        {three && (
          <Box title="Filters" boxKey="f" focused={region === 'filters'} class="dc-filterbox">
            <div class="dc-list__body" onMouseDown={() => setRegion('filters')}>
              <FilterColumn />
            </div>
          </Box>
        )}
        <Box
          title={live ? 'Live' : 'Stations'}
          boxKey="s"
          right={live ? settings.value.socialEnabled ? <LiveStatus /> : <span class="tone-muted">Social mode off</span> : <ListHeader />}
          focused={region === 'list'}
          class="dc-list"
        >
          <div class="dc-list__body" onMouseDown={() => setRegion('list')}>
            {!live && <DiscoverHints />}
            {live ? (
              <LiveList />
            ) : (
              <StationList
                key={listEpoch.value}
                tab="discover"
                stations={list}
                empty={inview ? <NothingInView /> : <NothingFound />}
                onNearEnd={inview ? undefined : nextPage}
              />
            )}
            {!live && inview && <NoLocationLine />}
          </div>
        </Box>
        {three ? (
          <Box title={<MapTitle />} focused={region === 'map'} class="dc-mapbox">
            <MapCanvas />
          </Box>
        ) : filters ? (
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
