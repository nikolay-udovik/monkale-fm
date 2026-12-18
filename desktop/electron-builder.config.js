// electron-builder config. Env: MONKALE_N (the Release number N), MONKALE_WEB_DIR (the web build to package).
// Run through task desktop:dist.
const N = process.env.MONKALE_N
const webDir = process.env.MONKALE_WEB_DIR
if (!N || !webDir) throw new Error('MONKALE_N and MONKALE_WEB_DIR are required (use task desktop:dist)')

module.exports = {
  appId: 'io.monkale.fm',
  productName: 'MonkaleFM',
  copyright: 'MIT',
  directories: { output: 'out', buildResources: 'build' },
  // The app's version follows the Release; monkaleRelease is what the page sees as shell.release.
  extraMetadata: { version: `1.0.${N}`, monkaleRelease: `r${N}` },
  files: [
    'main.js',
    'preload.js',
    'package.json',
    'build/icon.png',
    { from: webDir, to: 'web', filter: ['**/*'] },
  ],
  asar: true,
  electronLanguages: ['en-US'],
  publish: null,
  npmRebuild: false,
  linux: {
    target: [{ target: 'AppImage', arch: ['x64', 'arm64'] }],
    icon: 'build/icons',
    category: 'AudioVideo',
    synopsis: 'A console-style web radio',
    desktop: { entry: { Name: 'MonkaleFM', Comment: 'A console-style web radio', Categories: 'AudioVideo;Audio;Player;', Keywords: 'radio;music;stream;' } },
    artifactName: `MonkaleFM-r${N}-linux-\${arch}.\${ext}`,
  },
  mac: {
    target: [{ target: 'zip', arch: ['x64', 'arm64'] }],
    icon: 'build/icon.icns',
    category: 'public.app-category.music',
    identity: null, // signed afterwards with rcodesign (ad-hoc), see task desktop:dist
    artifactName: `MonkaleFM-r${N}-mac-\${arch}.\${ext}`,
  },
  // One portable .exe, no installer: it unpacks itself to a temp folder on each start. Not signed (no certificate).
  win: {
    target: [{ target: 'portable', arch: ['x64'] }],
    icon: 'build/icons/256x256.png',
    artifactName: `MonkaleFM-r${N}-windows-\${arch}.\${ext}`,
  },
}
