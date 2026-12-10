// Real answers recorded on 2026-12-10 (trimmed to a few sources and history entries). Test fixtures only.

export const radiojarAthens = {
  "album": null,
  "sku": "",
  "thumb": "",
  "artist": "Disturbed",
  "title": "The sound of silence",
  "show": {},
  "buy_urls": "",
  "info_urls": "",
  "duration": "0",
  "guid": null
} as unknown

export const radiocoHouseNation = {
  "status": "online",
  "source": {
    "type": "automated",
    "collaborator": null,
    "relay": null
  },
  "collaborators": [],
  "relays": [],
  "current_track": {
    "title": "MK - I Can Be Stronger",
    "start_time": "2026-12-10T14:49:06+00:00",
    "artwork_url": "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/ab/4e/32/ab4e3289-7d76-b004-6d4f-e2e88a937064/196874737835.jpg/100x100bb.jpg",
    "artwork_url_large": "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/ab/4e/32/ab4e3289-7d76-b004-6d4f-e2e88a937064/196874737835.jpg/600x600bb.jpg"
  },
  "history": [
    {
      "title": "MK - I Can Be Stronger"
    },
    {
      "title": "Leftwing : Kody & Hayley May - Bring The Heat (Extended Mix)"
    },
    {
      "title": "housenationuk.com - House Nation UK - House Music 24/7"
    }
  ],
  "logo_url": "https://images.radio.co/station_logos/s06bd9d805.20230129054757.jpg",
  "streaming_hostname": "streaming.radio.co",
  "outputs": [
    {
      "name": "listen",
      "format": "MP3",
      "bitrate": 192
    }
  ],
  "accepting_requests": false
} as unknown

export const azuracastRetroko = {
  "station": {
    "id": 1,
    "name": "Retro-Ko Radio",
    "shortcode": "retroko",
    "description": "city pop, jpop, ambient, indie, jazz - focused on the pacific rim.",
    "frontend": "icecast",
    "backend": "liquidsoap",
    "timezone": "America/Los_Angeles",
    "listen_url": "https://165.232.155.175/listen/retroko/radio.mp3",
    "url": "https://www.retro-ko.com",
    "public_player_url": "https://165.232.155.175/public/retroko",
    "playlist_pls_url": "https://165.232.155.175/public/retroko/playlist.pls",
    "playlist_m3u_url": "https://165.232.155.175/public/retroko/playlist.m3u",
    "is_public": true,
    "requests_enabled": true,
    "mounts": [
      {
        "id": 1,
        "name": "/radio.mp3 (192kbps MP3)",
        "url": "https://165.232.155.175/listen/retroko/radio.mp3",
        "bitrate": 192,
        "format": "mp3",
        "listeners": {
          "total": 3,
          "unique": 3,
          "current": 3
        },
        "path": "/radio.mp3",
        "is_default": true
      }
    ],
    "remotes": [],
    "hls_enabled": false,
    "hls_is_default": false,
    "hls_url": null,
    "hls_listeners": 0
  },
  "now_playing": {
    "sh_id": 10508,
    "played_at": 1796914115,
    "duration": 353,
    "playlist": "i listen to kexp",
    "playlist_chain": null,
    "playlist_source": "songs",
    "streamer": "",
    "is_request": false,
    "song": {
      "id": "cb690d43aeee239d9de357d1099347bf",
      "art": "https://165.232.155.175/api/station/retroko/art/fe420434debed0e9b0a38f54-1794572486.jpg",
      "custom_fields": [],
      "text": "Water From Your Eyes - It's a Beautiful Place - Playing Classics",
      "artist": "Water From Your Eyes",
      "title": "Playing Classics",
      "album": "It's a Beautiful Place",
      "genre": "Music",
      "isrc": "USMTD2400688",
      "lyrics": ""
    },
    "elapsed": 250,
    "remaining": 103
  },
  "playing_next": null,
  "song_history": [
    {
      "sh_id": 10507,
      "played_at": 1796913860,
      "duration": 256,
      "playlist": "indie & rock",
      "playlist_chain": null,
      "playlist_source": "songs",
      "streamer": "",
      "is_request": false,
      "song": {
        "id": "3c390f956be1b7f9f7cf55f17aef14a0",
        "art": "https://165.232.155.175/api/station/retroko/art/fe9cd6bc860f104c92b2d92a-1794897085.jpg",
        "custom_fields": [],
        "text": "Panda Bear - Tomboy - Alsatian Darn",
        "artist": "Panda Bear",
        "title": "Alsatian Darn",
        "album": "Tomboy",
        "genre": "Electronic",
        "isrc": "QM2CM1500091",
        "lyrics": ""
      }
    }
  ],
  "is_online": true
} as unknown

