import { describe, expect, it } from 'vitest'
import { plansFor } from './plans'
import { parseIcecast } from './adapters/icecast'
import {
  azuracastRetroko,
  icecast25Intense,
  icecastAnon,
  lautfmMango,
  radiocoHouseNation,
  radiojarAthens,
  zenoMessage,
} from './fixtures'

const urls = (...u: string[]) => plansFor(u).map((p) => `${p.source} ${p.url}`)

describe('radiojar', () => {
  it('builds the API URL from the stream URL, before and after the redirect', () => {
    const api = 'radiojar https://www.radiojar.com/api/stations/e206r95qsp8uv/now_playing/'
    expect(urls('http://n12.radiojar.com/e206r95qsp8uv')).toEqual([api])
    expect(urls('https://n12.radiojar.com/e206r95qsp8uv')).toEqual([api])
    expect(urls('http://n10.radiojar.com/e206r95qsp8uv?rj-ttl=5&rj-tok=AAABeTyl2zYARSWbLVnrEOlqGw')).toEqual([api])
    expect(urls('https://stream.radiojar.com/iintl_c')).toEqual(['radiojar https://www.radiojar.com/api/stations/iintl_c/now_playing/'])
  })
  it('does not match other hosts, the site itself, or a URL without an id', () => {
    expect(urls('https://www.radiojar.com/api/stations/x/now_playing/')).toEqual([])
    expect(urls('https://notradiojar.com/e206r95qsp8uv').some((u) => u.startsWith('radiojar'))).toBe(false)
    expect(urls('https://n12.radiojar.com/')).toEqual([])
  })
  it('reads artist, title and the picture from the recorded answer', () => {
    const [p] = plansFor(['http://n12.radiojar.com/e206r95qsp8uv'])
    expect(p!.parse(radiojarAthens)).toEqual({ raw: 'Disturbed - The sound of silence' })
    expect(p!.parse({ artist: '', title: '', thumb: '' })).toEqual({ raw: '' })
    expect(p!.parse({ artist: 'A', title: 'B', thumb: 'http://img.test/a.jpg' })).toEqual({ raw: 'A - B', thumb: 'https://img.test/a.jpg' })
    expect(p!.parse({ artist: 'A', title: 'B', thumb: 'javascript:alert(1)' })).toEqual({ raw: 'A - B' })
    expect(p!.parse('nope')).toBeNull()
    expect(p!.parse(null)).toBeNull()
  })
})

describe('radio.co', () => {
  it('builds the status URL for the stream hosts', () => {
    const api = 'radio.co https://public.radio.co/stations/s06bd9d805/status'
    expect(urls('https://streaming.radio.co/s06bd9d805/listen')).toEqual([api])
    expect(urls('https://s2.radio.co/s06bd9d805/listen#.mp3')).toEqual([api])
    expect(urls('https://streams.radio.co/s06bd9d805/listen')).toEqual([api])
    expect(urls('https://public.radio.co/stations/s06bd9d805/status')).toEqual([])
  })
  it('reads the current track and its large picture', () => {
    const [p] = plansFor(['https://streaming.radio.co/s06bd9d805/listen'])
    const t = p!.parse(radiocoHouseNation)!
    expect(t.raw).toBe('MK - I Can Be Stronger')
    expect(t.thumb).toMatch(/^https:\/\/is1-ssl\.mzstatic\.com\/.*600x600bb\.jpg$/)
    expect(p!.parse({ status: 'online' })).toBeNull()
  })
})

describe('zeno.fm', () => {
  it('builds the feed URL and asks for an EventSource', () => {
    const ps = plansFor(['http://stream.zeno.fm/84h97t3ewg0uv'])
    expect(ps).toHaveLength(1)
    expect(ps[0]!.kind).toBe('sse')
    expect(ps[0]!.url).toBe('https://api.zeno.fm/mounts/metadata/subscribe/84h97t3ewg0uv')
    expect(urls('https://stream.zeno.fm/dbstwo3dvhhtv?ref=x')).toEqual(['zeno https://api.zeno.fm/mounts/metadata/subscribe/dbstwo3dvhhtv'])
    expect(urls('https://api.zeno.fm/mounts/metadata/subscribe/dbstwo3dvhhtv')).toEqual([])
  })
  it('reads streamTitle', () => {
    const [p] = plansFor(['https://stream.zeno.fm/dbstwo3dvhhtv'])
    expect(p!.parse(zenoMessage)).toEqual({ raw: 'Jagjit Singh - Tum itna jo muskra rahe ho' })
    expect(p!.parse({ mount: 'x', streamTitle: '' })).toEqual({ raw: '' })
    expect(p!.parse({ mount: 'x' })).toBeNull()
  })
})

