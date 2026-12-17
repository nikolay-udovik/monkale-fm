// The page learns it runs in the desktop Shell from window.monkaleShell (contract: spec §1). A sandboxed preload cannot read
// files, so main.js hands the build's Release over as a command-line argument.
const { contextBridge } = require('electron')

const flag = (name) => {
  const a = process.argv.find((x) => x.startsWith(`--monkale-${name}=`))
  return a ? a.slice(name.length + 11) : undefined
}
const updateUrl = flag('update-url') // tests only: another "latest release" URL
contextBridge.exposeInMainWorld('monkaleShell', {
  platform: 'desktop',
  release: flag('release') ?? 'dev',
  updateHint: 'brew upgrade --cask monkale-fm',
  ...(updateUrl ? { updateUrl } : {}),
})
