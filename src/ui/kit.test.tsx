// One way to close a frame: `close ✕` in its top-right corner, like Now playing (user, 2026-12-19: Share had a Close
// button in its body instead).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { Modal } from './kit'

let root: HTMLElement | null = null
afterEach(() => {
  if (root) render(null, root)
  root?.remove()
  root = null
})
const mount = (el: preact.ComponentChild) => {
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => render(el, root!))
  return root
}

describe('Modal: close ✕ in the frame corner', () => {
  it('a closable modal has it in the head, and it closes', () => {
    const onClose = vi.fn()
    const r = mount(<Modal title="Share Station" onClose={onClose}>body</Modal>)
    const x = r.querySelector('.mr-box__head .mr-box__right .mr-sheet__close') as HTMLButtonElement
    expect(x.textContent).toBe('close ✕')
    act(() => x.click())
    expect(onClose).toHaveBeenCalledOnce()
  })
  it('a modal that cannot be closed (the welcome page) has none', () => {
    const r = mount(<Modal title="welcome">body</Modal>)
    expect(r.querySelector('.mr-sheet__close')).toBeNull()
  })
})
