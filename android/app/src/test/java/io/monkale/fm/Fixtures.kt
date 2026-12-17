package io.monkale.fm

/** A `mr:v1:state` as the web app writes it (trimmed to what matters), and a Radio Browser search answer. */
object Fixtures {
    val webState = """
    {
      "schema": 1,
      "app": "abc1234",
      "favorites": [
        {"station": {"uuid": "fav-1", "name": "Athens Free Radio", "url": "http://n12.radiojar.com/e206r95qsp8uv", "favicon": "http://x/y.jpg",
                     "country": "Greece", "codec": "AAC", "bitrate": 96, "tags": ["80s","90s","club","disco"], "hls": false}, "addedAt": 100},
        {"station": {"uuid": "fav-2", "name": "Jazz HLS", "url": "https://jazz.example/live.m3u8", "hls": true, "tags": []}, "addedAt": 200},
        {"station": {"uuid": "fav-3", "name": "No stream", "url": "", "tags": []}, "addedAt": 300},
        {"station": {"uuid": "fav-4", "name": "Odd scheme", "url": "ftp://x/y", "tags": []}, "addedAt": 400},
        {"station": null, "addedAt": 1},
        "garbage"
      ],
      "history": [
        {"station": {"uuid": "fav-2", "name": "Jazz HLS", "url": "https://jazz.example/live.m3u8", "hls": true, "tags": []}, "playedAt": 5000},
        {"station": {"uuid": "his-1", "name": "Old Rock", "url": "http://rock.example/stream", "tags": []}, "playedAt": 1000},
        {"station": {"uuid": "fav-2", "name": "Jazz HLS", "url": "https://jazz.example/live.m3u8", "hls": true, "tags": []}, "playedAt": 900},
        {"station": {"uuid": "his-2", "name": "Newer Pop", "url": "http://pop.example/stream", "tags": []}, "playedAt": 3000}
      ],
      "settings": {"theme": "x"},
      "somethingNew": {"a": 1}
    }
    """.trimIndent()

    val search = """
    [
      {"stationuuid": "s-1", "name": "Athens Free Radio", "url": "http://a/1", "url_resolved": "http://n12.radiojar.com/abc", "favicon": "http://f/1.png",
       "tags": "80s, 90s,Club,club,disco", "country": "Greece", "codec": "AAC", "bitrate": 96, "hls": 0, "votes": 50, "lastcheckok": 1},
      {"stationuuid": "s-2", "name": "Fallback url", "url": "https://b/2", "url_resolved": "", "codec": "MP3", "bitrate": 0, "hls": 1, "lastcheckok": 1},
      {"stationuuid": "s-3", "name": "Broken", "url": "http://c/3", "url_resolved": "http://c/3", "lastcheckok": 0},
      {"stationuuid": "", "name": "No uuid", "url": "http://d/4"},
      {"stationuuid": "s-5", "name": "No url", "url": "", "url_resolved": ""}
    ]
    """.trimIndent()
}
