// The code of conduct for the Station chats, shown in the Social consent dialog as a toggle that opens the rules in place.
// The text lives in SocialReadme.tsx, so the readme (welcome dropdown, Settings) and this dialog never drift apart.
import { useState } from 'preact/hooks'
import { ConductList } from './SocialReadme'

export function CodeOfConductLink() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" class="mr-coc mr-readme__link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} code of conduct
      </button>
      {open && (
        <div class="mr-coc__text">
          <ConductList />
        </div>
      )}
    </>
  )
}
