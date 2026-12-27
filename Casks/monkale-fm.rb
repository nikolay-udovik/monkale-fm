cask "monkale-fm" do
  arch arm:   on_system_conditional(macos: "arm64", linux: "arm64"),
       intel: on_system_conditional(macos: "x64", linux: "x86_64")

  version "r138"
  sha256 arm:          "446926cdc4b4c66f393d5851e26c1bee0e3d13ab869896ad689fd74a24894911",
         intel:        "b50ec4c5cb036992c64d893f6a81983e6cec1d902e761814446c26648470fc5c",
         arm64_linux:  "f2d7f5ae528c1b3494a592f97a19fb1e8630201fa429881b3e96853aa99056ba",
         x86_64_linux: "ba4dbcc398c73e6c18e961191f93f7c6403045cdc8b63a541d9e9abc71dd30e3"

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
