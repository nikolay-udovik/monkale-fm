// Status line and command line. `MODE │ message … │ [?] keys │ [:] commands` (spec §28, §29; the Social state lives in Settings and the Station Room), and the command
// palette above the prompt: every command, filtered as you type.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { installPrompt, mode, status, updateReady } from '../core/store'
import { applyUpdate } from './pwa'
import { runShellUpdate, shellUpdate, updateLabel } from './shellUpdate'
import type { InputMode, StatusLevel } from '../core/types'
import { executeCommand } from './commands'
import { copyBuild } from './actions'
import { BUILD_COMMIT, buildLabel } from '../core/build'
import { openPrompt, runPaletteItem, toggleKeys } from './keymap'
import { keysShown, paletteSel, promptHint, promptText } from './state'
import { PALETTE_ROWS, argHint, paletteItems, paletteWindow } from './palette'
import { Kbd } from './kit'
import { fitGuide, guideFocus, keyGuide } from './keyGuide'
import { touch } from './mobile'
import { shell } from '../core/shell'

const MODE_NAME: Record<InputMode, string> = { normal: 'NORMAL', command: 'COMMAND', search: 'SEARCH', insert: 'INSERT' }
const LEVEL_TONE: Record<StatusLevel, string> = { info: '', ok: 'tone-accent2', warn: 'tone-warn', error: 'tone-error' }

