// The one control line of a Visualizer title, Station page and full screen alike: `‹ <mode> › · ★ default · ⟳ auto on`.
// ‹ and › step the mode (V / v), ★ is VizDefaultMark (D), ⟳ auto toggles the auto-cycle (c). `panel` is just another mode here.
import { settings } from '../core/store'
import { cycleViz, toggleAutoCycle } from './controls'
import { VizDefaultMark } from './VizDefaultMark'

export function VizControls(props: { class?: string }) {
  const { vizMode, vizAutoCycle } = settings.value
  const cls = props.class ?? 'st-link'
  return (
    <>
      <button class={`${cls} viz-step`} data-key="V" onClick={() => cycleViz(-1)} title="previous Visualizer mode (V)" aria-label="Previous Visualizer mode">
        ‹
      </button>{' '}
      {vizMode}{' '}
      <button class={`${cls} viz-step`} data-key="v" onClick={() => cycleViz(1)} title="next Visualizer mode (v)" aria-label="Next Visualizer mode">
        ›
      </button>
      {' · '}
      <VizDefaultMark class={cls} />
      {' · '}
      <button class={`${cls} viz-auto${vizAutoCycle ? ' is-on' : ''}`} data-key="c" aria-pressed={vizAutoCycle} onClick={toggleAutoCycle} title="cycle the modes by themselves (c)">
        ⟳ auto {vizAutoCycle ? 'on' : 'off'}
      </button>
    </>
  )
}
