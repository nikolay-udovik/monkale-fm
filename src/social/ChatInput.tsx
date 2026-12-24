// The Station Room input: Enter sends, `:name:` becomes an emoji, `:` plus 2 letters opens an inline suggestion list, `@` plus
// the start of a name suggests the people in the Room, and `[☺]` or Ctrl-e opens the emoji picker. Terminal look (spec §18): flat, monospace, reverse video for the selection.
import { useEffect, useRef, useState } from 'preact/hooks'
import { mode } from '../core/store'
import {
  GROUP_NAMES,
  MAX_SUGGESTIONS,
  convertAtCaret,
  convertShortcodes,
  graphemeLength,
  insertAt,
  pickerItems,
  shortcodeQuery,
  suggest,
  type EmojiEntry,
} from './emoji'
import { MAX_TEXT } from './moderation'
import { mentionQuery, suggestNames } from './mentions'

const COLS = 8

/** The emoji grid: grouped, with a filter box. Arrows move, Tab switches group, Enter or a click inserts, Esc closes. */
export function EmojiPicker(props: { onPick: (char: string) => void; onClose: () => void }) {
  const [group, setGroup] = useState(0)
  const [filter, setFilter] = useState('')
  const [sel, setSel] = useState(0)
  const filterRef = useRef<HTMLInputElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const items = pickerItems(GROUP_NAMES[group]!, filter)
  const cur = Math.min(sel, Math.max(0, items.length - 1))
  useEffect(() => {
    filterRef.current?.focus({ preventScroll: true })
    boxRef.current?.scrollIntoView({ block: 'nearest' }) // the room sits low on a phone: bring the picker into view
  }, [])
  useEffect(() => {
    gridRef.current?.querySelector('.is-sel')?.scrollIntoView({ block: 'nearest' })
  }, [cur, group, filter])

  const move = (d: number) => setSel(Math.max(0, Math.min(items.length - 1, cur + d)))
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing) return
    const k = e.key
    if (k === 'Escape' || (k === 'e' && e.ctrlKey)) props.onClose()
    else if (k === 'Enter') {
      const it = items[cur]
      if (it) props.onPick(it.char)
    } else if (k === 'ArrowRight') move(1)
    else if (k === 'ArrowLeft') move(-1)
    else if (k === 'ArrowDown') move(COLS)
    else if (k === 'ArrowUp') move(-COLS)
    else if (k === 'Tab') {
      setGroup((g) => (g + (e.shiftKey ? -1 : 1) + GROUP_NAMES.length) % GROUP_NAMES.length)
      setSel(0)
    } else return
    e.preventDefault()
  }
  return (
    <div class="mr-emo" ref={boxRef} role="dialog" aria-label="Emoji picker" onKeyDown={onKeyDown}>
      <div class="mr-emo__head">
        <span class="mr-emo__title">emoji</span>
        <input
          ref={filterRef}
          class="mr-emo__filter"
          type="text"
          autocomplete="off"
          spellcheck={false}
          placeholder="filter"
          value={filter}
          onInput={(e) => {
            setFilter(e.currentTarget.value)
            setSel(0)
          }}
        />
        <button class="mr-emo__x" type="button" aria-label="Close the emoji picker" onClick={props.onClose}>
          [x]
        </button>
      </div>
      <div class={`mr-emo__tabs${filter ? ' is-off' : ''}`} role="tablist">
        {GROUP_NAMES.map((g, i) => (
          <button
            key={g}
            type="button"
            role="tab"
            aria-selected={i === group}
            class={`mr-emo__tab${i === group ? ' is-sel' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setGroup(i)
              setSel(0)
              setFilter('')
              filterRef.current?.focus()
            }}
          >
            {g}
          </button>
        ))}
      </div>
      <div class="mr-emo__grid" ref={gridRef} role="listbox">
        {items.length === 0 && <div class="mr-emo__none">no emoji named like that</div>}
        {items.map((it, i) => (
          <button
            key={it.char}
            type="button"
            role="option"
            aria-selected={i === cur}
            class={`mr-emo__cell${i === cur ? ' is-sel' : ''}`}
            title={`:${it.name}:`}
            aria-label={it.name.replace(/_/g, ' ')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => props.onPick(it.char)}
          >
            {it.char}
          </button>
        ))}
      </div>
      <div class="mr-emo__foot tone-muted">
        {items[cur] ? `:${items[cur]!.name}:` : ' '}
      </div>
    </div>
  )
}

/** Input line with shortcode conversion, autocomplete and the picker. `send` resolves true when the text went out. */
export function ChatInput(props: {
  enabled: boolean
  placeholder: string
  send: (text: string) => Promise<boolean>
  inputRef?: (el: HTMLInputElement | null) => void
  /** Names `@` suggests: the people in this Room. `self` (your name) is left out. */
  names?: readonly string[]
  self?: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [caret, setCaret] = useState(0)
  const [pickIdx, setPickIdx] = useState(0)
  const [dismissed, setDismissed] = useState('')
  const [picker, setPicker] = useState(false)

  // `@` plus the start of a name suggests the people in the Room; else `:` plus 2 letters suggests emoji.
  const mq = mentionQuery(value, caret)
  const people = mq ? suggestNames(props.names ?? [], mq.query, props.self) : []
  const q = people.length ? null : shortcodeQuery(value, caret)
  const found: EmojiEntry[] = q ? suggest(q.query, MAX_SUGGESTIONS) : []
  const count = people.length || found.length
  const qKey = people.length && mq ? `@${mq.start}:${mq.query}` : q ? `${q.start}:${q.query}` : ''
  const listOpen = count > 0 && dismissed !== qKey
  const idx = Math.min(pickIdx, Math.max(0, count - 1))
  const n = graphemeLength(value)

  useEffect(() => {
    if (listOpen) ref.current?.parentElement?.scrollIntoView({ block: 'nearest' }) // keep the input row in view under the list
  }, [listOpen, found.length])

  const sync = () => {
    const el = ref.current
    if (!el) return
    setValue(el.value)
    setCaret(el.selectionStart ?? el.value.length)
  }
  const put = (text: string, at: number) => {
    const el = ref.current
    if (!el) return
    el.value = text
    el.setSelectionRange(at, at)
    sync()
  }
  const pick = (e: EmojiEntry) => {
    const el = ref.current
    if (!el || !q) return
    const c = el.selectionStart ?? el.value.length
    const head = el.value.slice(0, q.start) + e.char
    put(head + el.value.slice(c), head.length)
    setPickIdx(0)
    el.focus()
  }
  /** Put `@Name ` in place of the `@` being typed. */
  const pickName = (name: string) => {
    const el = ref.current
    if (!el || !mq) return
    const c = el.selectionStart ?? el.value.length
    const head = `${el.value.slice(0, mq.start)}@${name} `
    put(head + el.value.slice(c).replace(/^ /, ''), head.length)
    setPickIdx(0)
    el.focus()
  }
  const choose = (i: number) => (people.length ? pickName(people[i]!) : pick(found[i]!))
  const insertFromPicker = (char: string) => {
    const el = ref.current
    if (!el) return
    const r = insertAt(el.value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, char)
    setPicker(false)
    put(r.value, r.caret)
    el.focus()
  }
  const closePicker = () => {
    setPicker(false)
    ref.current?.focus()
  }
  const send = async () => {
    const el = ref.current
    if (!el) return
    const text = convertShortcodes(el.value)
    if (!text.trim()) return
    if (await props.send(text)) put('', 0)
  }

  return (
    <>
      {picker && <EmojiPicker onPick={insertFromPicker} onClose={closePicker} />}
      {listOpen && people.length > 0 && (
        <ul class="mr-soc__sugg" role="listbox" aria-label="People to mention">
          {people.map((name, i) => (
            <li
              key={name}
              role="option"
              aria-selected={i === idx}
              class={`mr-soc__sugg-row${i === idx ? ' is-sel' : ''}`}
              onMouseDown={(ev) => {
                ev.preventDefault()
                pickName(name)
              }}
            >
              @{name}
            </li>
          ))}
        </ul>
      )}
      {listOpen && found.length > 0 && (
        <ul class="mr-soc__sugg" role="listbox" aria-label="Emoji suggestions">
          {found.map((e, i) => (
            <li
              key={e.name}
              role="option"
              aria-selected={i === idx}
              class={`mr-soc__sugg-row${i === idx ? ' is-sel' : ''}`}
              onMouseDown={(ev) => {
                ev.preventDefault()
                pick(e)
              }}
            >
              <span class="mr-soc__sugg-char">{e.char}</span> :{e.name}:
            </li>
          ))}
        </ul>
      )}
      <div class="mr-soc__input">
        <span class="prompt">&gt;</span>
        <input
          ref={(el) => {
            ;(ref as { current: HTMLInputElement | null }).current = el
            props.inputRef?.(el)
          }}
          type="text"
          autocomplete="off"
          spellcheck={false}
          disabled={!props.enabled}
          enterkeyhint="send"
          aria-autocomplete="list"
          placeholder={props.placeholder}
          onFocus={() => (mode.value = 'insert')}
          onBlur={() => {
            if (mode.value === 'insert') mode.value = 'normal'
          }}
          onInput={(e) => {
            const el = e.currentTarget
            const c = el.selectionStart ?? el.value.length
            const conv = convertAtCaret(el.value, c)
            if (conv) put(conv.text, conv.caret)
            else sync()
            setPickIdx(0)
          }}
          onClick={sync}
          onKeyUp={(e) => {
            if (e.key.startsWith('Arrow') && !listOpen) sync()
          }}
          onKeyDown={(e) => {
            if (e.isComposing) return
            if (e.key === 'e' && e.ctrlKey) {
              e.preventDefault()
              setPicker((p) => !p)
              return
            }
            if (listOpen) {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setPickIdx((idx + 1) % count)
                return
              }
              if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
                e.preventDefault()
                setPickIdx((idx - 1 + count) % count)
                return
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault()
                choose(idx)
                return
              }
              if (e.key === 'Escape') {
                e.preventDefault() // closes the list only: the shell's Esc (leave the input) waits for the next press
                setDismissed(qKey)
                return
              }
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              void send()
            }
          }}
        />
        {n >= 240 && (
          <span class={n > MAX_TEXT ? 'tone-error' : 'tone-muted'} title="characters, emoji counted as one">
            {n}/{MAX_TEXT}
          </span>
        )}
        <button
          class="mr-soc__emoji"
          type="button"
          disabled={!props.enabled}
          aria-label="Emoji picker"
          aria-expanded={picker}
          title="emoji picker (Ctrl-e)"
          onClick={() => setPicker((p) => !p)}
        >
          [☺]
        </button>
        <button class="mr-soc__send" disabled={!props.enabled} onClick={() => void send()}>
          Send
        </button>
      </div>
    </>
  )
}