/** The keys for the page and focus now: key badges with muted labels, cut to fit. Desktop only; shown while the key labels are on. */
export function KeyGuide() {
  if (touch.value) return null
  const { page, focus } = guideFocus()
  const all = keyGuide(page, focus)
  const ref = useRef<HTMLSpanElement>(null)
  const [cols, setCols] = useState(0)
  useLayoutEffect(() => {
    const box = ref.current?.parentElement // the message cell; its `│` takes 3 cells
    if (!box) return
    const measure = () => {
      const fs = parseFloat(getComputedStyle(box).fontSize) || 14
      setCols(Math.floor(box.clientWidth / (fs * 0.6)) - 3)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    return () => ro.disconnect()
  }, [])
  const shown = fitGuide(all, cols)
  return (
    <span class="mr-guide" ref={ref} data-testid="key-guide">
      {shown.map((it, i) => (
        <span class="mr-guide__it" key={it.keys + it.label}>
          {i > 0 && <span class="tone-muted"> · </span>}
          <Kbd>{it.keys}</Kbd> <span class="tone-muted">{it.label}</span>
        </span>
      ))}
    </span>
  )
}

/** How long a warning or error holds the message area before the key guide returns (info and ok fade by themselves). */
export const STATUS_HOLD_MS = 12000

/**
 * The message area. With the key labels off it holds only the status message. With them on it shows the context keys,
 * except while a warning or an error holds it.
 */
function Message() {
  const m = status.value
  const [, tick] = useState(0)
  const sticky = !!m && (m.level === 'warn' || m.level === 'error')
  useEffect(() => {
    if (!m || !sticky) return
    const left = m.at + STATUS_HOLD_MS - Date.now()
    if (left <= 0) return
    const id = setTimeout(() => tick((n) => n + 1), left + 20)
    return () => clearTimeout(id)
  }, [m?.at, sticky])
  const fresh = m && !(sticky && Date.now() - m.at >= STATUS_HOLD_MS) ? m : null
  const keys = keysShown.value && !touch.value
  const shown = keys && !(fresh && sticky) ? null : fresh
  return (
    <span class="mr-status__msg">
      {shown ? (
        <span key={shown.at} class={LEVEL_TONE[shown.level]}>
          {shown.text}
        </span>
      ) : keys ? (
        <KeyGuide />
      ) : null}
    </span>
  )
}

/** `[?] keys`: the switch for the key labels. Always shown, so the help is never hidden. */
function KeysSwitch() {
  const on = keysShown.value
  return (
    <button class="mr-status__btn" aria-pressed={on} title={on ? 'hide the key labels (? or Esc)' : 'show the key labels (?)'} onClick={toggleKeys}>
      <span class={`mr-keysw${on ? ' is-on' : ''}`}>
        <Kbd>?</Kbd> keys
      </span>
    </button>
  )
}

/** `[:] commands`: opens the command palette, like the `:` key. */
function CommandsButton() {
  return (
    <button class="mr-status__btn" title="open the command list (:)" onClick={openPrompt}>
      <span class="mr-keysw">
        <Kbd>:</Kbd> commands
      </span>
    </button>
  )
}

/** The build, muted, in the far-right corner. Click copies it for a bug report. */
function BuildTag() {
  return (
    <button class="mr-status__btn mr-status__build tone-muted" title={buildLabel()} onClick={() => void copyBuild()}>
      {BUILD_COMMIT}
    </button>
  )
}

export function StatusLine() {
  const m = mode.value
  return (
    <footer class="mr-status">
      <span class={`mr-mode mode-${m}`}>{MODE_NAME[m]}</span>
      <Message />
      <span class="mr-status__right">
        {updateReady.value && (
          <button class="mr-status__btn tone-warn" onClick={() => void applyUpdate()} title="reload to use the new Release">
            new Release ready · :reload
          </button>
        )}
        {shellUpdate.value && (
          <button
            class="mr-status__btn tone-warn"
            onClick={() => void runShellUpdate()}
            title={shell?.platform === 'android' ? 'download and install the new Release' : 'copy the update command'}
          >
            {updateLabel(shellUpdate.value)}
          </button>
        )}
        <KeysSwitch />
        <CommandsButton />
        {installPrompt.value && (
          <button class="mr-status__btn tone-accent" onClick={() => void executeCommand('install')} title="install MonkaleFM (:install)">
            ⇩
          </button>
        )}
        <BuildTag />
      </span>
    </footer>
  )
}

/** The command palette: the commands the text after `:` selects, `:help` first, with the highlighted one marked. */
export function Palette() {
  const items = paletteItems(promptText.value)
  const sel = Math.min(paletteSel.value, Math.max(0, items.length - 1))
  const { start, count } = paletteWindow(items.length, sel, PALETTE_ROWS)
  return (
    <div class="mr-palette" role="listbox" aria-label="Commands" data-testid="palette">
      {items.length === 0 ? (
        <div class="mr-palette__none tone-muted">no command matches · :help lists them all</div>
      ) : (
        items.slice(start, start + count).map((c, k) => {
          const i = start + k
          return (
            <button
              key={c.name}
              role="option"
              aria-selected={i === sel}
              class={`mr-pal${i === sel ? ' is-sel' : ''}`}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runPaletteItem(c)}
              title={c.usage}
            >
              <span class="mr-pal__use">
                <span class="mr-pal__name">:{c.name}</span> <span class="mr-pal__arg">{argHint(c)}</span>
              </span>
              <span class="mr-pal__sum">{c.summary}</span>
            </button>
          )
        })
      )}
      <div class="mr-palette__foot tone-muted">
        {items.length > 0 ? `${sel + 1}/${items.length} · ` : ''}↑↓ move · Tab take · Enter run · Esc close
      </div>
    </div>
  )
}

export function CommandLine() {
  const m = mode.value
  if (m !== 'command' && m !== 'search') return null
  return (
    <div class="mr-cmdwrap">
      {m === 'command' && <Palette />}
      <div class="mr-cmd" role="textbox" aria-label={m === 'command' ? 'command line' : 'search line'}>
        <span class="mr-cmd__prompt">{m === 'command' ? ':' : '/'}</span>
        <span class="mr-cmd__text">{promptText.value}</span>
        <span class="mr-cursor" aria-hidden="true">
          █
        </span>
        {promptHint.value && <span class="mr-cmd__hint tone-muted">{promptHint.value}</span>}
      </div>
    </div>
  )
}
