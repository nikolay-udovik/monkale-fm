# MonkaleFM

**Open it: [fm.monkale.eth.limo](https://fm.monkale.eth.limo)** or [fm.monkale.io](https://fm.monkale.io)

It lives on IPFS behind an ENS name (`fm.monkale.eth`), so it is available over different IPFS gateways too. eth.limo is just the easiest door. [fm.monkale.io](https://fm.monkale.io) is the same page as plain static files on Cloudflare, for browsers and networks that don't do ENS or IPFS.

A console-style web radio. Vim-like keys, visualizers, a world map of stations, and an optional anonymous chat with other listeners. One html page on IPFS. No backend. No account.

![MonkaleFM visualizers](docs/media/viz.webp)

---

## Why

I like radio.

I listen to a lot of radio stations. About a year ago I wrote a radio browser client for myself. CLI only. It was vim-like, it worked only on linux, and I used it every day for a year without updating it. Some friends asked me for a mac version. So eventually I decided to bring it to the browser, improve performance, and add some features on the way.

Also, I don't want to waste time on maintaining servers, integrations and so on. I wanted it to be easily maintained and a tool "just to use". So I decided to benefit from p2p networks.

- **The app is a plain html page on [IPFS](https://ipfs.tech)**, a peer-to-peer storage network, kinda torrent for websites. Each release also goes to Cloudflare as plain static files ([fm.monkale.io](https://fm.monkale.io)). No backend: no server of mine, no database, no accounts.
- **It is just an html wrapper around browser APIs.** All logic and all calls happen in your browser.
- **It's a PWA.** You can install it. Even on your phone.
- **Social features, powered by [Nostr](https://nostr.com)**: an open network of independent relay servers that pass messages around. Anyone can run a relay, nobody owns the network. Off by default. You don't have to turn them on.
- **All your settings and favorites are kept in your browser.** Back up your config if it's important to you (Settings → Data).

### What is monkale?

idk... a name I used for a different initiative in the past :) It stuck. Now it's a radio.

---

## Install

- **Web / PWA**: open [fm.monkale.io](https://fm.monkale.io) and install it from the browser menu.
- **macOS and Linux**, with [Homebrew](https://brew.sh):

  ```sh
  brew tap nikolay-udovik/monkale-fm https://github.com/nikolay-udovik/monkale-fm
  brew trust nikolay-udovik/monkale-fm
  brew install --cask monkale-fm
  ```

  On macOS the app is not notarized. Open it once, then go to System Settings → Privacy & Security and click "Open Anyway".
- **Android**: download `MonkaleFM-r<N>.apk` from the [latest GitHub Release](https://github.com/nikolay-udovik/monkale-fm/releases/latest) and open it. Later updates come from inside the app. Android Auto needs its developer option "Unknown sources" turned on.

---

## What it does

### Discover

Search the whole [Radio Browser](https://www.radio-browser.info) directory (50k+ stations) and browse a world map of the results.

![Discover: search and map](docs/media/discover.png)

- Just type: a station, a genre, a country or a language. The box suggests what your words may be, and you can pick several: Ukraine and Poland, jazz.

![Search suggestions: what a word may be](docs/media/search.png)

- There's also an advanced query language (stations near a city, sound quality, order and more): see the [search guide](https://fm.monkale.eth.limo/#search-guide) in the app.
- A filters column too: sort, country, genre and more.
- The map zooms down to cities. Zoomed in, the list shows only the stations in view.
- **I'm feeling lucky**: plays a random music station with 192 kbps or more and flies the map to it. It follows your search, so `#jazz` + lucky gives you random jazz. Dangerous button.

![I'm feeling lucky](docs/media/lucky.webp)

### Now playing

What's playing, big. It opens over the page you're on: click the player bar (on a phone, swipe it up) or press `N`. It can also open by itself after a while with no input (Settings → Appearance; off if you prefer).

![Now playing](docs/media/station.png)

- Cover art for the current track (iTunes, MusicBrainz, Cover Art Archive, Wikipedia), dithered to fit the console look.
- Track titles from the stream, with fallbacks for stations whose browser stream hides them.
- **Visualizers**: an accurate spectrum + waveform + stereo meters panel, and show modes like flame, kaleido, warp, terrain, starfield, rain, lightning... Full screen too.
- **10-band EQ** with presets, preamp, a live response curve, and your own named profiles. Export them as files and share.
- **Record** what you hear. But be cautious with your local laws: recording radio could be illegal in your country. Check it. Your call.
- Vote for the station, open its homepage, share it (link, QR code, or your phone's share sheet).

![Equalizer](docs/media/eq.png)

> Visualizers, EQ and recording need the station's server to allow it (CORS). Most do. The player bar shows `[EQ+VIZ]` when everything works, `[AUDIO ONLY]` when it just plays.

### Library

Your ♥ Favorites and ⟲ Recent stations. Stored in this browser only. Export as JSON backup or M3U playlist, import JSON / M3U / PLS.

### Themes

Some of them are "wallpaper" themes with their own little pixel scene behind the panels: sakura, neon alley, vaporwave, lofi, natsu, winter, matrix, and daylight, a bright one whose sky follows your clock.

![Themes](docs/media/themes.webp)

### Keyboard first, mouse and touch too

Inspired by vim. Anything you can do, you can do with the keyboard. Everything has a label: the pages are `1` `2` `3`, `N` opens what's playing, every button has its key. Press `?` to see all the labels. Press `:` if you want commands.

For less power users: use the mouse :) Or touch. Everything works that way too.

![Key labels and the command palette](docs/media/keys.webp)

### On your phone

Same app, phone layout, bottom navigation. Install it from the browser menu (Add to Home Screen on iPhone) and it opens full screen like a native app. Media keys and the lock screen controls work. Swipe the player for the cover, the visualizer, the chat and the station's details.

![MonkaleFM on a phone](docs/media/mobile.png)

### Browser limits

MonkaleFM is a PWA: a web page served over https. That's what lets it open anywhere, even on a phone, but the browser brings its own rules too. My old CLI client didn't have these problems.

- **http-only streams.** An https page isn't allowed to play an http stream (mixed content). For those stations the app shows an **↗ open stream** button that plays the stream in a new browser tab.
- **CORS.** Visualizers, the EQ and recording need to read the audio itself, and the browser allows that only when the station's server says so. When it doesn't, the station still plays, just without them (`[AUDIO ONLY]`).
- **iPhone and iPad.** They have extra limits, so there the app hides what can't work (the visualizers, the EQ, recording, the volume slider) rather than show it empty. It's a plain player there.

I use the app every day and honestly it doesn't bother me much. The vast majority of stations work well. For the rare http one there's the button. Visualization and EQ are a bonus, not the point.

---

## Social (optional, off by default)

If you turn it on (Settings → Social), you will get:

- **See what others are listening to.** Discover → Live shows the stations other MonkaleFM listeners play right now, with how many are listening.
- **Jump into the same radio.** One click (Join) and you tune in. No host, no sync, you just play the same station.
- **Chat with other listeners** in the station's room. You can read any station's chat; to write, join it. Gimmick, but funny :D Totally anonymous by the way. Be polite. Follow the [code of conduct](#code-of-conduct).
- **Optional chat notifications** when the tab is in the background. Off by default too.

![Live listeners and the station chat](docs/media/live.png)

### Your fake account

You get a fake account: an anonymously generated name and avatar, like `ChunkyPenguin #67256d`. It is your identity. It dies with your browser cache. You can change the name, or start over with a new one.

You also get a country flag. It is resolved with one small call to [wtfismyip.com/json](https://wtfismyip.com/json), which returns your country. Only the country code is kept. You can opt out of the call (then it guesses from your browser language and time zone), or turn the flag off completely: then others see 🏴‍☠️.

### How it works

[Nostr](https://nostr.com) is an open network of many independent relay servers. No company behind it, nobody owns it, nobody can switch it off.

- Your browser makes a Nostr key. That key is your fake account. Nobody can post as you.
- While you listen, your browser publishes a small public note to a few relays: "this key is listening to this station". It expires after 15 minutes and is refreshed while you play.
- Everybody's browser asks the relays for these notes. That's the Live list.
- Chat messages are public notes attached to the station.
- Each message costs your browser a tiny bit of work (proof of work), there is a rate limit, and floods get auto-muted. You can mute anyone.
- The relay list is editable in Settings.
- Turning Social mode off announces that you left and disconnects.

If you don't want social features, just don't turn them on. That's fine. You're losing nothing. The app is just a radio player.

---

## Privacy

No telemetry. No analytics. No tracking. No server of mine. Here is everybody who can see your IP, and when:

| Who | When | Opt out |
| --- | --- | --- |
| The gateway you open the app through (fm.monkale.io on Cloudflare, eth.limo, dweb.link...) | when the page loads | run your own IPFS node |
| [Radio Browser](https://www.radio-browser.info) servers | when you search | no, it's the directory |
| The radio station's server | when you play it | no, that's how radio works |
| iTunes, MusicBrainz, Cover Art Archive, Wikipedia | cover art lookups | Settings → Appearance |
| The station host's now-playing API (radiojar, Radio.co, laut.fm, Zeno.fm, AzuraCast, Icecast) | only for stations whose stream hides track titles | Settings → Appearance |
| Nostr relays | Social mode only | Social is off by default |
| wtfismyip.com | Social mode only, once per 12 h, for your flag | in the Social dialog and Settings → Social |

About social:

- Nostr relays can log your IP, like any website.
- Nostr relays can keep messages forever. Messages are **not encrypted and public**.
- Other users don't see your IP. They don't know who you are.
- What others see: the station you play, your generated name, your flag (unless off), your chat messages.

All services are legit. And you are anonymous from others.

### Code of conduct

For the station chats:

- Be kind. People come here to listen to music.
- No hate, harassment, or threats.
- No spam, no ads, no scams.
- Don't share anybody's personal info, including your own.
- Nothing illegal where you or they live.

Anyone can mute anyone. Muted people disappear for you.

---

## Run it yourself

It's a Vite + Preact + TypeScript app built into one html file.

```sh
bun install
task dev      # dev server
task test     # tests
task build    # typecheck, test, build into dist/
```

`task` lists everything, including the IPFS release loop (`task release`: build, pin, deploy to fm.monkale.io, open on gateways, point ENS). Kubo runs in a container.

## Contributing

Contributions are welcome. The easiest ones are a new **Theme** or a new **Visualizer**: one file each, picked up automatically and checked by tests. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Disclaimer

The project is completely vibe-coded. I never looked at the code inside. Developed for personal use, with my own guides. Use at your own risk. And make sure to follow your local rules.

Stations come from the community-run Radio Browser directory. MonkaleFM is not affiliated with it or with any broadcaster. Stations and their content belong to their owners.

Distributed under the [MIT license](LICENSE).
