// The Discover query bar: the input with terminal-style autocomplete under it, filter chips, the `saved:` row, and the
// history on ↑/↓. The query language is unchanged (spec §4); this only helps typing it. Typing in the input, or focusing it,
// is searching mode (the filter column opens); Esc leaves it. Spec §26, §27.
import { useEffect, useRef, useState } from 'preact/hooks'
import { lastQuery, results, savedSearches, search } from '../core/store'
import { parseQuery, type GeoQuery } from '../search'
import { applySuggestion, chipsOf, removeLastChip, removeToken, stepHistory, suggest, tokenAt, type Chip, type SuggestKind, type Suggestion, type TokenRange } from '../search/suggest'
import { ensureVocab, vocab } from '../search/vocab'
import { genreKey } from '../search/genres'
import { WinKey } from '../ui/kit'
import { mobile, touch } from '../ui/mobile'
import { focusQuery } from '../ui/state'
import { openSearchGuide } from '../ui/actions'
import { guidePartFor } from '../ui/SearchGuide'
import { nextRegion } from './logic'
import { filterColumn, leaveSearching, listIsInView, mapZoomed, viewPlace, queryFocus, searching, setRegion, setSearching } from './map/state'
import { feelLucky, luckyBusy } from './lucky'
import { queryHistory, runSavedSearch, runUserSearch, clearSearch } from './searches'

/** Keep a button from taking DOM focus, so the keyboard stays with the input. */
const noFocus = (e: MouseEvent) => e.preventDefault()

/** What a suggestion row is, in its own column: a filter of a kind, or the typed words searched in Station names. */
const SUG_KIND: Record<SuggestKind, string> = {
  tag: '♪ genre',
  country: '⚑ country',
  lang: '¶ language',
  codec: 'codec',
  bitrate: 'bitrate',
  sort: 'sort',
  keyword: 'keyword',
  name: '⌕ name',
  guide: '? guide',
}

/** The chips under the input: the filters of what is typed; with an empty input, the filters of the query that is showing. */
export function chipsToShow(draft: string, active: string, editing?: TokenRange | null): { chips: Chip[]; source: 'draft' | 'active' } {
  if (!draft.trim()) return { chips: chipsOf(active), source: 'active' }
  // The token being typed is not a chip yet: `#ja` becomes one when it is finished.
  const chips = chipsOf(draft).filter((c) => !editing || c.start !== editing.start)
  return { chips, source: 'draft' }
}

