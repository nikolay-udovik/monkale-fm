cask "monkale-fm" do
  arch arm:   on_system_conditional(macos: "arm64", linux: "arm64"),
       intel: on_system_conditional(macos: "x64", linux: "x86_64")

  version "r124"
  sha256 arm:          "deb21d9211e1ea3a8883759c3ac5227a9b0e288cedb84977f69e58cab1973d33",
         intel:        "c5165febc69ca9f614c8204057ab071f063419ba5ffe4e57e5459b344dc115b0",
         arm64_linux:  "a4395e32d9aac147290e6786ec7aee69b253d8267e66749de059e0f516493ae6",
         x86_64_linux: "008fce0e01a020113b03ce59bb2a228b02eeda0f327e43542df5faf3c6435f51"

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
