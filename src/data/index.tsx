// Export / import / share link / QR. Owner: data agent. Spec §9.
import { signal } from '@preact/signals'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import type { EqProfile, FavoriteEntry } from '../core/types'
import {
  applyState,
  HISTORY_LIMIT,
  migrate,
  readJSON,
  snapshot,
  writeJSON,
} from '../core/persist'
import { DEFAULT_SETTINGS, account, backupSnoozedUntil, eqProfiles, favorites, history, lastBackupAt, lastQuery, savedSearches, setStatus, mutes, settings } from '../core/store'
import { exportEqProfiles } from '../audio/eqFile'
import { mergeProfiles } from '../audio/eq'
import { isFramed, onSharedGateway } from '../core/origin'
import { PersonaAvatar, PersonaTag, initAccount, personaOfAccount } from '../social'
import { log } from '../core/log'
import { downloadBlob } from '../core/util'
import { markBackedUp } from '../core/durability'
import { shell } from '../core/shell'
import { Badge, Btn, Empty, Modal } from '../ui/kit'
import {
  backupFilename,
  backupFingerprintInput,
  buildBackup,
  buildM3u,
  buildShareLink,
  countAgainst,
  countSecretUrls,
  fingerprint,
  fingerprintBar,
  m3uFilename,
  mergeFavorites,
  mergeHistory,
  previewFromLink,
  previewFromText,
  renderQrText,
  SHARE_WARN_CHARS,
  shareFromHash,
  type ImportPreview,
} from './logic'
import './data.css'

export type { ImportPreview }

/** Where the Account key lives (the name is historic; see social/account.ts). */
const ACCOUNT_KEY = 'mr:v1:guest'

/** The Account key may be exported or restored only on an isolated origin, in a top-level page. */
export function accountKeyAllowed(): boolean {
  return !isFramed() && !onSharedGateway()
}

/** Which data modal is open; the UI shell mounts <DataModals/>. */
export const dataModal = signal<null | 'export' | 'import' | 'qr'>(null)

// Import modal state (module-level so drag-drop and #import= can feed it).
const importPreview = signal<ImportPreview | null>(null)
const importFileName = signal('')
const importError = signal('')
const dropActive = signal(false)

function closeModal(): void {
  dataModal.value = null
}

// ---------- export ----------

export function openExport(kind?: 'json' | 'm3u' | 'link' | 'qr'): void {
  if (kind === 'json') exportJson({ includeAccountKey: false })
  else if (kind === 'm3u') exportM3u()
  else if (kind === 'link') void makeShareLink()
  else dataModal.value = kind === 'qr' ? 'qr' : 'export'
}

function backupText(includeAccountKey: boolean, now = new Date()): string {
  const withKey = includeAccountKey && accountKeyAllowed()
  const key = withKey ? readJSON<unknown>(ACCOUNT_KEY, null) : null
  return JSON.stringify(buildBackup(snapshot(), key, withKey, now), null, 2)
}

export function exportJson(opts: { includeAccountKey: boolean }): void {
  if (opts.includeAccountKey && !accountKeyAllowed()) {
    setStatus('The Account key cannot be exported here (shared gateway path or frame)', 'warn')
    opts = { includeAccountKey: false }
  }
  const now = new Date()
  const text = backupText(opts.includeAccountKey, now)
  const name = backupFilename(now)
  downloadBlob(new Blob([text], { type: 'application/json' }), name)
  markBackedUp()
  const s = snapshot()
  const msg = `exported ${s.favorites.length} Favorites, ${s.history.length} History to ${name}${opts.includeAccountKey ? ' (with Account key)' : ''}`
  setStatus(msg, 'ok')
  log('data', msg)
}

export function exportM3u(): void {
  const favs = favorites.value
  if (!favs.length) {
    setStatus('no Favorites to export', 'warn')
    return
  }
  const now = new Date()
  const name = m3uFilename(now)
  downloadBlob(new Blob([buildM3u(favs)], { type: 'audio/x-mpegurl;charset=utf-8' }), name)
  markBackedUp()
  const msg = `exported ${favs.length} Favorites as M3U8 (${name})`
  setStatus(msg, 'ok')
  log('data', msg)
}

