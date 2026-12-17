cask "monkale-fm" do
  arch arm:   on_system_conditional(macos: "arm64", linux: "arm64"),
       intel: on_system_conditional(macos: "x64", linux: "x86_64")

  version "r49"
  sha256 arm:          "8b058d21c0ccb7222b2bbc8180761394b2a5fc2b875be74287d4c7ab39dce3b7",
         intel:        "bdef1aa96527b0842f30716be3178c4630d034882ef8bd6fbc0f21a8cce5c379",
         arm64_linux:  "0a34f159e7a89f380b28c9d90cbda0dad03897c13d8119844d5426cad4081740",
         x86_64_linux: "9ce542d7bb4edd4ca53b5a449b17cdebbdbe5bbadf423fe226b8cdb984264d32"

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
