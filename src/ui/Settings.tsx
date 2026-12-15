// Settings page: a section list on the left, the chosen section on the right. Keyboard-first and clickable.
// j/k pick a section; Enter or l enters it (rows or the Log take the keys); Esc goes back.
import { signal } from '@preact/signals'
import { Fragment } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { getCursor, setCursor } from '../core/store'
import type { KeyInput, TabModule } from '../core/types'
import { loadApiServers } from '../api'
import { refreshStorage } from '../core/durability'
import { sectionRows, type SettingsRow } from './settingsModel'
import { LogView, logOnKey } from './Log'
import { SETTINGS_SECTIONS, normalizeSettingsSection, settingsFocus, settingsSection, type SettingsSectionId } from './state'
import { clampIndex } from './virtual'
import { Icon } from './Icon'
import { touchHint } from './format'
import { mobile, touch } from './mobile'
import { SocialReadme } from './SocialReadme'
import { AboutText } from './AboutText'
import { SearchGuide } from './SearchGuide'
import { PersonaAvatar, PersonaTag } from '../social/PersonaAvatar'

const inputId = (key: string) => `mr-set-${key.replace(/[^a-z0-9]/gi, '_')}`

function focusInput(row: SettingsRow): void {
  const el = document.getElementById(inputId(row.key)) as HTMLInputElement | null
  el?.focus()
  el?.select()
}

/**
 * A text setting: Enter saves, leaving the field drops the edit. On a touch screen a `save` button shows while the field is
 * being edited (a phone keyboard's Enter key is easy to miss); it keeps the field's focus on press, so the text is not lost.
 */
function TextField(props: { row: SettingsRow }) {
  const t = props.row.text!
  const ref = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState(false)
  const save = () => {
    const i = ref.current
    if (!i) return
    t.commit(i.value)
    i.blur()
  }
  return (
    <span class="mr-set-text">
      <input
        ref={ref}
        id={inputId(props.row.key)}
        class="mr-set-input"
        key={t.value}
        defaultValue={t.value}
        placeholder={t.placeholder}
        enterkeyhint="done"
        spellcheck={false}
        autocomplete="off"
        onFocus={() => setEditing(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            save()
          }
        }}
        onBlur={(e) => {
          e.currentTarget.value = t.value
          setEditing(false)
        }}
      />
      {touch.value && editing && (
        <button
          type="button"
          class="mr-btn mr-set-save"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation()
            save()
          }}
        >
          save
        </button>
      )}
    </span>
  )
}

