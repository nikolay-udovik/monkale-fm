// Left/right waveforms for the stereo Visualizers (goniometer). Preallocated; read only while a stereo mode is active.
import { getStereoAnalysers } from '../audio'

export const STEREO_SAMPLES = 1024

export class StereoWave {
  readonly left = new Float32Array(STEREO_SAMPLES)
  readonly right = new Float32Array(STEREO_SAMPLES)
  samples = 0
  /** true when the samples come from two real channels. */
  stereo = false
  private last = -1

  /**
   * Fill from the stereo analysers; idempotent per timestamp. With no taps, fall back to the mono waveform
   * (`mono[start .. start+len)`) in both channels, so a stereo mode still draws something sensible.
   */
  update(now: number, mono: ArrayLike<number>, monoStart: number, monoLen: number): void {
    if (now === this.last) return
    this.last = now
    const taps = getStereoAnalysers()
    if (taps) {
      const [l, r] = taps
      const n = Math.min(STEREO_SAMPLES, l.fftSize, r.fftSize)
      // getFloatTimeDomainData fills min(fftSize, buffer length) samples; the buffers are STEREO_SAMPLES long.
      l.getFloatTimeDomainData(this.left)
      r.getFloatTimeDomainData(this.right)
      this.samples = n
      this.stereo = true
      return
    }
    const n = Math.min(STEREO_SAMPLES, monoLen)
    for (let i = 0; i < n; i++) {
      const v = mono[monoStart + i]
      this.left[i] = v
      this.right[i] = v
    }
    this.samples = n
    this.stereo = false
  }

  reset(): void {
    this.samples = 0
    this.stereo = false
    this.last = -1
  }
}