describe('laut.fm', () => {
  it('builds the URL from either host form', () => {
    const api = 'laut.fm https://api.laut.fm/station/mangoradio/current_song'
    expect(urls('https://mangoradio.stream.laut.fm/mangoradio')).toEqual([api])
    expect(urls('http://stream.laut.fm/mangoradio')).toEqual([api])
    expect(urls('https://blasmusikradiomitbernd.stream.laut.fm/blasmusikradio_mit_bernd?t302=2026-12-02')).toEqual([
      'laut.fm https://api.laut.fm/station/blasmusikradio_mit_bernd/current_song',
    ])
    expect(urls('https://stream.laut.fm/')).toEqual([])
  })
  it('reads artist.name and title', () => {
    const [p] = plansFor(['https://stream.laut.fm/mangoradio'])
    expect(p!.parse(lautfmMango)).toEqual({ raw: 'Ava Max - Torn' })
    expect(p!.parse([])).toBeNull()
  })
})

describe('AzuraCast', () => {
  it('builds the static file URL, then the live one, from /listen/<shortcode>/', () => {
    expect(urls('https://radio.retroko.com/listen/retroko/radio.mp3')).toEqual([
      'azuracast https://radio.retroko.com/api/nowplaying_static/retroko.json',
      'azuracast https://radio.retroko.com/api/nowplaying/retroko',
    ])
    expect(urls('http://onair.armisa.it:8000/listen/armisa/radio.mp3')[0]).toBe('azuracast https://onair.armisa.it:8000/api/nowplaying_static/armisa.json')
  })
  it('does not also try Icecast for it (the shape is AzuraCast)', () => {
    expect(urls('https://radio.retroko.com/listen/retroko/radio.mp3').some((u) => u.startsWith('icecast'))).toBe(false)
  })
  it('reads the song and its art', () => {
    const [p] = plansFor(['https://radio.retroko.com/listen/retroko/radio.mp3'])
    const t = p!.parse(azuracastRetroko)!
    expect(t.raw).toBe('Water From Your Eyes - Playing Classics')
    expect(t.thumb).toMatch(/^https:\/\//)
    const none = p!.parse({ now_playing: { song: { artist: '', title: '', text: '', art: 'https://x.test/static/img/generic_song.jpg' } } })
    expect(none).toEqual({ raw: '' })
    expect(p!.parse({})).toBeNull()
  })
})

describe('Icecast', () => {
  it('builds <origin>/status-json.xsl from any URL with a mount, https only', () => {
    expect(urls('http://icecast.anon.fm:8000/radio-low.mp3')).toEqual(['icecast https://icecast.anon.fm:8000/status-json.xsl'])
    expect(urls('https://secure.live-streams.nl/main?x=1')).toEqual(['icecast https://secure.live-streams.nl/status-json.xsl'])
    expect(urls('https://host.test/')).toEqual([])
  })
  it('lists a redirected URL and the original once each, the same origin once', () => {
    expect(urls('https://a.test/live', 'https://a.test/live?token=1', 'https://b.test/live')).toEqual([
      'icecast https://a.test/status-json.xsl',
      'icecast https://b.test/status-json.xsl',
    ])
  })
  it('finds the source by the path of listenurl and uses its title', () => {
    expect(parseIcecast(icecastAnon, '/radio-low.mp3')).toEqual({ raw: 'Leo Moracchioli - Paparazzi' })
  })
  it('joins artist and title (Icecast 2.5), and falls back to yp_currently_playing', () => {
    expect(parseIcecast(icecast25Intense, '/flac.ogg')).toEqual({ raw: 'Virtual Structures - Niteflight' })
    expect(parseIcecast({ icestats: { source: [{ listenurl: 'http://h:1/a', yp_currently_playing: 'X - Y' }, { listenurl: 'http://h:1/b' }] } }, '/a')).toEqual({ raw: 'X - Y' })
  })
  it('a source without a title is "no title", an unknown mount among many is a failure, a lone source is taken', () => {
    expect(parseIcecast(icecastAnon, '/radio-low.ogg')).toEqual({ raw: '' }) // Opus source, no title field
    expect(parseIcecast(icecastAnon, '/nope')).toBeNull()
    expect(parseIcecast({ icestats: { source: { listenurl: 'http://h:1/only', title: 'A - B' } } }, '/stream')).toEqual({ raw: 'A - B' })
    expect(parseIcecast({ icestats: {} }, '/x')).toBeNull()
    expect(parseIcecast('<html>', '/x')).toBeNull()
  })
})

describe('plansFor', () => {
  it('named providers come first and a generic guess is skipped for their hosts', () => {
    expect(urls('http://n12.radiojar.com/e206r95qsp8uv', 'https://n10.radiojar.com/e206r95qsp8uv?rj-ttl=5')).toHaveLength(1)
  })
  it('ignores junk and non-http URLs', () => {
    expect(plansFor(['', 'not a url', 'ftp://x.test/a', 'mms://x.test/a'])).toEqual([])
  })
})
