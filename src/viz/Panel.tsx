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
        <p>You can listen, but the visualizer, EQ and recording are not available for this station.</p>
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
  // Audio only: there is no signal to draw, so nothing is drawn; the note says why (user, 2026-12-18: a made-up picture is worse).
  const opaque = nowPlaying.value.access === 'opaque'
  return (
    <div class={`viz-panel${opaque ? ' viz-panel--off' : ''}${props.class ? ` ${props.class}` : ''}`}>
      {!opaque && <VizCanvas hint={false} />}
      <NoSignal />
    </div>
  )
}