function currentShareLink(favs: FavoriteEntry[]): string {
  return buildShareLink(favs, shell ? { origin: 'https://fm.monkale.io', pathname: '/' } : location) // a Shell links to the web app
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      return ok
    } catch {
      return false
    }
  }
}

export async function makeShareLink(): Promise<string> {
  const favs = favorites.value
  if (!favs.length) {
    setStatus('no Favorites to share', 'warn')
    return ''
  }
  const link = currentShareLink(favs)
  const ok = await copyText(link)
  const big = link.length > SHARE_WARN_CHARS
  const secret = countSecretUrls(favs)
  const msg = `${ok ? 'share link copied' : 'could not copy; link built'} (${link.length} chars, ${favs.length} Favorites)${big ? ': long link, the QR will be dense' : ''}${secret ? `; ${secret} stream URL(s) had a query string or login, removed from the link` : ''}`
  setStatus(msg, ok ? (big ? 'warn' : 'ok') : 'error')
  log('data', msg, ok ? 'info' : 'warn')
  return link
}

// ---------- import ----------

/** Largest import file read at all: a real backup is a few hundred KB; anything bigger is refused before reading. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024

export async function previewImportFile(file: File): Promise<ImportPreview> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error(`the file is too large (${(file.size / 1048576).toFixed(1)} MB; the limit is 5 MB)`)
  const text = await file.text()
  return previewFromText(file.name, text, favorites.value, eqProfiles.value)
}

/** Merge imported EQ profiles into the store: a taken name is renamed `name (2)`; an identical curve is skipped. Returns a summary. */
function mergeEqProfiles(incoming: EqProfile[]): string {
  const r = mergeProfiles(eqProfiles.peek(), incoming)
  eqProfiles.value = r.merged
  return `merged ${r.added} EQ profile${r.added === 1 ? '' : 's'}${r.renamed ? ` (${r.renamed} renamed)` : ''}${r.duplicates ? `, ${r.duplicates} duplicate${r.duplicates === 1 ? '' : 's'} skipped` : ''}`
}

/**
 * Apply a previewed import. A file never switches Social mode on and never changes the relays by itself:
 * `socialEnabled` and `relays` keep their current values, and the backup's relay list is only taken with `importRelays`.
 */
export function applyImport(
  p: ImportPreview,
  mode: 'merge' | 'replace',
  opts: { restoreAccount?: boolean; importRelays?: boolean } = {},
): void {
  let summary: string
  const current = settings.peek()
  if (mode === 'replace') {
    if (p.source === 'json' && p.state) {
      const next = migrate(p.state, { imported: true })
      // settings a newer Release added (unknown here) are not in a sanitized backup; keep the current ones
      const unknown = Object.fromEntries(Object.entries(current).filter(([k]) => !Object.hasOwn(DEFAULT_SETTINGS, k)))
      next.settings = { ...unknown, ...next.settings, socialEnabled: current.socialEnabled, relays: current.relays }
      next.lastBackupAt = lastBackupAt.peek() // a backup file does not say when this Listener last backed up
      next.backupSnoozedUntil = backupSnoozedUntil.peek()
      next.lastQuery = lastQuery.peek() // nor does it carry the last search
      applyState(next)
      summary = `replaced backup: ${p.favorites.length} Favorites, ${p.history.length} History, ${next.eqProfiles.length} EQ profiles, settings`
    } else if (p.source === 'eq') {
      summary = mergeEqProfiles(p.eqProfiles)
    } else {
      favorites.value = p.favorites
      summary = `replaced Favorites with ${p.favorites.length} from ${p.source.toUpperCase()}`
    }
  } else if (p.source === 'eq') {
    summary = mergeEqProfiles(p.eqProfiles) // an EQ profile file only ever merges
  } else {
    const before = favorites.value.length
    favorites.value = mergeFavorites(favorites.value, p.favorites)
    const added = favorites.value.length - before
    summary = `merged ${added} new Favorites (${p.favorites.length - added} duplicates skipped)`
    if (p.history.length) {
      const hBefore = history.value.length
      history.value = mergeHistory(history.value, p.history, HISTORY_LIMIT)
      summary += `, History ${hBefore} to ${history.value.length}`
    }
    if (p.state) {
      const have = new Set(savedSearches.value.map((s) => `${s.name}\u0000${s.query}`))
      const extra = (p.state.savedSearches ?? []).filter((s) => !have.has(`${s.name}\u0000${s.query}`))
      if (extra.length) savedSearches.value = [...savedSearches.value, ...extra]
      const extraMutes = (p.state.mutes ?? []).filter((m) => !mutes.value.includes(m))
      if (extraMutes.length) mutes.value = [...mutes.value, ...extraMutes]
      if (p.eqProfiles.length) summary += `, ${mergeEqProfiles(p.eqProfiles)}`
    }
  }
  if (opts.importRelays && p.relays.length) {
    settings.value = { ...settings.peek(), relays: [...p.relays] }
    summary += `; ${p.relays.length} relays imported`
  }
  if (opts.restoreAccount && p.hasAccountKey && p.account && accountKeyAllowed()) {
    writeJSON(ACCOUNT_KEY, p.account)
    initAccount()
    summary += '; Account restored'
  }
  setStatus(summary, 'ok')
  log('data', `import ${p.source} ${mode}: ${summary}`)
}