/** The typed words are this filter's own name, not the start of it: "rock" is #rock, "germany" is Germany; "#ja" is not #jazz. */
function namesExactly(it: Suggestion, typed: string): boolean {
  const words = genreKey(typed.replace(/^(#|cc:|country:|lang:)/i, ''))
  // A language row reads "russian · русский": either of its names counts.
  return !!words && it.label.split(' · ').some((n) => genreKey(n.trim()) === words)
}

export function SearchBar() {
  const inputRef = useRef<HTMLInputElement>(null)
  const seen = useRef(focusQuery.value)
  const walk = useRef<{ pos: number; text: string } | null>(null)
  const region = queryFocus.value ? 'query' : 'other'
  const s = search.value
  const n = results.value.length
  const [text, setText] = useState(lastQuery.value)
  const [caret, setCaret] = useState(lastQuery.value.length)
  const [sel, setSel] = useState(-1)
  const [closed, setClosed] = useState(false)

  const el = () => inputRef.current
  /** Set the input's text (and our copy of it), caret at the end. */
  const put = (v: string, at = v.length) => {
    const i = el()
    if (i) {
      i.value = v
      i.setSelectionRange?.(at, at)
    }
    setText(v)
    setCaret(at)
    setSel(-1)
    setClosed(false)
  }

  // Prefill from lastQuery, and follow it when something else ran a search (a Facet click, `:search`, `near:`).
  useEffect(() => {
    const i = el()
    if (i && document.activeElement !== i) {
      i.value = lastQuery.value
      setText(lastQuery.value)
    }
  }, [lastQuery.value])

  // `/` bumps focusQuery.
  useEffect(() => {
    if (focusQuery.value !== seen.current) {
      seen.current = focusQuery.value
      setRegion('query')
    }
  }, [focusQuery.value])

  // The page's focus region decides where the DOM focus is.
  useEffect(() => {
    const i = el()
    if (!i) return
    if (queryFocus.value) {
      if (document.activeElement !== i) {
        i.focus()
        i.select()
      }
    } else if (document.activeElement === i) i.blur()
  }, [queryFocus.value])

  const pq: GeoQuery = parseQuery(s.query)
  const near = pq.near ? (pq.near.kind === 'place' ? pq.near.name : `${pq.near.lat}, ${pq.near.lon}`) : null
  const inView = !near && listIsInView.value ? (viewPlace.value ?? 'the map') : null

  const phone = touch.value
  /** A phone (not a tablet): the keyboard's search key runs the query, and a plain result count is not shown. */
  const small = mobile.value
  const run = (q = el()?.value ?? text, stay = false) => {
    walk.current = null
    void runUserSearch(q)
    setClosed(true)
    if (stay) return
    setRegion('list')
    if (phone) el()?.blur() // closes the on-screen keyboard
  }

  // ----- autocomplete -----
  const open = region === 'query' && !closed
  const sug = open ? suggest(text, caret, vocab.value) : { token: { start: 0, end: 0, raw: '' }, items: [] }
  // The last row is always the search guide, a row like the others (↓ reaches it, Enter opens it). Where a syntax word is
  // offered (r:, br>=…), it opens at the part that explains it.
  const syntax = sug.items.find((x) => x.kind === 'keyword' || x.kind === 'bitrate' || x.kind === 'sort')
  const guidePart = syntax ? guidePartFor(syntax.insert) : null
  const guideRow: Suggestion = { kind: 'guide', label: guidePart ? 'what these mean · how to search' : 'how to search', insert: '\u0000guide', done: true }
  // A lone `?` asks for help: the guide is the one row, and Enter opens it.
  const askGuide = open && text.trim() === '?'
  const items: Suggestion[] = askGuide ? [guideRow] : sug.items.length > 0 ? [...sug.items, guideRow] : []
  const listOpen = items.length > 0
  const accept = (i: number) => {
    const it = items[i]
    if (!it) return
    const r = applySuggestion(text, sug.token, it)
    put(r.text, r.caret)
    el()?.focus()
  }
  /** Enter: the row picked, else the top one (it is on screen, so nothing is guessed): a filter is put in and run, a name search runs the words. */
  // Enter runs what was typed, never a completion of it (user, 2026-12-19: "rock" became lang:rock). What it takes without a
  // pick: the guide when `?` is all there is, and a filter the words name exactly ("rock" is #rock). Any other row only when
  // picked (↑/↓ to it, Tab, a click).
  const enterRow = (): number => {
    if (!listOpen) return -1
    if (sel >= 0) return sel
    const top = items[0]
    if (!top) return -1
    if (top.kind === 'guide' && items.length === 1) return 0
    return top.kind === 'tag' || top.kind === 'country' || top.kind === 'lang' ? (namesExactly(top, sug.token.raw) ? 0 : -1) : -1
  }
  const enter = (input: HTMLInputElement) => {
    const at = enterRow()
    const it = at >= 0 ? items[at] : undefined
    if (it?.kind === 'guide') return openSearchGuide(guidePart ?? undefined)
    if (!it || it.kind === 'name') return run(input.value)
    if (!it.done) return accept(at) // a keyword like cc: wants its value next
    const r = applySuggestion(input.value, sug.token, it)
    put(r.text, r.caret)
    run(r.text.trim())
  }

  // ----- chips -----
  const editing = region === 'query' && caret === tokenAt(text, caret).end && !/\s$/.test(text.slice(0, caret)) ? tokenAt(text, caret) : null
  const shown = chipsToShow(text, lastQuery.value, editing)
  // Chips only while the query is being edited: at rest the box shows the same query as text, and a second copy is noise.
  const chips = region === 'query' ? shown.chips : []
  const source = shown.source
  const dropChip = (c: Chip) => {
    // Removing a filter runs the search again at once.
    const base = source === 'draft' ? text : lastQuery.value
    const next = removeToken(base, c)
    put(next)
    run(next, true)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation()
    const input = e.currentTarget as HTMLInputElement
    switch (e.key) {
      case 'Enter':
        e.preventDefault()
        enter(input)
        return
      case 'Escape':
        // Esc leaves searching: the input blurs, the filter column closes, the map returns. The results stay.
        e.preventDefault()
        setClosed(true)
        leaveSearching()
        setRegion('list')
        return
      case 'Tab': {
        e.preventDefault()
        // Tab puts the filter in and stays, to add another (a second country, a genre): the first filter row when none is picked.
        const i = sel >= 0 ? sel : items.findIndex((x) => x.kind !== 'name' && x.kind !== 'guide')
        if (listOpen && i >= 0 && items[i]!.kind !== 'name' && items[i]!.kind !== 'guide') accept(i)
        else if (listOpen) setClosed(true)
        else setRegion(nextRegion('query', e.shiftKey, false, searching.value, true, filterColumn.peek()))
        return
      }
      case 'ArrowDown':
      case 'ArrowUp': {
        const dir = e.key === 'ArrowDown' ? 1 : -1
        if (listOpen) {
          e.preventDefault()
          setSel(sel < 0 ? (dir === 1 ? 0 : items.length - 1) : (sel + dir + items.length) % items.length)
          return
        }
        // History: on an empty input, or while walking it.
        const w = walk.current
        if (input.value === '' || (w && input.value === w.text)) {
          const list = queryHistory.value
          if (dir === 1 && !w) return
          e.preventDefault()
          const r = stepHistory(list, w ? w.pos : list.length, dir)
          walk.current = { pos: r.pos, text: r.text }
          put(r.text)
          setClosed(true)
        }
        return
      }
      case 'Backspace':
        if (input.value === '') {
          const next = removeLastChip(lastQuery.value)
          if (next !== lastQuery.value) {
            e.preventDefault()
            put(next)
            run(next, true)
          }
        }
        return
    }
  }

  const syncCaret = () => setCaret(el()?.selectionStart ?? 0)
  const saved = savedSearches.value

  return (
    <div class="dc-search">
      <div class={`dc-query${region === 'query' ? ' is-focused' : ''}`}>
        {phone ? <span class="tone-accent dc-query__glyph">/</span> : <WinKey k="/" />}
        <input
          ref={inputRef}
          class="dc-query__input"
          type="search"
          enterkeyhint="search"
          spellcheck={false}
          autocomplete="off"
          autocapitalize="off"
          aria-autocomplete="list"
          placeholder={small ? 'jazz, netherlands, near:Amsterdam' : phone ? 'a station, genre or country · near:Amsterdam' : 'a station, genre, country or language: jazz · netherlands · near:Amsterdam   (empty: top voted)'}
          defaultValue={lastQuery.value}
          onFocus={() => {
            queryFocus.value = true
            setSearching(true)
            void ensureVocab()
          }}
          onBlur={() => {
            if (queryFocus.value) queryFocus.value = false
            setSel(-1)
          }}
          onInput={(e) => {
            const i = e.currentTarget
            setSearching(true)
            walk.current = null
            setText(i.value)
            setCaret(i.selectionStart ?? i.value.length)
            setSel(-1)
            setClosed(false)
          }}
          onKeyUp={syncCaret}
          onClick={syncCaret}
          onKeyDown={onKeyDown}
        />
        {(text.trim() !== '' || lastQuery.value.trim() !== '' || mapZoomed.value) && (
          <button
            type="button"
            class="dc-query__clear"
            title="reset: clear the search and show the whole world (Esc Esc)"
            aria-label="reset the search and the map"
            onClick={() => {
              const i = el()
              if (i) i.value = ''
              setText('')
              setCaret(0)
              setClosed(true)
              if (!clearSearch()) i?.focus()
            }}
          >
            {small ? '×' : '[ × reset ]'}
          </button>
        )}
        {small && region === 'query' ? (
          // Phone, while typing: the lucky slot runs the search (the keyboard's own Enter key is easy to miss). It keeps the
          // input's focus on press, so the typed text is what runs.
          <button type="button" class="dc-query__lucky dc-query__run" aria-label="Search" onMouseDown={(e) => e.preventDefault()} onClick={() => (el() ? enter(el()!) : run())}>
            go
          </button>
        ) : (
          <button
            type="button"
            class="dc-query__lucky"
            data-key="L"
            title="I'm feeling lucky: play a random music Station with a map location (L)"
            aria-label="I'm feeling lucky"
            disabled={luckyBusy.value}
            onClick={() => void feelLucky()}
          >
            {small ? '⚄' : '[ ⚄ lucky ]'}
          </button>
        )}
        {phone && !small && (
          <button class="dc-query__go" onClick={() => run()}>
            Search
          </button>
        )}
        <span class={`dc-query__echo${s.status === 'done' && !s.fuzzy && !near && !inView && pq.unknown.length === 0 ? ' is-plain' : ''}`}>
          {near && (
            <span class="tone-accent2">
              near {near} · {pq.radiusKm ?? 100} km{' '}
            </span>
          )}
          {/* Zoomed in, the list and the filter counts are the map's view: say where, so it is not forgotten ([ × reset ] leaves). */}
          {inView && (
            <span class="tone-accent2" title="the list and the filter counts are the Stations in the map's view">
              ◎ in view · {inView}{' '}
            </span>
          )}
          {s.status === 'loading' ? (
            <span class="tone-warn">searching…</span>
          ) : s.status === 'error' ? (
            <span class="tone-error">{s.error ?? 'search failed'}</span>
          ) : s.fuzzy ? (
            <span class="tone-warn">
              no exact match · {n} close {n === 1 ? 'match' : 'matches'}
            </span>
          ) : null}
          {/* A plain result count is not repeated here: the list header says it once (and what it means). */}
          {pq.unknown.length > 0 && (
            <span class="tone-warn">
              {' '}
              · ignored: {pq.unknown.join(' ')} ·{' '}
              <button class="dc-guidelink" tabIndex={-1} onMouseDown={noFocus} onClick={() => openSearchGuide(guidePartFor(pq.unknown[0]!) ?? undefined)}>
                how to search
              </button>
            </span>
          )}
        </span>
      </div>

      {region === 'query' && !text.trim() && (
        // An empty box: one quiet line says where help is (not a row: ↑/↓ here walk the last searches).
        <button class="dc-guidehint" tabIndex={-1} onMouseDown={noFocus} onClick={() => openSearchGuide()}>
          type ? for the search guide
        </button>
      )}

      {listOpen && (
        <div class="dc-suggest" role="listbox" aria-label="Suggestions">
          {items.map((it, i) => (
            <button
              key={it.insert}
              role="option"
              aria-selected={i === sel}
              class={`dc-sug${it.kind === 'guide' ? ' dc-sug--guide' : ''}${i === sel ? ' is-sel' : ''}`}
              tabIndex={-1}
              onMouseDown={noFocus}
              onClick={() => (it.kind === 'guide' ? openSearchGuide(guidePart ?? undefined) : it.kind === 'name' ? run(text) : accept(i))}
            >
              <span class={`dc-sug__kind dc-sug__kind--${it.kind}`}>{SUG_KIND[it.kind]}</span>
              <span class="dc-sug__label">
                {it.flag ? <span class="c-flag" aria-hidden="true">{it.flag} </span> : null}
                {it.kind === 'name' ? `“${it.label}”` : it.label}
              </span>
              {it.detail && <span class="dc-sug__detail">{it.detail}</span>}
              {i === enterRow() && !touch.value && <span class="dc-sug__enter" aria-hidden="true">↵</span>}
            </button>
          ))}
        </div>
      )}

      {(chips.length > 0 || saved.length > 0) && (
        <div class="dc-chips">
          {chips.length > 0 && (
            <span class={`dc-chips__set${source === 'active' ? ' is-active' : ''}`} aria-label="Filters">
              {chips.map((c) => (
                <span key={`${c.start}:${c.raw}`} class={`dc-fchip dc-fchip--${c.kind}`} title={c.kind === 'bad' ? 'Not understood: ignored' : `${c.raw}: click × to remove`}>
                  {c.flag && <span class="c-flag" aria-hidden="true">{c.flag} </span>}
                  {c.label}
                  <button class="dc-fchip__x" tabIndex={-1} aria-label={`Remove ${c.raw}`} onMouseDown={noFocus} onClick={() => dropChip(c)}>
                    ×
                  </button>
                </span>
              ))}
            </span>
          )}
          {saved.length > 0 && (
            <span class="dc-chips__saved">
              <span class="tone-muted">saved:</span>
              {saved.map((x) => (
                <button
                  key={x.name}
                  class="dc-fchip dc-fchip--saved"
                  tabIndex={-1}
                 
                  title={`${x.query}: run`}
                  onMouseDown={noFocus}
                  onClick={() => {
                    put(x.query)
                    void runSavedSearch(x.name)
                  }}
                >
                  {x.name}
                </button>
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
