// Log section of Settings: a `tail -f` view of the event log, plus counters.
import { signal } from '@preact/signals'
import type { KeyInput, LogLevel } from '../core/types'
import { logCounters, logEntries } from '../core/log'
import { setStatus, socialState } from '../core/store'
import { copyText } from './actions'
import { VirtualList, type VirtualHandle } from './VirtualList'
import { hms } from './format'
import { mobile } from './mobile'

const follow = signal(true)
const api: { current: VirtualHandle | null } = { current: null }

const LEVEL_TONE: Record<LogLevel, string> = {
  debug: 'tone-muted',
  info: 'tone-fg',
  warn: 'tone-warn',
  error: 'tone-error',
}

/** The whole log as plain text, one line per entry: what a Listener pastes into a bug report. */
export function logText(): string {
  return logEntries
    .peek()
    .map((e) => `${hms(e.at)} ${e.level.toUpperCase().padEnd(5)} ${e.source} ${e.text}${e.ms != null ? ` ${e.ms} ms` : ''}`)
    .join('\n')
}

/** `y`: copy the log (yank, as in vim). */
export function copyLog(): void {
  const n = logEntries.peek().length
  void copyText(logText()).then((ok) => setStatus(ok ? `log copied · ${n} lines` : 'could not copy the log', ok ? 'ok' : 'error'))
}

function Counters() {
  const c = logCounters.value
  const avg = c.requests > 0 ? Math.round(c.totalMs / c.requests) : 0
  const s = socialState.value
  return (
    <div class="mr-log__counters">
      <span>
        requests <b>{c.requests}</b>
      </span>
      <span>
        avg <b>{avg}</b> ms
      </span>
      <span class={c.errors ? 'tone-error' : ''}>
        errors <b>{c.errors}</b>
      </span>
      <span>
        relays <b>{s.connected}</b>/{s.total}
      </span>
      <span class="tone-muted">{logEntries.value.length} lines</span>
      <button class="mr-btn tone-accent" data-key="y" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={copyLog} title="copy the whole log, to paste into a message">
        copy log
      </button>
      {!mobile.value && (
        <button class="mr-btn tone-muted" data-key="w" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => (follow.value = !follow.value)} title="keep the newest line in view">
          follow {follow.value ? 'on' : 'off'}
        </button>
      )}
    </div>
  )
}

export function LogView() {
  const list = logEntries.value
  return (
    <div class="mr-log">
      <Counters />
      <VirtualList
        class="mr-log__list"
        count={list.length}
        rowH={mobile.value ? 42 : undefined}
        follow={follow.value}
        apiRef={api}
        onFollowChange={(atBottom) => {
          if (atBottom !== follow.value) follow.value = atBottom
        }}
        renderRow={(i) => {
          const e = list[i]
          return (
            <div class="mr-logrow">
              <span class="tone-muted">{hms(e.at)}</span>
              <span class={LEVEL_TONE[e.level]}>{e.level.toUpperCase().padEnd(5)}</span>
              <span class="tone-accent2">{e.source}</span>
              <span class={`mr-logrow__text ${e.level === 'error' ? 'tone-error' : e.level === 'warn' ? 'tone-warn' : ''}`}>{e.text}</span>
              <span class="tone-muted mr-logrow__ms">{e.ms != null ? `${e.ms} ms` : ''}</span>
            </div>
          )
        }}
      />
    </div>
  )
}

export function logOnKey(k: KeyInput): boolean {
  if (k.ctrl || k.alt || k.meta) return false
  switch (k.key) {
    case 'j':
    case 'ArrowDown':
      follow.value = false
      api.current?.scrollByRows(k.count)
      return true
    case 'k':
    case 'ArrowUp':
      follow.value = false
      api.current?.scrollByRows(-k.count)
      return true
    case 'g':
    case 'Home':
      follow.value = false
      api.current?.toTop()
      return true
    case 'G':
    case 'End':
      follow.value = true
      api.current?.toEnd()
      return true
    case 'w':
      follow.value = !follow.value
      if (follow.value) api.current?.toEnd()
      return true
    case 'y':
      copyLog()
      return true
  }
  return false
}