export const icecastAnon = {
  "icestats": {
    "admin": "admin@example.org",
    "host": "icecast.anon.fm",
    "location": "Anon.FM",
    "server_id": "Icecast 2.4.4",
    "server_start": "Fri, 04 Dec 2026 15:41:23 +0000",
    "server_start_iso8601": "2026-12-04T15:41:23+0000",
    "source": [
      {
        "audio_info": "channels=2;samplerate=44100;bitrate=64",
        "bitrate": 64,
        "channels": 2,
        "genre": "trance,jazz,dnb,downtempo,experimental,psychedelic,rock,anime",
        "listener_peak": 2,
        "listeners": 0,
        "listenurl": "http://icecast.anon.fm:8000/radio-low.mp3",
        "samplerate": 44100,
        "server_description": "Radio Anonymous (MP3 Low Quality)",
        "server_name": "Anon.FM",
        "server_type": "audio/mpeg",
        "server_url": "https://anon.radio.fm",
        "stream_start": "Fri, 04 Dec 2026 15:41:27 +0000",
        "stream_start_iso8601": "2026-12-04T15:41:27+0000",
        "title": "Leo Moracchioli - Paparazzi",
        "dummy": null
      },
      {
        "audio_info": "channels=2;samplerate=48000;bitrate=64",
        "channels": 2,
        "genre": "trance,jazz,dnb,downtempo,experimental,psychedelic,rock,anime",
        "listener_peak": 2,
        "listeners": 0,
        "listenurl": "http://icecast.anon.fm:8000/radio-low.ogg",
        "samplerate": 48000,
        "server_description": "Radio Anonymous (Opus Low Quality)",
        "server_name": "Anon.FM",
        "server_type": "application/ogg",
        "server_url": "https://anon.radio.fm",
        "stream_start": "Fri, 04 Dec 2026 15:41:24 +0000",
        "stream_start_iso8601": "2026-12-04T15:41:24+0000",
        "subtype": "Opus",
        "dummy": null
      },
      {
        "audio_info": "channels=1;samplerate=48000;bitrate=12",
        "channels": 1,
        "genre": "trance,jazz,dnb,downtempo,experimental,psychedelic,rock,anime",
        "listener_peak": 1,
        "listeners": 0,
        "listenurl": "http://icecast.anon.fm:8000/radio-ulow.ogg",
        "samplerate": 48000,
        "server_description": "Radio Anonymous (Opus Ultra Low Quality)",
        "server_name": "Anon.FM",
        "server_type": "application/ogg",
        "server_url": "https://anon.radio.fm",
        "stream_start": "Fri, 04 Dec 2026 15:41:24 +0000",
        "stream_start_iso8601": "2026-12-04T15:41:24+0000",
        "subtype": "Opus",
        "dummy": null
      }
    ]
  }
} as unknown

