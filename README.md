# MonkaleFM

![MonkaleFM visualizers](docs/media/viz.webp)

MonkaleFM is a free, open-source radio: a console-style client for [Radio Browser](https://www.radio-browser.info), the open directory of 50k+ internet radio stations. Keyboard control, visualizers, an EQ, a world map of stations, and an optional anonymous chat with other listeners over [Nostr](https://nostr.com).

No registration, no login, no ads. Open it and play. There is no backend: MonkaleFM is only a client. It talks straight to Radio Browser and to the stations, and I don't run any server, so nothing collects your data. No statistics, no analytics, no tracking. Nothing.

Your favorites and settings are stored locally, on your device. Export them to a file and import them back in Settings → Data.

---

## Walkthrough

I like TUI apps. MonkaleFM started as a real TUI: my own radio client in the terminal ([the story](#why)), and this is what it became. So the idea is to control everything with the keyboard. You don't have to learn the keys: press `?` and every button shows its key. But you can absolutely use the mouse, or even touch now. Everything works that way too.

![Key labels](docs/media/keys.webp)

A few to start: `1` `2` `3` switch the pages (Discover, Library, Settings), `[` `]` switch the tabs inside a page, `Space` pauses.

### Discover

Search the whole Radio Browser directory and browse a world map of the results.

![Discover: search and map](docs/media/discover.png)

Click the search box, or press `/`, and just type: a station, a genre, a country or a language. The box suggests what your words may be, and you can pick several: Ukraine + Poland + jazz gives you jazz stations from Ukraine or Poland. There's also an advanced query language (stations near a city, sound quality, order and more): see the [search guide](https://fm.monkale.eth.limo/#search-guide) in the app.

![Search suggestions: what a word may be](docs/media/search.png)

The map zooms down to cities, and zoomed in, the list shows only the stations in view.

**I'm feeling lucky** (`L`, or the button) plays a random music station with 192 kbps or more and flies the map to it. It follows your search, so `#jazz` + lucky gives you random jazz.

![I'm feeling lucky](docs/media/lucky.webp)

### Now playing

What's playing, big. Press `N` or click the player bar (on a phone, swipe it up). Cover art for the current track, visualizers, a 10-band EQ, recording. `v` flips to the next visualizer, `f` makes it full screen.

It also opens by itself: when a station plays and you don't touch anything for 30 seconds, the app switches to Now playing. Change the time or turn it off in Settings → Appearance → Show Now playing when idle.

![Now playing](docs/media/station.png)

![Equalizer](docs/media/eq.png)

### Library

Favorites and Recent, kept on your device.

### Themes

Some of them are "wallpaper" themes with their own little pixel scene behind the panels. `t` flips to the next one, or pick one in Settings → Appearance.

![Themes](docs/media/themes.webp)

### Social (optional)

Turn it on and others see what you're listening to, and you see what they're listening to (Discover → Live). Join one in a click: you listen to the same radio with other MonkaleFM listeners and chat in its room. Gimmick, but could be funny :) So it's off by default (Settings → Social). Your identity is anonymous, but make sure to read [Privacy](#privacy).

![Live listeners and the station chat](docs/media/live.png)

#### Anonymous, over Nostr

The chat runs on [Nostr](https://nostr.com), an open p2p-style network: no central server, just independent relays that anyone can run and nobody owns. You get a generated nickname like `ChunkyPenguin #67256d` and an avatar. It's anonymous: other listeners can't know who you are or where you are (only your country flag, if you keep it on). Read more in [Privacy](#privacy).

#### Be kind in the chats

No hate, harassment or threats. No spam, ads or scams. Don't share anybody's personal info, including your own. Nothing illegal where you or they live. Anyone can mute anyone.

### On your phone

Everything above works on your phone too. There's no iPhone app: I don't use an iPhone, and building for it is pricey. So on iPhone, use the [browser version](#browser-the-simplest) or install it as a PWA (Add to Home Screen). It has some [limits](#browser-limits) there.

![MonkaleFM on a phone](docs/media/mobile.png)

---

## Installation

### Browser: the simplest

No installation at all. Try it now, it takes 5 seconds: open [fm.monkale.eth.limo](https://fm.monkale.eth.limo) in any browser, on any device, and play. Want an icon? It's a PWA, so you can install it from the browser menu (Add to Home Screen on iPhone), and it opens like an app.

Two copies of the same page, use any:

- [fm.monkale.eth.limo](https://fm.monkale.eth.limo), on [IPFS](https://ipfs.tech)
- [fm.monkale.io](https://fm.monkale.io), on Cloudflare

### Browser limits

It's still a web page, so the browser brings a few minor limits:

- **http-only streams.** An https page can't play them, so for those the **↗ open stream** button plays them in a new tab.
- **CORS.** The visualizer, the EQ and recording need the station's server to allow it. When it doesn't, the station still plays, `[AUDIO ONLY]`.
- **iPhone and iPad.** Extra limits, so there it's a plain player.

Honestly, most of the stations I like work fully, normally. If you just want to listen to the radio, and you don't need the track title, the EQ and the visualizers on 99% of stations, **this is the simplest and the fastest way.** Most people are fine with that. **If you are, stop here.**

The apps below have none of these limits.

### Linux and mac

The desktop app, from [Homebrew](https://brew.sh). It's [Electron](https://www.electronjs.org), so it's big (~120 MB), but it has no browser limits.

```sh
brew tap nikolay-udovik/monkale-fm https://github.com/nikolay-udovik/monkale-fm
brew trust nikolay-udovik/monkale-fm
brew install --cask monkale-fm
```

On mac it's not notarized (I don't pay Apple), so macOS blocks it the first time. Once:

1. Open MonkaleFM. macOS says it can't check it for malware: click **Done** (or **OK**).
2. Open System Settings → **Privacy & Security**, scroll down to "MonkaleFM was blocked…", and click **Open Anyway**.
3. Open MonkaleFM again and click **Open** (it may ask for your password or Touch ID).

After that it opens normally.

On Linux it's an AppImage, which needs FUSE 2 (`libfuse.so.2`). If it doesn't start, install it: `sudo dnf install fuse fuse-libs` on Fedora, `sudo apt install libfuse2` on Ubuntu (`libfuse2t64` from 24.04).

> I tested it on my Linux and it looks good. I can't test it on a mac, so there are no real-world cases yet. If something doesn't work, use the browser version and let me know: [open an issue](https://github.com/nikolay-udovik/monkale-fm/issues).

### Windows

Take `MonkaleFM-r<N>-windows-x64.exe` from the [latest release](https://github.com/nikolay-udovik/monkale-fm/releases/latest). One portable file, no installer. It's not signed (no certificate), so Windows may warn you: More info → Run anyway.

> I can't test it on Windows, so there are no real-world cases yet. If something doesn't work, use the browser version and let me know: [open an issue](https://github.com/nikolay-udovik/monkale-fm/issues).

### Android

Try it now, it takes 5 seconds: take `MonkaleFM-r<N>.apk` from the [latest release](https://github.com/nikolay-udovik/monkale-fm/releases/latest), ~2 MB, and open it. No browser limits either. It updates itself and works in Android Auto (turn on "Unknown sources" in Android Auto's developer settings).

> I can't test Android Auto in a real car, so there are no real-world cases yet. If something doesn't work, use the browser version and let me know: [open an issue](https://github.com/nikolay-udovik/monkale-fm/issues).

---

## Privacy

I collect nothing, and I can't: the app is just a static page (wrapped in Electron or an Android WebView, depending on the build). No server of mine, no traces, nothing.

Remember that it's just a client of Radio Browser. Your device connects to Radio Browser and to the stations' streams directly, and to a few other services for covers and track titles. They see your IP, like any website you open. Here is everybody, and when:

| Who | When | Opt out |
| --- | --- | --- |
| The gateway you open the web version through (eth.limo, dweb.link, fm.monkale.io on Cloudflare...) | when the page loads | use the app |
| [Radio Browser](https://www.radio-browser.info) servers | when you search | no, it's the directory |
| The radio station's server | when you play it | no, that's how radio works |
| iTunes, MusicBrainz, Cover Art Archive, Wikipedia | cover art lookups | Settings → Appearance |
| The station host's now-playing API (radiojar, Radio.co, laut.fm, Zeno.fm, AzuraCast, Icecast) | only for stations whose stream hides track titles | Settings → Appearance |
| Nostr relays | Social mode only | Social is off by default |
| wtfismyip.com | Social mode only, once per 12 h, for your flag | Settings → Social |
| GitHub | apps only: update check at start and every 6 h | no opt-out yet |

In Social mode:

- Your flag comes from one call to [wtfismyip.com](https://wtfismyip.com/json); only the country code is kept. Turn the flag off and you're 🏴‍☠️.
- Relays can log your IP, like any website, and can keep messages forever.
- Messages are **public and not encrypted**.
- Other listeners never see your IP.

---

## FAQ

### Why?

I like radio. About a year ago I wrote a radio client for myself: a real TUI, Linux only, and I used it every day without updating it. Friends asked me to share it, and for a mac version too, so I brought it to the browser and added features on the way. The browser has its limits, so later it also became a desktop and an Android app. I don't want to maintain servers, so there are none.

### What is monkale?

idk... a name I used for a different initiative in the past :) It stuck. Now it's a radio.

### Where are my favorites and settings?

On your device only. Back them up in Settings → Data.

### Why does a station say `[AUDIO ONLY]`?

In the browser, the station's server doesn't allow reading its audio (CORS), so no visualizer, EQ or recording. It still plays. The apps don't have this problem. See [Browser limits](#browser-limits).

---

## Build it yourself

Vite + Preact + TypeScript, built into one html file. You need [bun](https://bun.sh) and [Task](https://taskfile.dev).

```sh
bun install
task dev             # dev server
task test            # tests
task build           # typecheck, test, build into dist/
task desktop:dist    # AppImages, mac zips, Windows .exe
task android:dist    # the APK
```

`task release` ships web, desktop, APK and the Homebrew cask in one go. `task` lists the rest.

## Contributing

The easiest contribution is a new Theme or a new Visualizer: one file each, picked up automatically and checked by tests. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Thanks

To [Radio Browser](https://www.radio-browser.info) and its volunteers for the station directory, to [Nostr](https://nostr.com) for an open network nobody owns, to [IPFS](https://ipfs.tech) for hosting without a server, and to [Pinata](https://pinata.cloud) for pinning it for free.

## Legal

Using MonkaleFM means you are responsible for how you use it and must follow the laws where you live. Stations and their content belong to their owners. MonkaleFM is not affiliated with Radio Browser or any broadcaster, and the author takes no responsibility for the stations, their availability, or any use of this app. Recording radio may be illegal in your country. The project is completely vibe-coded: I never looked at the code inside.

## License

[MIT](LICENSE).
