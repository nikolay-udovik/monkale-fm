import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { ChatInput } from './ChatInput'

let root: HTMLElement | null = null
const sent: string[] = []
const send = vi.fn(async (t: string) => (sent.push(t), true))

function mount() {
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => render(<ChatInput enabled placeholder="say" send={send} />, root!))
  return root
}
afterEach(() => {
  if (root) render(null, root)
  root?.remove()
  root = null
  sent.length = 0
  send.mockClear()
})

const input = () => root!.querySelector<HTMLInputElement>('.mr-soc__input input')!
function type(text: string) {
  const el = input()
  el.focus()
  for (const ch of text) {
    act(() => {
      const c = el.selectionStart ?? el.value.length
      el.value = el.value.slice(0, c) + ch + el.value.slice(c)
      el.setSelectionRange(c + 1, c + 1)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
}
const press = (key: string, init: KeyboardEventInit = {}, target: Element = input()) =>
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })))

describe('chat input emoji', () => {
  it('turns :fire: into the emoji when the closing colon is typed', () => {
    mount()
    type('hot :fire:')
    expect(input().value).toBe('hot 🔥')
    type(' :nope:')
    expect(input().value).toBe('hot 🔥 :nope:')
  })

  it('suggests after a colon and 2 characters, Enter or Tab picks, Esc closes, Enter then sends', async () => {
    mount()
    type(':f')
    expect(root!.querySelector('.mr-soc__sugg')).toBeNull()
    type('ir')
    const rows = [...root!.querySelectorAll('.mr-soc__sugg-row')]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThanOrEqual(6)
    expect(rows[0]!.textContent).toContain(':fire:')
    press('ArrowDown')
    press('ArrowUp')
    press('Enter')
    expect(input().value).toBe('🔥')
    expect(root!.querySelector('.mr-soc__sugg')).toBeNull()
    expect(send).not.toHaveBeenCalled()

    type(' :mus')
    expect(root!.querySelector('.mr-soc__sugg')).not.toBeNull()
    press('Escape')
    expect(root!.querySelector('.mr-soc__sugg')).toBeNull()
    press('Enter') // list closed: Enter sends
    await act(async () => {})
    expect(sent).toEqual(['🔥 :mus'])
    expect(input().value).toBe('')

    type(':hea')
    press('Tab')
    expect(input().value).toBe('❤️')
  })

  it('converts a pasted complete code at send time', async () => {
    mount()
    input().value = 'go :tada:'
    press('Enter')
    await act(async () => {})
    expect(sent).toEqual(['go 🎉'])
  })

  it('Ctrl-e and [☺] open the picker; Enter inserts at the caret; Esc closes it', () => {
    mount()
    type('ab')
    input().setSelectionRange(1, 1)
    press('e', { ctrlKey: true })
    const pk = root!.querySelector('.mr-emo')!
    expect(pk).not.toBeNull()
    expect(pk.querySelectorAll('.mr-emo__tab')).toHaveLength(7)
    expect(pk.querySelectorAll('.mr-emo__cell').length).toBeGreaterThan(20)
    press('ArrowRight', {}, pk.querySelector('.mr-emo__filter')!)
    press('Enter', {}, pk.querySelector('.mr-emo__filter')!)
    expect(root!.querySelector('.mr-emo')).toBeNull()
    expect(input().value).toMatch(/^a\S+b$/u)
    expect(input().value.length).toBeGreaterThan(2)

    act(() => void root!.querySelector<HTMLButtonElement>('.mr-soc__emoji')!.click())
    expect(root!.querySelector('.mr-emo')).not.toBeNull()
    press('Escape', {}, root!.querySelector('.mr-emo__filter')!)
    expect(root!.querySelector('.mr-emo')).toBeNull()
  })

  it('the picker filter searches every group', () => {
    mount()
    press('e', { ctrlKey: true })
    const f = root!.querySelector<HTMLInputElement>('.mr-emo__filter')!
    act(() => {
      f.value = 'pizza'
      f.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const cells = root!.querySelectorAll('.mr-emo__cell')
    expect(cells).toHaveLength(1)
    expect(cells[0]!.textContent).toBe('🍕')
  })
})
