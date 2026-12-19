// The page learns it runs in the desktop Shell from window.monkaleShell (contract: spec §1). A sandboxed preload cannot read
// files, so main.js hands the build's Release over as a command-line argument.
const { contextBridge, ipcRenderer } = require('electron')

const flag = (name) => {
  const a = process.argv.find((x) => x.startsWith(`--monkale-${name}=`))
  return a ? a.slice(name.length + 11) : undefined
}
const updateUrl = flag('update-url') // tests only: another "latest release" URL
contextBridge.exposeInMainWorld('monkaleShell', {
  platform: 'desktop',
  release: flag('release') ?? 'dev',
  // Linux and mac update through Homebrew; the Windows .exe is downloaded again from the Releases page.
  updateHint: process.platform === 'win32' ? 'github.com/nikolay-udovik/monkale-fm/releases' : 'brew upgrade --cask monkale-fm',
  // A click on a chat notification brings the window to the front.
  focus: () => ipcRenderer.send('monkale:focus'),
  ...(updateUrl ? { updateUrl } : {}),
})
