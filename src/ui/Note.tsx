// A framed note with its title on the border and a close ✕ in the corner, shown until closed (then never again, until the
// app's data is erased). The Songs note and the first-time hints on Discover (user, 2026-12-19 and 2026-12-20).
import type { ComponentChildren } from 'preact'
import { signal } from '@preact/signals'
import { readJSON, writeJSON } from '../core/persist'
import { CloseX } from './kit'

export const NOTES_KEY = 'mr:v1:notesClosed'

const read = (): string[] => {
  const v = readJSON<unknown>(NOTES_KEY, [])
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 50) : []
}

/** The ids of the notes closed so far. */
export const closedNotes = signal<readonly string[]>(read())

/** The note `id` was closed. Reads the signal: a component redraws when it changes. */
export function hintClosed(id: string): boolean {
  return closedNotes.value.includes(id)
}

export function closeNote(id: string): void {
  if (closedNotes.peek().includes(id)) return
  closedNotes.value = [...closedNotes.peek(), id]
  writeJSON(NOTES_KEY, closedNotes.peek())
}

export function Note(props: { id: string; title: string; class?: string; children: ComponentChildren }) {
  return (
    <div class={`mr-note${props.class ? ` ${props.class}` : ''}`} data-title={props.title} data-note={props.id} role="note">
      <span class="mr-note__x">
        <CloseX onClick={() => closeNote(props.id)} title="close this note" />
      </span>
      {props.children}
    </div>
  )
}