export function openImport(): void {
  importPreview.value = null
  importFileName.value = ''
  importError.value = ''
  dataModal.value = 'import'
}

async function loadFile(file: File): Promise<void> {
  importFileName.value = file.name
  importError.value = ''
  try {
    importPreview.value = await previewImportFile(file)
    log('data', `import preview ${file.name}: ${importPreview.value.source}, ${importPreview.value.favorites.length} Favorites`)
  } catch (e) {
    importPreview.value = null
    importError.value = e instanceof Error ? e.message : String(e)
    log('data', `import preview failed for ${file.name}: ${importError.value}`, 'warn')
  }
  dataModal.value = 'import'
}

function openLinkImport(payload: string): void {
  importFileName.value = 'share link'
  try {
    importPreview.value = previewFromLink(payload, favorites.value)
    importError.value = ''
    log('data', `import preview from share link: ${importPreview.value.favorites.length} Favorites`)
  } catch (e) {
    importPreview.value = null
    importError.value = e instanceof Error ? e.message : String(e)
    setStatus(`share link: ${importError.value}`, 'error')
    log('data', `share link rejected: ${importError.value}`, 'warn')
  }
  dataModal.value = 'import'
}

let inited = false

/** Boot hook: handle #import= in the URL and install drag-and-drop import. */
export function initData(): void {
  if (inited || typeof window === 'undefined') return
  inited = true

  const takeHash = () => {
    const payload = shareFromHash(location.hash)
    if (payload == null) return
    clearHash()
    openLinkImport(payload)
  }
  takeHash()
  window.addEventListener('hashchange', takeHash)

  const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types ?? []).includes('Files')
  let depth = 0
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    depth++
    dropActive.value = true
  })
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  })
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return
    depth = Math.max(0, depth - 1)
    if (depth === 0) dropActive.value = false
  })
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    depth = 0
    dropActive.value = false
    const file = e.dataTransfer?.files?.[0]
    if (file) void loadFile(file)
  })
}

function clearHash(): void {
  window.history.replaceState(null, '', location.pathname + location.search)
}

// ---------- UI ----------

const num = (n: number) => n.toLocaleString('en-US')

const relayHost = (u: string): string => {
  try {
    return new URL(u).host
  } catch {
    return u
  }
}

function Row(props: { k: string; children: ComponentChildren }) {
  return (
    <div class="mr-data__row">
      <span class="k">{props.k}</span>
      <span class="lead" />
      <span>{props.children}</span>
    </div>
  )
}

function useModalKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      closeModal()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}

/** Focus the first button of a modal when it opens. */
function useAutofocus() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button:not(:disabled), input')?.focus()
  }, [])
  return ref
}

