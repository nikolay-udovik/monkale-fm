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
        <p>This browser plays the Station but gives the page none of its sound (iPhone Safari does this with some live streams), so the Visualizer rests.</p>
      </div>
    )
  }
  if (np.access === 'cors') return null
  if (np.access === 'opaque') {
    return (
      <div class="viz-nosig" role="status">
        <div class="viz-nosig__title">No signal access</div>
        <p>This Station plays, but its stream allows the page no audio data (no CORS), so the Visualizer, EQ and Recording rest.</p>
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