function Value(props: { row: SettingsRow; sel: boolean }) {
  const { row } = props
  if (row.persona) {
    const a = row.persona
    return (
      <span class="mr-set__persona">
        <PersonaAvatar pubkey={a.pubkey} size={mobile.value ? 56 : 64} />
        <span class="mr-set__who">
          <span class="mr-set__wholine">
            You are <strong>{a.label}</strong> <PersonaTag pubkey={a.pubkey} />
            {a.flag ? <span class="mr-set__flag">{a.flag}</span> : null}
          </span>
        </span>
      </span>
    )
  }
  if (row.kind === 'radio') {
    return (
      <span class="mr-set__value">
        <span class="mr-swatch" style={{ background: row.swatch?.bg, borderColor: row.swatch?.border }}>
          <i style={{ background: row.swatch?.accent }} />
          <i style={{ background: row.swatch?.accent2 }} />
          <i style={{ background: row.swatch?.warn }} />
        </span>
        <span class={row.active ? 'tone-accent2' : 'tone-muted'}>{row.active ? '(●) selected' : '( ) pick'}</span>
      </span>
    )
  }
  if (row.kind === 'text' && row.text) return <TextField row={row} />
  if (row.kind === 'toggle') {
    const on = row.value === 'on'
    return (
      <span class={`mr-set__value tone-${row.tone ?? 'muted'}`}>
        <span class="mr-set__txt">
          [{on ? 'x' : ' '}] {row.value}
        </span>
        <span class={`mr-switch${on ? ' is-on' : ''}`} role="switch" aria-checked={on} aria-label={row.label}>
          <i />
        </span>
      </span>
    )
  }
  if (row.kind === 'choice') {
    return (
      <span class={`mr-set__value tone-${row.tone ?? 'accent'}`}>
        {props.sel ? '‹ ' : ''}
        {row.value}
        {props.sel ? ' ›' : ''}
      </span>
    )
  }
  if (row.parts) {
    return (
      <span class="mr-set__value tone-muted">
        {row.parts.map((p, i) =>
          typeof p === 'string' ? (
            p
          ) : (
            <a key={i} class="tone-accent" href={p.href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
              {p.text}
            </a>
          ),
        )}
      </span>
    )
  }
  if (row.href) {
    return (
      <a class="mr-set__value tone-accent" href={row.href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
        {row.value}
      </a>
    )
  }
  return row.value != null ? <span class={`mr-set__value tone-${row.tone ?? 'accent'}`}>{row.value}</span> : null
}

const curKey = (id: SettingsSectionId) => `settings:${id}`

function Rows(props: { id: SettingsSectionId; focused: boolean }) {
  useEffect(() => {
    if (props.id === 'appearance') void loadApiServers()
    if (props.id === 'data') void refreshStorage()
  }, [props.id])
  const rows = sectionRows(props.id)
  const cur = clampIndex(getCursor(curKey(props.id)), rows.length)
  const selRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (props.focused) selRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [cur, props.focused])

  return (
    <div class="mr-settings__rows">
      {rows.map((row, i) => {
        const sel = props.focused && i === cur
        return (
          <Fragment key={row.key}>
            <div
              ref={sel ? selRef : undefined}
              class={`mr-set${sel ? ' is-sel' : ''}${row.kind === 'info' ? ' is-info' : ''} k-${row.kind}${row.group ? ` is-group is-${row.group}` : ''}`}
              onClick={(e) => {
                setCursor(curKey(props.id), i)
                settingsFocus.value = 'section'
                if ((e.target as HTMLElement).tagName === 'INPUT') return
                if (row.kind === 'text') focusInput(row)
                else row.activate?.()
              }}
            >
              <span class="mr-set__label" data-key={sel && row.kind !== 'info' && row.kind !== 'text' ? 'Enter' : undefined}>
                {row.label}
              </span>
              <Value row={row} sel={sel} />
              {row.hint && <span class="mr-set__hint tone-muted">{touch.value ? touchHint(row.hint) : row.hint}</span>}
              {row.remove && (
                <button
                  class="mr-set__x"
                  title="remove"
                  onClick={(e) => {
                    e.stopPropagation()
                    row.remove?.()
                  }}
                >
                  ×
                </button>
              )}
            </div>
            {row.body === 'about' && (
              <div class="mr-set__body">
                <AboutText />
              </div>
            )}
            {row.body === 'searchGuide' && (
              <div class="mr-set__body">
                <SearchGuide />
              </div>
            )}
            {row.body === 'socialReadme' && row.open && (
              <div class="mr-set__body">
                <SocialReadme />
              </div>
            )}
          </Fragment>
        )
      })}
    </div>
  )
}

function SectionNav() {
  const cur = settingsSection.value
  const inSection = settingsFocus.value === 'section'
  return (
    <nav class={`mr-settings__nav${inSection ? '' : ' is-focused'}`} aria-label="Settings sections" data-key={inSection ? 'Esc' : 'j/k'}>
      {SETTINGS_SECTIONS.map((s) => (
        <button
          key={s.id}
          class={`mr-snav${cur === s.id ? ' is-sel' : ''}`}
          aria-current={cur === s.id}
          onClick={() => {
            settingsSection.value = s.id
            settingsFocus.value = 'nav'
          }}
          onDblClick={() => (settingsFocus.value = 'section')}
        >
          <span class="mr-snav__mark">{cur === s.id ? '▸' : ' '}</span> {s.label}
        </button>
      ))}
    </nav>
  )
}

function Panel() {
  const id = normalizeSettingsSection(settingsSection.value)
  const focused = settingsFocus.value === 'section'
  const label = SETTINGS_SECTIONS.find((s) => s.id === id)?.label ?? ''
  return (
    <section
      class={`mr-settings__panel${focused ? ' is-focused' : ''}`}
      aria-label={label}
      onClick={() => (settingsFocus.value = 'section')}
    >
      <h3 class="mr-settings__title" data-key={focused ? undefined : 'Enter'}>
        {label}
      </h3>
      <div class="mr-settings__body">
        {id === 'log' ? <LogView /> : <Rows id={id} focused={focused} />}
      </div>
    </section>
  )
}

/** Phone layout: the Settings sections as an accordion in one column. */
/** Phone: the open Settings section (accordion), or none. */
export const settingsOpen = signal<SettingsSectionId | null>(null)

function SectionBody(props: { id: SettingsSectionId }) {
  return props.id === 'log' ? <LogView /> : <Rows id={props.id} focused={false} />
}

function MobileSettings() {
  const open = settingsOpen.value
  // `:eq`, `:log` and friends open a section from elsewhere.
  useEffect(() => {
    if (settingsFocus.value === 'section') settingsOpen.value = settingsSection.value
  }, [settingsSection.value])
  useEffect(() => {
    if (open) document.getElementById(`mr-acc-${open}`)?.scrollIntoView?.({ block: 'start' })
  }, [open])
  return (
    <div class="mr-acc">
      {SETTINGS_SECTIONS.map((s) => {
        const isOpen = open === s.id
        return (
          <section key={s.id} id={`mr-acc-${s.id}`} class={`mr-acc__item${isOpen ? ' is-open' : ''}`}>
            <button
              class="mr-acc__head"
              aria-expanded={isOpen}
              onClick={() => {
                settingsOpen.value = isOpen ? null : s.id
                if (!isOpen) settingsSection.value = s.id
              }}
            >
              <span>{s.label}</span>
              <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} size={22} />
            </button>
            {isOpen && (
              <div class="mr-acc__body">
                <SectionBody id={s.id} />
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

function SettingsView() {
  if (mobile.value) return <MobileSettings />
  return (
    <div class="mr-settings">
      <SectionNav />
      <Panel />
    </div>
  )
}

function stepSection(d: number): void {
  const ids = SETTINGS_SECTIONS.map((s) => s.id)
  const i = ids.indexOf(settingsSection.value)
  settingsSection.value = ids[clampIndex(i + d, ids.length)]
}

function navOnKey(k: KeyInput): boolean {
  switch (k.key) {
    case 'j':
    case 'ArrowDown':
      stepSection(1)
      return true
    case 'k':
    case 'ArrowUp':
      stepSection(-1)
      return true
    case 'g':
    case 'Home':
      settingsSection.value = SETTINGS_SECTIONS[0].id
      return true
    case 'G':
    case 'End':
      settingsSection.value = SETTINGS_SECTIONS[SETTINGS_SECTIONS.length - 1].id
      return true
    case 'Enter':
    case 'l':
    case 'ArrowRight':
      settingsFocus.value = 'section'
      return true
  }
  return false
}

function rowsOnKey(id: SettingsSectionId, k: KeyInput): boolean {
  const rows = sectionRows(id)
  const n = rows.length
  const key = curKey(id)
  const cur = clampIndex(getCursor(key), n)
  const row = rows[cur]
  switch (k.key) {
    case 'j':
    case 'ArrowDown':
      setCursor(key, clampIndex(cur + 1, n))
      return true
    case 'k':
    case 'ArrowUp':
      setCursor(key, clampIndex(cur - 1, n))
      return true
    case 'g':
    case 'Home':
      setCursor(key, 0)
      return true
    case 'G':
    case 'End':
      setCursor(key, n - 1)
      return true
    case 'h':
    case 'ArrowLeft':
      row?.adjust?.(-1)
      return true
    case 'l':
    case 'ArrowRight':
      row?.adjust?.(1)
      return true
    case 'Enter':
      if (!row) return true
      if (row.kind === 'text') focusInput(row)
      else row.activate?.()
      return true
  }
  return false
}

/**
 * The search guide is one long text, not rows to pick: the keys scroll it. j/k and ↓/↑ a few lines, PgDn/PgUp (and Ctrl-d/u)
 * a screen, g/G (Home/End) to the top or the end. Space still pauses.
 */
function guideOnKey(k: KeyInput): boolean {
  const el = document.querySelector<HTMLElement>('.mr-settings__body') ?? document.querySelector<HTMLElement>('.mr-acc')
  if (!el) return false
  const line = 48
  const page = Math.max(line, el.clientHeight * 0.85)
  const by = (dy: number) => {
    if (typeof el.scrollBy === 'function') el.scrollBy({ top: dy })
    else el.scrollTop += dy
  }
  if (k.ctrl && k.key === 'd') return by(page), true
  if (k.ctrl && k.key === 'u') return by(-page), true
  if (k.ctrl || k.alt || k.meta) return false
  switch (k.key) {
    case 'j':
    case 'ArrowDown':
      return by(line), true
    case 'k':
    case 'ArrowUp':
      return by(-line), true
    case 'PageDown':
      return by(page), true
    case 'PageUp':
      return by(-page), true
    case 'g':
    case 'Home':
      return (el.scrollTop = 0), true
    case 'G':
    case 'End':
      return (el.scrollTop = el.scrollHeight), true
  }
  return false
}

function settingsOnKey(k: KeyInput): boolean {
  if (settingsFocus.value === 'section' && normalizeSettingsSection(settingsSection.value) === 'search' && guideOnKey(k)) return true
  if (k.ctrl || k.alt || k.meta) return false
  const id = normalizeSettingsSection(settingsSection.value)
  const inSection = settingsFocus.value === 'section'
  if (k.key === 'x' || k.key === 'd') {
    // swallowed everywhere on this page: the global `d` would remove a Favorite
    if (inSection && id !== 'log') sectionRows(id)[clampIndex(getCursor(curKey(id)), sectionRows(id).length)]?.remove?.()
    return true
  }
  if (!inSection) return navOnKey(k)
  if (id === 'log') return logOnKey(k)
  return rowsOnKey(id, k)
}

export const settingsTab: TabModule = { id: 'settings', label: 'SETTINGS', View: SettingsView, onKey: settingsOnKey }