function ExportModal() {
  useModalKeys()
  const ref = useAutofocus()
  const [withKey, setWithKey] = useState(false)
  const [receipt, setReceipt] = useState<{ bytes: number; fp: string; at: string } | null>(null)
  const favs = favorites.value
  const hist = history.value
  const searches = savedSearches.value
  const mu = mutes.value
  const profiles = eqProfiles.value
  const hasKey = accountKeyAllowed() && readJSON<unknown>(ACCOUNT_KEY, null) != null
  const linkLen = useMemo(() => (favs.length ? currentShareLink(favs).length : 0), [favs])

  useEffect(() => {
    let dead = false
    const now = new Date()
    const text = backupText(withKey, now)
    const body = backupFingerprintInput(
      buildBackup(snapshot(), withKey ? readJSON<unknown>(ACCOUNT_KEY, null) : null, withKey, now),
    )
    void fingerprint(body).then((fp) => {
      if (!dead) setReceipt({ bytes: new TextEncoder().encode(text).length, fp, at: now.toISOString() })
    })
    return () => {
      dead = true
    }
  }, [withKey, favs, hist, searches, mu, profiles])

  return (
    <Modal title="export" onClose={closeModal}>
      <div class="mr-data" ref={ref}>
        <div class="mr-data__receipt">
          <Row k="Favorites">{num(favs.length)}</Row>
          <Row k="History">{num(hist.length)}</Row>
          <Row k="saved searches">{num(searches.length)}</Row>
          <Row k="mutes">{num(mu.length)}</Row>
          <Row k="EQ profiles">{num(profiles.length)}</Row>
          <hr />
          <Row k="size">{receipt ? `${num(receipt.bytes)} bytes` : '…'}</Row>
          <Row k="exported">{receipt ? receipt.at.replace('T', ' ').replace(/\.\d+Z$/, 'Z') : '…'}</Row>
          <Row k="share link">
            {favs.length ? (
              <span class={linkLen > SHARE_WARN_CHARS ? 'tone-warn' : ''}>{num(linkLen)} chars</span>
            ) : (
              '-'
            )}
          </Row>
          <Row k="sha-256">
            {receipt ? (
              <>
                <span class="mr-data__bar" aria-hidden="true">{fingerprintBar(receipt.fp)}</span> {receipt.fp}
              </>
            ) : (
              '…'
            )}
          </Row>
        </div>
        <label class="mr-data__check">
          <input type="checkbox" checked={withKey} onChange={(e) => setWithKey(e.currentTarget.checked)} disabled={!hasKey} />
          <span>
            include my Account key
            {!hasKey && <span class="mr-data__note"> ({accountKeyAllowed() ? 'no Account yet' : 'not available here: shared gateway path or frame'})</span>}
          </span>
        </label>
        {withKey && <div class="mr-data__warn">! anyone with this file can post as your Persona</div>}
        {linkLen > SHARE_WARN_CHARS && (
          <div class="tone-warn">long share link ({num(linkLen)} chars): it works, but the QR gets dense</div>
        )}
        <div class="mr-data__actions">
          <Btn onClick={() => exportJson({ includeAccountKey: withKey })}>JSON</Btn>
          <Btn onClick={exportM3u} disabled={!favs.length}>M3U</Btn>
          <Btn onClick={() => exportEqProfiles()} disabled={!profiles.length} title="the EQ profiles as one file">EQ profiles</Btn>
          <Btn onClick={() => void makeShareLink()} disabled={!favs.length}>Copy link</Btn>
          <Btn onClick={() => (dataModal.value = 'qr')} disabled={!favs.length}>Show QR</Btn>
          <Btn tone="muted" onClick={closeModal}>Close</Btn>
        </div>
      </div>
    </Modal>
  )
}

