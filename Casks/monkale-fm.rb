cask "monkale-fm" do
  arch arm:   on_system_conditional(macos: "arm64", linux: "arm64"),
       intel: on_system_conditional(macos: "x64", linux: "x86_64")

  version "r98"
  sha256 arm:          "79a223cbdf905ac9ee41f4464c50d329e20c1efb80107ca35a29d429e7641a64",
         intel:        "6d34558766349fba63c70d47ef19d305cfe1010f992a3e71c1f9a84b24c77610",
         arm64_linux:  "4c879acc4aaee8e25e249f6cf49d74ad5c8bb05b75e235f66a8fc30258d097ed",
         x86_64_linux: "e86e3b83346eca1d22e2d40a81873424123f91647448b7ea176dc2d45947651e"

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
