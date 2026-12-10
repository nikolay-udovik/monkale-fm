// Provider adapters: how a streaming host's public now-playing API is found from a stream URL and read.
// An adapter is pure: a URL goes in, plans come out; a plan builds the request URL and parses the JSON that came back.

export interface NowTrack {
  /** The raw title, `Artist - Title` when the provider has both, or '' when it has no title right now. */
  raw: string
  /** A picture of the track, when the provider has one (https). */
  thumb?: string
}

export interface Plan {
  /** Name for the Diagnostics log: `radiojar`, `icecast`, ... */
  source: string
  /** `poll`: GET the URL every 20 s. `sse`: keep an EventSource open (the data is JSON). */
  kind: 'poll' | 'sse'
  url: string
  /** Null: the answer is not what this provider sends (so the plan is wrong for this Station). */
  parse: (json: unknown) => NowTrack | null
}

export interface Adapter {
  id: string
  /** A generic adapter (Icecast: any mount on any host) is skipped for a URL a named provider matched. */
  generic?: boolean
  /** Plans for one stream URL, best first. Empty when the URL is not this provider's. */
  plans: (u: URL) => Plan[]
}