export const icecast25Intense = {
  "icestats": {
    "admin": "admin@example.org",
    "host": "intenseradio.live-streams.nl",
    "instance_uuid": "5d3235fd-cdb0-45be-9b76-36a7211eb93c",
    "location": "NL Amsterdam",
    "server_id": "Icecast 2.5.0",
    "server_start": "Tue, 10 Nov 2026 13:58:20 +0100",
    "server_start_iso8601": "2026-11-10T13:58:20+0100",
    "source": [
      {
        "FLAC_version": 1.0,
        "allow-direct-access": true,
        "artist": "Virtual Structures",
        "audio_bits": 16,
        "audio_channels": 2,
        "audio_info": "ice-samplerate=44100;ice-bitrate=1411;ice-channels=2",
        "audio_samplerate": 44100,
        "bitrate": 1411,
        "display-title": "Niteflight",
        "genre": "Dance, House, Club classics, Trance, 90s, Melodic, Techno",
        "instance_uuid": "9880aa03-d1b4-4ec5-aced-c3f45109a413",
        "listener_peak": 70,
        "listeners": 23,
        "listenurl": "http://intenseradio.live-streams.nl:8000/flac.ogg",
        "server_description": "@Daytime Dance House from 90s till now. (CET) @Night Melodic Techno House",
        "server_name": "Intense Radio - We love Dance #HQ# FLAC",
        "server_type": "audio/ogg",
        "server_url": "https://intenseradio.net/",
        "stream_start": "Tue, 10 Nov 2026 13:58:25 +0100",
        "stream_start_iso8601": "2026-11-10T13:58:25+0100",
        "subtype": "FLAC",
        "title": "Niteflight",
        "yp_currently_playing": "Virtual Structures - Niteflight",
        "metadata": {
          "title": "Niteflight",
          "artist": "Virtual Structures"
        },
        "content-type": "audio/ogg",
        "authentication": {
          "role": null
        }
      },
      {
        "allow-direct-access": true,
        "genre": "various",
        "instance_uuid": "23484d92-1edf-4f1d-936b-abe167d043c7",
        "listener_peak": 3,
        "listeners": 1,
        "listenurl": "http://intenseradio.live-streams.nl:8000/liveaansturing",
        "server_description": "Unspecified description",
        "server_name": "Unspecified name",
        "server_type": "audio/mpeg",
        "stream_start": "Fri, 04 Dec 2026 23:50:13 +0100",
        "stream_start_iso8601": "2026-12-04T23:50:13+0100",
        "metadata": null,
        "content-type": "audio/mpeg",
        "authentication": {
          "role": null
        }
      },
      {
        "allow-direct-access": true,
        "audio_info": "ice-samplerate=44100;ice-bitrate=96;ice-channels=2",
        "bitrate": 96,
        "display-title": "Virtual Structures - Niteflight",
        "genre": "Dance House Club Electronic Trance 90s",
        "instance_uuid": "9304390a-554a-42e8-b119-585db1362db0",
        "listener_peak": 40,
        "listeners": 3,
        "listenurl": "http://intenseradio.live-streams.nl:8000/low",
        "server_description": "@Daytime Dance from 90s till now. (CET) @Night Melodic Techno House",
        "server_name": "Intense Radio - We love Dance AAC stream",
        "server_type": "audio/aacp",
        "server_url": "https://www.IntenseRadio.net",
        "stream_start": "Tue, 10 Nov 2026 13:58:23 +0100",
        "stream_start_iso8601": "2026-11-10T13:58:23+0100",
        "title": "Virtual Structures - Niteflight",
        "yp_currently_playing": "Virtual Structures - Niteflight",
        "metadata": {
          "x_icy_title": "Virtual Structures - Niteflight"
        },
        "content-type": "audio/aacp",
        "authentication": {
          "role": null
        }
      }
    ]
  }
} as unknown

export const lautfmMango = {
  "id": 5906105,
  "type": "song",
  "title": "Torn",
  "album": "",
  "length": 198,
  "genre": "Pop",
  "releaseyear": 2019,
  "created_at": "2019-08-21 05:30:31 +0200",
  "artist": {
    "name": "Ava Max"
  },
  "started_at": "2026-12-10 15:51:45 +0100",
  "ends_at": "2026-12-10 15:55:01 +0100"
} as unknown

/** One `data:` payload of the Zeno.fm feed (`event:message`), and the empty ping that is not one. */
export const zenoMessage = { mount: 'dbstwo3dvhhtv', streamTitle: 'Jagjit Singh - Tum itna jo muskra rahe ho' } as unknown
