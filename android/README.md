# MonkaleFM for Android

A WebView shell around the web app (`../`), plus a native player for the car. Build and test through the root Taskfile:
`task android:web`, `task android:dist`, `task android:test` (see `Taskfile.yml`).

## How it is built

- **Shell** (`MainActivity`, `ShellWebViewClient`, `ShellBridge`, `assets/shell/shim.js`): the bundled web build is served on
  `https://fm.monkale.io`; cross-origin GET/HEAD/OPTIONS go through a streaming CORS proxy (`ProxyCore`); a document-start
  shim defines `window.monkaleShell` and a `navigator.mediaSession` that WebView lacks.
- **Page player** (`PlaybackService`): foreground service, wake and Wi-Fi locks, a MediaSession and notification that mirror the
  page's now-playing state.
- **Car player** (`RadioService`): a Media3 `MediaLibraryService` with ExoPlayer. It runs with no Activity and no WebView, so
  Android Auto, Assistant and Bluetooth can start it cold. Browse tree (`LibraryTree`): Favorites and Recent. Search and voice
  go to Radio Browser (`RadioBrowser`, top 20 by votes); an empty voice query plays the last Station.
- **State for the car** (`StateStore`): the shim mirrors each save of `mr:v1:state` (Favorites, History, trimmed) to native;
  native keeps it in `files/car-state.json`, so the car sees it with the app closed. Stations the car plays join Recent.
- **Handover** (`Handover`): one player at a time. When the car's player starts, the page is told to pause (its own `pause`
  media-session handler); when the page starts playing, the car's player pauses. While the car plays, only its media session and
  notification speak for the app.

## Testing the car side

- `task android:test:unit`: JVM tests (browse tree and search parsing from fixtures, proxy, updater) and lint.
- `task android:test:auto`: on the emulator, a test-only media client (`autotest/`, never shipped) connects to `RadioService`
  through the platform media browser, the way Android Auto does. It browses, searches, plays, checks the handover both ways, the
  ICY title and the error text. Log: `android/out/test-auto.log`.

### Desktop Head Unit (manual)

The Desktop Head Unit (DHU) needs a real phone with the Android Auto app; the emulator image has none, so this is not part of
the automated tests. Use a phone you own, not the test emulator.

1. On the phone: Settings > Apps > Android Auto > turn on developer mode (open Android Auto settings, tap "Version" ten times),
   then the three-dot menu > Developer settings > tick **Unknown sources** (this app is not from Google Play) and
   **Start head unit server**.
2. On the computer: `sdkmanager "extras;google;auto"`. The DHU lands in `~/Android/Sdk/extras/google/auto/`
   (`chmod +x desktop-head-unit`; it needs glibc 2.32 or newer, `libc++` and `libc++abi`).
3. Install the debug or release APK on the phone (`adb install -r android/out/MonkaleFM-r<N>.apk`), open MonkaleFM once, add
   a Station to Favorites, and play another.
4. `adb forward tcp:5277 tcp:5277`, then in the phone's Android Auto developer menu choose "Start head unit server", then
   `~/Android/Sdk/extras/google/auto/desktop-head-unit`.
5. On the DHU: open the media apps, choose MonkaleFM. Check:
   - the first screen lists two tabs, Favorites and Recent, with the app icon;
   - nothing starts playing by itself;
   - tapping a Station plays it, the title is the song (ICY) and the artist the Station;
   - the search key (or `keycode search` in the DHU console) finds Stations by name;
   - `mic play <file.wav>` saying "play Athens Free Radio on MonkaleFM" starts it; an empty "play music on MonkaleFM" plays the last Station;
   - a dead Station shows a readable error;
   - start playing in the phone app: the car pauses; play in the car: the app pauses.
6. Cold start: force-stop MonkaleFM on the phone, then open it from the DHU; the lists still show.
