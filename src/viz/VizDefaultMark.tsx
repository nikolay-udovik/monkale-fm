// The Visualizer title's save control: `[★] set as default` while the mode on screen is not the default, a muted `★ default`
// when it is. Station page and full screen share it.
import { settings } from '../core/store'
import { setVizDefault } from './controls'

export function VizDefaultMark(props: { class?: string }) {
  const { vizMode, vizDefault } = settings.value
  if (vizMode === vizDefault) {
    return (
      <span class="tone-muted viz-default" title="this Visualizer is what the Station page opens with">
        ★ default
      </span>
    )
  }
  return (
    <button class={`${props.class ?? ''} viz-default-btn`.trim()} data-key="D" onClick={() => setVizDefault()} title="open the Station page with this Visualizer from now on (D)" aria-label={`Set ${vizMode} as your default Visualizer`}>
      ★ set as default
    </button>
  )
}
