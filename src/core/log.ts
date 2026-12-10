// Ring-buffer event log, rendered by the Log tab. Every network call and state change logs one line.

import { signal } from '@preact/signals'
import type { LogEntry, LogLevel, LogSource } from './types'

const MAX = 500
let nextId = 1

export const logEntries = signal<LogEntry[]>([])
export const logCounters = signal({ requests: 0, errors: 0, totalMs: 0 })

export function log(source: LogSource, text: string, level: LogLevel = 'info', ms?: number): void {
  const entry: LogEntry = { id: nextId++, at: Date.now(), level, source, text, ms }
  const list = logEntries.value
  logEntries.value = list.length >= MAX ? [...list.slice(list.length - MAX + 1), entry] : [...list, entry]
  if (level === 'error') logCounters.value = { ...logCounters.value, errors: logCounters.value.errors + 1 }
  if (import.meta.env?.DEV && level !== 'debug') console.debug(`[${source}] ${text}`)
}

/** Record a network request (counts + latency) and log it. */
export function logRequest(source: LogSource, text: string, ms: number, ok: boolean): void {
  const c = logCounters.value
  logCounters.value = { requests: c.requests + 1, errors: c.errors + (ok ? 0 : 1), totalMs: c.totalMs + ms }
  log(source, text, ok ? 'info' : 'warn', Math.round(ms))
}
