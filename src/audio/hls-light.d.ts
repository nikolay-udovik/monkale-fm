// hls.js ships no types for the `./light` subpath; reuse the full build's types.
declare module 'hls.js/light' {
  import Hls from 'hls.js'
  export default Hls
  export * from 'hls.js'
}
