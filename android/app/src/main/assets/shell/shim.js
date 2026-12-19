// Runs at document start on https://fm.monkale.io, before the app. Installed by ShellBridge.
// Gives the page `window.monkaleShell` and the `navigator.mediaSession` that WebView disables.
(function () {
  'use strict'
  var native = window.monkaleNative // the WebMessageListener object: only this origin gets it
  if (!native || window.monkaleShell) return

  function send(message) {
    try {
      native.postMessage(JSON.stringify(message))
    } catch (e) {
      /* the page keeps working without the bridge */
    }
  }

  // --- navigator.mediaSession

  if (typeof window.MediaMetadata !== 'function') {
    window.MediaMetadata = function MediaMetadata(init) {
      init = init || {}
      this.title = init.title || ''
      this.artist = init.artist || ''
      this.album = init.album || ''
      this.artwork = init.artwork ? Array.prototype.slice.call(init.artwork) : []
    }
  }

  var handlers = {}
  var metadata = null
  var playbackState = 'none'
  var session = {
    get metadata() {
      return metadata
    },
    set metadata(value) {
      metadata = value || null
      var art = metadata && metadata.artwork && metadata.artwork[0] ? metadata.artwork[0].src : ''
      send({
        t: 'meta',
        title: metadata ? String(metadata.title || '') : '',
        artist: metadata ? String(metadata.artist || '') : '',
        album: metadata ? String(metadata.album || '') : '',
        art: String(art || ''),
      })
    },
    get playbackState() {
      return playbackState
    },
    set playbackState(value) {
      playbackState = value === 'playing' || value === 'paused' ? value : 'none'
      send({ t: 'state', s: playbackState })
    },
    setActionHandler: function (action, handler) {
      if (typeof handler === 'function') handlers[action] = handler
      else delete handlers[action]
      send({ t: 'actions', list: Object.keys(handlers) })
    },
    setPositionState: function () {},
    setMicrophoneActive: function () {},
    setCameraActive: function () {},
  }
  Object.defineProperty(navigator, 'mediaSession', { value: session, configurable: true })

  // Native to page: a notification, lock-screen or headset button.
  Object.defineProperty(window, '__monkaleAction', {
    value: function (action) {
      var handler = handlers[action]
      if (typeof handler === 'function') {
        try {
          handler({ action: action })
        } catch (e) {
          /* a handler's own error */
        }
      }
    },
  })

  // --- http streams on an IP address

  // Chrome refuses an <audio> whose src is http://<IP address> on an https page, whatever the WebView's mixed content
  // mode says, and the refusal comes before any native hook. Such a URL goes through the same-origin proxy instead
  // (https://fm.monkale.io/__proxy?u=...: no mixed content, no CORS). `el.src` still reads back what the page set.
  var plainSrc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')
  if (plainSrc && plainSrc.set) {
    var original = new WeakMap()
    var viaProxy = function (value) {
      try {
        var url = new URL(String(value), document.baseURI)
        if (url.protocol === 'http:' && /^(\d{1,3}(\.\d{1,3}){3}|\[.*\])$/.test(url.hostname)) {
          return location.origin + '/__proxy?u=' + encodeURIComponent(url.href)
        }
      } catch (e) {
        /* not a URL: leave it */
      }
      return value
    }
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      configurable: true,
      enumerable: plainSrc.enumerable,
      get: function () {
        return original.has(this) ? original.get(this) : plainSrc.get.call(this)
      },
      set: function (value) {
        var routed = viaProxy(value)
        if (routed !== value) original.set(this, String(value))
        else original.delete(this)
        plainSrc.set.call(this, routed)
      },
    })
  }

  // --- Favorites and History, for the car (src/core/persist.ts saves them in localStorage under mr:v1:state)

  // The car service runs with no page, so every save is mirrored to native, trimmed to what the car shows.
  var STATE_KEY = 'mr:v1:state'
  var lastSnapshot = ''
  var trimStation = function (s) {
    s = s || {}
    return {
      uuid: s.uuid, name: s.name, url: s.url, favicon: s.favicon, hls: !!s.hls, codec: s.codec, bitrate: s.bitrate,
      country: s.country, tags: Array.isArray(s.tags) ? s.tags.slice(0, 3) : [],
    }
  }
  var pickEntries = function (list, at) {
    if (!Array.isArray(list)) return []
    return list.slice(0, 200).map(function (e) {
      var out = { station: trimStation(e && e.station) }
      out[at] = e && e[at]
      return out
    })
  }
  var postSnapshot = function (raw) {
    try {
      var state = JSON.parse(raw)
      var json = JSON.stringify({ favorites: pickEntries(state.favorites, 'addedAt'), history: pickEntries(state.history, 'playedAt') })
      if (json !== lastSnapshot) {
        lastSnapshot = json
        send({ t: 'snapshot', json: json })
      }
    } catch (e) {
      /* not our JSON: nothing to mirror */
    }
  }
  var nativeSetItem = Storage.prototype.setItem
  Storage.prototype.setItem = function (key, value) {
    var result = nativeSetItem.apply(this, arguments)
    if (this === window.localStorage && key === STATE_KEY) postSnapshot(String(value))
    return result
  }
  try {
    var stored = window.localStorage.getItem(STATE_KEY)
    if (stored) postSnapshot(stored)
  } catch (e) {
    /* storage unavailable */
  }

  // --- Notification (WebView has none): chat notifications go to Android's own, one per tag; a tap runs onclick

  if (typeof window.Notification !== 'function') {
    var live = {}
    var waiting = []
    var Shown = function Notification(title, options) {
      options = options || {}
      this.title = String(title)
      this.body = String(options.body || '')
      this.tag = String(options.tag || 'chat')
      this.data = options.data
      this.onclick = null
      live[this.tag] = this
      send({ t: 'notify', tag: this.tag, title: this.title, body: this.body, silent: !!options.silent })
    }
    Shown.permission = '__NOTIFY_PERMISSION__'
    Shown.requestPermission = function (callback) {
      return new Promise(function (resolve) {
        waiting.push(function (p) {
          if (typeof callback === 'function') callback(p)
          resolve(p)
        })
        send({ t: 'notifyPermission' })
      })
    }
    Shown.prototype.close = function () {
      delete live[this.tag]
      send({ t: 'notifyClose', tag: this.tag })
    }
    window.Notification = Shown
    Object.defineProperty(window, '__monkaleNotifyPermission', {
      value: function (p) {
        Shown.permission = p
        var all = waiting
        waiting = []
        all.forEach(function (f) {
          f(p)
        })
      },
    })
    Object.defineProperty(window, '__monkaleNotifyClick', {
      value: function (tag) {
        var n = live[tag]
        if (n && typeof n.onclick === 'function') {
          try {
            n.onclick({ target: n })
          } catch (e) {
            /* the page's own error */
          }
        }
      },
    })
  }

  // --- window.monkaleShell (src/core/shell.ts)

  var shell = {
    platform: 'android',
    release: '__RELEASE__',
    updateHint: '',
    saveFile: function (filename, mime, base64) {
      send({ t: 'save', name: String(filename), mime: String(mime), b64: String(base64) })
    },
    update: function (release) {
      send({ t: 'update', release: String(release) })
    },
  }
  var updateUrl = '__UPDATE_URL__'
  if (updateUrl) shell.updateUrl = updateUrl
  window.monkaleShell = shell
})()
