// A text field inside a reverse-video row (selected = fg background) must paint its own bg, or typed text takes the row colour
// and vanishes (the Settings name field did, in every Theme). Checked on the CSS source, like scrollbar.test.ts.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const app = readFileSync(join(process.cwd(), 'src/ui/app.css'), 'utf8')

/** The declarations of the first rule whose selector list is exactly `sel`. */
function rule(css: string, sel: string): string | null {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|\\n|\\})\\s*${esc}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? null
}

describe('text fields in a selected row', () => {
  it('the selected Settings row is reverse video', () => {
    expect(rule(app, '.mr-set.is-sel, .mr-set.is-sel:hover')).toMatch(/background: var\(--fg\)/)
  })

  it('its text input paints bg under fg, so typed text stays readable in every Theme', () => {
    const r = rule(app, '.mr-set.is-sel .mr-set-input')
    expect(r, 'app.css needs a `.mr-set.is-sel .mr-set-input` rule').not.toBeNull()
    expect(r).toMatch(/background: var\(--bg\)/)
    expect(r).toMatch(/color: var\(--fg\)/)
  })
})
