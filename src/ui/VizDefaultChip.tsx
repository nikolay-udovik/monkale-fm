// The touch ★ control. Its own file: the full-screen Visualizer imports it, and MobileShell pulls in the whole shell.
import { settings } from '../core/store'
import { setVizDefault } from '../viz/controls'

/** Touch version of the ★ control (`viz/VizDefaultMark`): a 44 px chip that saves the mode on screen as the default Visualizer. */
export function VizDefaultChip() {
  const { vizMode, vizDefault } = settings.value
  if (vizMode === vizDefault) {
    return (
      <span class="mr-chipbtn mr-chipbtn--static viz-default" title="this Visualizer is what the Station page opens with">
        ★ default
      </span>
    )
  }
  return (
    <button class="mr-chipbtn viz-default-chip" aria-label={`Set ${vizMode} as your default Visualizer`} onClick={() => setVizDefault()}>
      ★ set default
    </button>
  )
}