function QrModal() {
  useModalKeys()
  const ref = useAutofocus()
  const favs = favorites.value
  const view = useMemo(() => {
    if (!favs.length) return { err: 'no Favorites to share' } as const
    const link = currentShareLink(favs)
    try {
      return { link, qr: renderQrText(link, 'L', 2) } as const
    } catch {
      return { link, err: `too many Favorites for one QR (${favs.length}); use JSON, M3U or the link` } as const
    }
  }, [favs])
  const link = 'link' in view ? view.link : ''
  const qr = 'qr' in view ? view.qr : undefined
  return (
    <Modal title="share · qr" wide onClose={closeModal}>
      <div class="mr-data" ref={ref}>
        {qr ? (
          <div class="mr-data__qr-wrap">
            <pre class="mr-data__qr" aria-label={`QR code for the share link, ${qr.modules} by ${qr.modules} modules`}>
              {qr.lines.join('\n')}
            </pre>
          </div>
        ) : (
          <Empty>{'err' in view ? view.err : ''}</Empty>
        )}
        {link && (
          <div class="mr-data__note">
            {num(favs.length)} Favorites · {num(link.length)} chars · scan to import
            {link.length > SHARE_WARN_CHARS && <span class="tone-warn"> · long link, dense QR</span>}
          </div>
        )}
        <div class="mr-data__actions">
          <Btn onClick={() => void makeShareLink()} disabled={!link}>Copy link</Btn>
          <Btn tone="muted" onClick={() => (dataModal.value = 'export')}>Back</Btn>
          <Btn tone="muted" onClick={closeModal}>Close</Btn>
        </div>
      </div>
    </Modal>
  )
}

