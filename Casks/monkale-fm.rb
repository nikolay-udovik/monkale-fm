cask "monkale-fm" do
  arch arm:   on_system_conditional(macos: "arm64", linux: "arm64"),
       intel: on_system_conditional(macos: "x64", linux: "x86_64")

  version "r114"
  sha256 arm:          "b2f04d8a96b1019a5a50f711e2b58846168e9d7f5bfab206ee43e2349450f68e",
         intel:        "1a148fc08e05bded04a2f500c424b47b98c0ad6637ad3d721860a4d860be48ae",
         arm64_linux:  "b521ca0e30f2041ce1ab3afbe676d4934f9330fb1fd27b32f18c0b9d4896c53f",
         x86_64_linux: "ad9dd9a6b460d5deb24469379773dabacdb0ffa2ef7978f8b5bf520c60ff4b95"

  on_macos do
    url "https://github.com/nikolay-udovik/monkale-fm/releases/download/#{version}/MonkaleFM-#{version}-mac-#{arch}.zip"

    app "MonkaleFM.app"

    zap trash: [
      "~/Library/Application Support/MonkaleFM",
      "~/Library/Caches/io.monkale.fm",
      "~/Library/Caches/MonkaleFM",
      "~/Library/Preferences/io.monkale.fm.plist",
      "~/Library/Saved Application State/io.monkale.fm.savedState",
    ]

    caveats <<~EOS
      MonkaleFM is not notarized by Apple, so macOS blocks it on first launch.
      Open it once, then go to System Settings > Privacy & Security and click
      "Open Anyway". Control-click no longer works on macOS 15 and later.
    EOS
  end
  on_linux do
    url "https://github.com/nikolay-udovik/monkale-fm/releases/download/#{version}/MonkaleFM-#{version}-linux-#{arch}.AppImage"

    app_image "MonkaleFM-#{version}-linux-#{arch}.AppImage", target: "MonkaleFM.AppImage"

    zap trash: [
      "~/.cache/MonkaleFM",
      "~/.config/MonkaleFM",
    ]
  end

  name "MonkaleFM"
  desc "Console-style web radio"
  homepage "https://github.com/nikolay-udovik/monkale-fm"

  livecheck do
    url :url
    regex(/^r(\d+)$/i)
    strategy :github_latest
  end
end
