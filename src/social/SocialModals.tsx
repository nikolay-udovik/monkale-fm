// Modals owned by the Social module: the consent notice and the country picker.
import { useEffect, useRef, useState } from 'preact/hooks'
import { Btn, Modal } from '../ui/kit'
import { setStatus, settings } from '../core/store'
import { displayFlag, flagEmoji } from '../core/flags'
import { confirmRequest, consentRequest, countryPicker } from './modals'
import { countryEntries, filterCountries, ipCountry, myCountry, resolveListenerCountry, setListenerCountry } from './country'
import { CodeOfConductLink } from '../ui/CodeOfConduct'
import { NostrAbout, PublicList } from '../ui/SocialReadme'

function ConsentModal() {
  const req = consentRequest.value
  const ok = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ok.current?.querySelector('button')?.focus()
  }, [req])
  if (!req) return null
  const s = settings.value
  const flag = myCountry.value
  const detected = resolveListenerCountry({ listenerCountry: 'auto' }, typeof navigator === 'undefined' ? undefined : navigator, undefined, s.countryLookup ? ipCountry.value : null)
  const sharing = s.listenerCountry !== 'off'
  return (
    <Modal title="Turn on Social mode?" onClose={() => req.resolve(false)}>
      <div class="mr-soc__modal">
        <p>
          See which Stations other monkale-fm listeners are playing right now, join the same Station with one click, and chat with them there. It is optional and anonymous: other listeners don&apos;t know who you are, and neither do we.
        </p>
        <p>Others see:</p>
        <PublicList flag={flag} />
        <label class="mr-soc__check">
          <input type="checkbox" checked={sharing} onChange={(e) => setListenerCountry(e.currentTarget.checked ? 'auto' : 'off')} />
          <span>
            share my country flag{detected ? ` (detected: ${flagEmoji(detected)} ${detected})` : ' (none detected)'}
          </span>
        </label>
        <label class="mr-soc__check">
          <input
            type="checkbox"
            checked={s.countryLookup}
            disabled={!sharing}
            onChange={(e) => (settings.value = { ...settings.peek(), countryLookup: e.currentTarget.checked })}
          />
          <span>find my country from my IP (one request to wtfismyip.com, which sees your IP; only the country code is kept)</span>
        </label>
        <p>
          <b>How it works.</b>
        </p>
        <NostrAbout />
        <p>
          You can start a new random name any time (Settings → Social); messages you already sent stay.
        </p>
        <p>
          <b>Be kind in chat</b>: <CodeOfConductLink />
        </p>
        <p>You can turn Social mode off at any time. It then announces that you left and disconnects.</p>
        <div class="mr-soc__actions" ref={ok}>
          <Btn tone="accent2" onClick={() => req.resolve(true)}>
            Turn on Social mode
          </Btn>
          <Btn tone="muted" onClick={() => req.resolve(false)}>
            Cancel
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

/** A plain yes/no question (new Persona, ...). */
function ConfirmModal() {
  const req = confirmRequest.value
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector('button')?.focus()
  }, [req])
  if (!req) return null
  return (
    <Modal title={req.title} onClose={() => req.resolve(false)}>
      <div class="mr-soc__modal">
        {req.body.map((p) => (
          <p key={p}>{p}</p>
        ))}
        <div class="mr-soc__actions" ref={box}>
          <Btn tone="muted" onClick={() => req.resolve(false)}>
            Cancel
          </Btn>
          <Btn tone="warn" onClick={() => req.resolve(true)}>
            {req.yes}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

interface PickItem {
  value: string
  label: string
  note?: string
}

/** Pick the country flag to share: Auto, Off, or any ISO country (type to search by name or code). */
function CountryPickerModal() {
  const [q, setQ] = useState('')
  const [cur, setCur] = useState(0)
  const open = countryPicker.value
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const detected = open ? resolveListenerCountry({ listenerCountry: 'auto' }, typeof navigator === 'undefined' ? undefined : navigator) : null
  const items: PickItem[] = []
  const t = q.trim().toLowerCase()
  if (!t || 'auto'.startsWith(t)) items.push({ value: 'auto', label: `auto${detected ? ` (${flagEmoji(detected)} ${detected})` : ''}`, note: 'from your browser language or time zone' })
  if (!t || 'off'.startsWith(t)) items.push({ value: 'off', label: 'off', note: 'share no flag' })
  for (const c of filterCountries(q, countryEntries())) items.push({ value: c.cc, label: `${flagEmoji(c.cc)} ${c.cc}  ${c.name}` })
  useEffect(() => {
    if (!open) return
    setQ('')
    const v = settings.peek().listenerCountry
    setCur(Math.max(0, ['auto', 'off', ...countryEntries().map((c) => c.cc)].indexOf(v)))
    input.current?.focus()
  }, [open])
  useEffect(() => {
    list.current?.querySelector('.is-sel')?.scrollIntoView?.({ block: 'nearest' })
  }, [cur, q])
  if (!open) return null
  const close = () => (countryPicker.value = false)
  const pick = (it: PickItem | undefined) => {
    if (!it) return
    setListenerCountry(it.value)
    close()
    setStatus(it.value === 'off' ? 'country flag: off' : it.value === 'auto' ? 'country flag: auto' : `country flag: ${it.value}`, 'ok')
  }
  const at = Math.min(cur, Math.max(0, items.length - 1))
  return (
    <Modal title="Share my country flag" onClose={close}>
      <div class="mr-soc__modal mr-cpick">
        <input
          ref={input}
          class="mr-cpick__q"
          type="search"
          placeholder="search a country or code"
          value={q}
          spellcheck={false}
          autocomplete="off"
          onInput={(e) => {
            setQ(e.currentTarget.value)
            setCur(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) {
              e.preventDefault()
              setCur(Math.min(items.length - 1, at + 1))
            } else if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) {
              e.preventDefault()
              setCur(Math.max(0, at - 1))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              pick(items[at])
            } else if (e.key === 'Escape') {
              e.preventDefault()
              close()
            }
          }}
        />
        <div class="mr-cpick__list" ref={list} role="listbox">
          {items.length === 0 && <div class="tone-muted">No country matches.</div>}
          {items.map((it, i) => (
            <button key={it.value} role="option" aria-selected={i === at} class={`mr-cpick__item${i === at ? ' is-sel' : ''}`} tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(it)}>
              {it.label}
              {it.note && <span class="tone-muted"> · {it.note}</span>}
            </button>
          ))}
        </div>
        <p class="tone-muted">
          Shown next to your Persona in Live, Station Rooms and chat. Now: {displayFlag(myCountry.value)}{myCountry.value ? ` ${myCountry.value}` : ' (none found)'}.
        </p>
      </div>
    </Modal>
  )
}

/** Mounted once by the UI shell. */
export function SocialModals() {
  return (
    <>
      <ConsentModal />
      <ConfirmModal />
      <CountryPickerModal />
    </>
  )
}
