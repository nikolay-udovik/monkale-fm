// The Visualizer box body (Station page and full screen): the canvas for the current mode (`panel` is a mode like the
// others, spec §29) and, without signal access, a plain hint over it.
import { nowPlaying } from '../core/store'
import { noAudioData } from '../audio'
import { VizCanvas } from './VizCanvas'
import './viz.css'

function NoSignal() {
  const np = nowPlaying.value
  if (np.access === 'cors' && noAudioData.value && np.state === 'playing') {
    return (
      <div class="viz-nosig" role="status">
        <div class="viz-nosig__title">No audio data</div>
        <p>It's playing, but Safari on iPhone doesn't share the sound of some live streams with the page, so there's nothing to draw.</p>
      </div>
    )
  }
  if (np.access === 'cors') return null
  if (np.access === 'opaque') {
    return (
      <div class="viz-nosig" role="status">
        <div class="viz-nosig__title">Audio only</div>
        <p>This station plays fine, but its server doesn't let the page read the sound (no CORS), so no visualizer, EQ or recording here.</p>
      </div>
    )
  }
  return (
    <div class="viz-nosig viz-nosig--idle" role="status">
      <div class="viz-nosig__title">{np.state === 'loading' || np.state === 'reconnecting' ? 'Waiting for audio' : 'Idle'}</div>
    </div>
  )
}

export function VisualizerPanel(props: { class?: string }) {
  return (
    <div class={`viz-panel${props.class ? ` ${props.class}` : ''}`}>
      <VizCanvas hint={false} />
      <NoSignal />
    </div>
  )
}