function ImportModal() {
  useModalKeys()
  const ref = useAutofocus()
  const fileRef = useRef<HTMLInputElement>(null)
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [restoreKey, setRestoreKey] = useState(false)
  const [importRelays, setImportRelays] = useState(false)
  /** The last step before an Account key is replaced: shows the Persona it will become. */
  const [confirmKey, setConfirmKey] = useState(false)
  const p = importPreview.value
  const err = importError.value
  const counts = p ? countAgainst(p.favorites, favorites.value) : null
  const eqMerge = p ? mergeProfiles(eqProfiles.value, p.eqProfiles) : null
  const isJson = p?.source === 'json'
  const isEq = p?.source === 'eq'

  const keyOk = accountKeyAllowed()
  const willRestore = restoreKey && !!p?.hasAccountKey && keyOk
  const incoming = willRestore && p?.account ? personaOfAccount(p.account) : null
  const mine = account.value

  const doApply = () => {
    if (!p) return
    if (willRestore && !confirmKey) return setConfirmKey(true)
    applyImport(p, mode, { restoreAccount: willRestore, importRelays })
    importPreview.value = null
    closeModal()
  }

  return (
    <Modal title="import" onClose={closeModal}>
      <div class="mr-data" ref={ref}>
        <div class="mr-data__file">
          <input
            ref={fileRef}
            type="file"
            accept=".json,.m3u,.m3u8,.pls,application/json,audio/x-mpegurl,audio/mpegurl,audio/x-scpls"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0]
              if (f) void loadFile(f)
              e.currentTarget.value = ''
            }}
          />
          <Btn onClick={() => fileRef.current?.click()}>Choose file</Btn>
          <span class="mr-data__note">{importFileName.value || 'JSON backup, EQ profile file, M3U/M3U8 or PLS. You can also drop a file anywhere.'}</span>
        </div>
        {err && <div class="mr-data__warn">! {err}</div>}
        {p && counts && (
          <>
            <div class="mr-data__receipt">
              <Row k="source">
                <Badge tone="accent2">{isEq ? 'EQ PROFILES' : p.source.toUpperCase()}</Badge>
              </Row>
              {!isEq && (
                <Row k="Favorites">
                  {num(p.favorites.length)} · <span class="tone-ok">{num(counts.newCount)} new</span> ·{' '}
                  <span class="tone-muted">{num(counts.dupCount)} duplicate</span>
                </Row>
              )}
              {(isEq || p.eqProfiles.length > 0) && (
                <Row k={isEq ? 'EQ profiles' : 'EQ profiles in file'}>
                  {num(p.eqProfiles.length)} EQ profile{p.eqProfiles.length === 1 ? '' : 's'} · <span class="tone-ok">{num(eqMerge?.added ?? 0)} new</span>
                  {!!eqMerge?.renamed && <span class="tone-warn"> · {num(eqMerge.renamed)} renamed (2)</span>} ·{' '}
                  <span class="tone-muted">{num(eqMerge?.duplicates ?? 0)} duplicate</span>
                </Row>
              )}
              {isJson && <Row k="History">{num(p.history.length)}</Row>}
              {isJson && p.state && (
                <Row k="saved searches · mutes">
                  {num(p.state.savedSearches?.length ?? 0)} · {num(p.state.mutes?.length ?? 0)}
                </Row>
              )}
              <hr />
              <ul class="mr-data__list">
                {isEq && p.eqProfiles.slice(0, 8).map((e) => <li key={e.name}>★ {e.name}</li>)}
                {p.favorites.slice(0, 8).map((f) => (
                  <li key={f.station.uuid}>{f.station.name}</li>
                ))}
              </ul>
              {p.favorites.length > 8 && <div class="mr-data__note">… and {num(p.favorites.length - 8)} more</div>}
              {isEq && p.eqProfiles.length > 8 && <div class="mr-data__note">… and {num(p.eqProfiles.length - 8)} more</div>}
            </div>
            {isEq ? (
              <div class="mr-data__note">EQ profiles are merged into yours; a name already in use becomes <q>name (2)</q>.</div>
            ) : (
            <div role="radiogroup" aria-label="import mode">
              <label class="mr-data__check">
                <input type="radio" name="mr-import-mode" checked={mode === 'merge'} onChange={() => setMode('merge')} />
                <span>merge <span class="mr-data__note">(keep what you have, add what is new)</span></span>
              </label>
              <label class="mr-data__check">
                <input type="radio" name="mr-import-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                <span>
                  replace <span class="mr-data__note">({isJson ? 'everything in this browser: Favorites, History, settings' : 'Favorites only'})</span>
                </span>
              </label>
            </div>
            )}
            {mode === 'replace' && !isEq && <div class="tone-warn">! replace discards the current {isJson ? 'data' : 'Favorites'}</div>}
            {p.relays.length > 0 && (
              <label class="mr-data__check">
                <input type="checkbox" checked={importRelays} onChange={(e) => setImportRelays(e.currentTarget.checked)} />
                <span>
                  also use the relay list from this file <span class="mr-data__note">({p.relays.length}: {p.relays.slice(0, 3).map(relayHost).join(', ')}{p.relays.length > 3 ? ', …' : ''}). Relays see your IP address; only for files you trust</span>
                </span>
              </label>
            )}
            {p.hasAccountKey && keyOk && (
              <>
                <label class="mr-data__check">
                  <input
                    type="checkbox"
                    checked={restoreKey}
                    onChange={(e) => {
                      setRestoreKey(e.currentTarget.checked)
                      setConfirmKey(false)
                    }}
                  />
                  <span>restore my Account key from this file</span>
                </label>
                <div class="mr-data__warn">! overwrites this browser's Account and Persona; only import files you trust</div>
              </>
            )}
            {p.hasAccountKey && !keyOk && <div class="tone-muted">The Account key in this file is not restored here (shared gateway path or frame).</div>}
            {willRestore && incoming && (
              <div class="mr-data__persona" role="group" aria-label="the Persona this file would restore">
                <PersonaAvatar pubkey={incoming.pubkey} size={48} />
                <span>
                  this file's Account becomes <strong>{incoming.label}</strong> <PersonaTag pubkey={incoming.pubkey} />
                  {mine && <span class="mr-data__note"> (now: {mine.label} <PersonaTag pubkey={mine.pubkey} />)</span>}
                </span>
              </div>
            )}
            {confirmKey && incoming && (
              <div class="mr-data__warn">
                ! Press Import again to replace your Account with {incoming.label}. Your current name and avatar are gone unless you exported the key.
              </div>
            )}
          </>
        )}
        <div class="mr-data__actions">
          <Btn onClick={doApply} disabled={!p} tone={confirmKey ? 'warn' : undefined}>
            {confirmKey && incoming ? `Replace my Account with ${incoming.label}` : 'Import'}
          </Btn>
          <Btn tone="muted" onClick={closeModal}>Cancel</Btn>
        </div>
      </div>
    </Modal>
  )
}

export function DataModals() {
  const m = dataModal.value
  return (
    <>
      {m === 'export' && <ExportModal />}
      {m === 'qr' && <QrModal />}
      {m === 'import' && <ImportModal />}
      {dropActive.value && (
        <div class="mr-data__drop" aria-hidden="true">
          <div>
            <span>
              DROP TO IMPORT
              <small>JSON backup · EQ profiles · M3U · M3U8 · PLS</small>
            </span>
          </div>
        </div>
      )}
    </>
  )
}
