// [HTTP] in red beside [EQ+VIZ] / [AUDIO ONLY] while an unencrypted stream plays (user, 2026-12-20).
import { describe, expect, it } from 'vitest'
import { render } from 'preact'
import { AccessBadge } from './kit'

const shown = (el: preact.ComponentChild) => {
  const root = document.createElement('div')
  render(el, root)
  return [...root.querySelectorAll('.mr-badge')].map((b) => `${b.textContent}:${b.className.includes('tone-error') ? 'red' : 'other'}`)
}

describe('AccessBadge', () => {
  it('plain http: [HTTP] in red after the access badge', () => {
    expect(shown(<AccessBadge access="cors" url="http://a.example/s" />)).toEqual(['[EQ+VIZ]:other', '[HTTP]:red'])
    expect(shown(<AccessBadge access="opaque" url="http://a.example/s" />)).toEqual(['[AUDIO ONLY]:other', '[HTTP]:red'])
  })
  it('https, or nothing playing: no [HTTP]', () => {
    expect(shown(<AccessBadge access="cors" url="https://a.example/s" />)).toEqual(['[EQ+VIZ]:other'])
    expect(shown(<AccessBadge access="cors" />)).toEqual(['[EQ+VIZ]:other'])
  })
})
