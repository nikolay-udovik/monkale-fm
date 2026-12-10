// A crash must not leave a blank page: this catches render errors (and boot errors, see main.tsx) and offers the way
// out. It stands alone on purpose: no Theme, store or module state is needed to draw it.
import { Component, type ComponentChildren } from 'preact'
import { STATE_KEY, migrate, serializeState } from '../core/persist'
import { DEFAULT_SETTINGS } from '../core/store'
import { kv } from '../core/storage'
import { downloadBlob } from '../core/util'

/** The stored state exactly as it is, as a file: what a Listener should keep before resetting anything. */
export function exportStoredData(): void {
  const raw = kv.getItem(STATE_KEY) ?? '{}'
  downloadBlob(new Blob([raw], { type: 'application/json' }), `monkale-fm-recovery-${new Date().toISOString().slice(0, 10)}.json`)
}

/** Settings back to the defaults. Favorites and History are kept when they still parse. Reloads the page. */
export function resetSettings(): void {
  try {
    const raw = kv.getItem(STATE_KEY)
    const s = migrate(raw ? JSON.parse(raw) : null)
    kv.setItem(STATE_KEY, JSON.stringify({ ...serializeState(s), settings: { ...DEFAULT_SETTINGS, relays: [...DEFAULT_SETTINGS.relays] } }))
  } catch {
    kv.removeItem(STATE_KEY)
  }
  location.reload()
}

/** Everything this app stored in the page state (Favorites, History, settings). The Account key stays. Reloads the page. */
export function resetAllData(): void {
  kv.removeItem(STATE_KEY)
  location.reload()
}

export function Recovery(props: { error: unknown }) {
  const msg = props.error instanceof Error ? props.error.message : String(props.error)
  return (
    <div class="mr-recover" role="alert">
      <h1>monkale-fm hit an error</h1>
      <p>Something went wrong while drawing the page. Your data is still stored. Pick one:</p>
      <pre>{msg.slice(0, 300)}</pre>
      <div class="mr-recover__act">
        <button onClick={() => location.reload()}>[ reload ]</button>
        <button onClick={exportStoredData}>[ export data ]</button>
        <button onClick={resetSettings}>[ reset settings ]</button>
        <button onClick={resetAllData}>[ reset all data ]</button>
      </div>
      <p class="mr-recover__note">Export first if you want to keep your Favorites. Reset settings keeps Favorites and History; reset all data removes them too. Your Account key is not touched.</p>
    </div>
  )
}

interface State {
  error: unknown
}

export class ErrorBoundary extends Component<{ children?: ComponentChildren }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { error: error ?? new Error('unknown error') }
  }

  componentDidCatch(error: unknown): void {
    console.error('monkale-fm render error', error)
  }

  render() {
    return this.state.error ? <Recovery error={this.state.error} /> : this.props.children
  }
}
