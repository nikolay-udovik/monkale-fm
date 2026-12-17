// node emulator.mjs start|stop : boot or stop the headless test emulator (emulator-5554) by hand, to iterate quickly.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adb, ensureEmulator, log, openLog } from './lib.mjs'

openLog(join(dirname(fileURLToPath(import.meta.url)), '../../out/emulator-cli.log'))
const cmd = process.argv[2]
if (cmd === 'start') {
  await ensureEmulator()
  process.exit(0)
} else if (cmd === 'stop') {
  adb(['emu', 'kill'], { soft: true })
  log('emulator: stop requested')
} else {
  console.error('usage: emulator.mjs start|stop')
  process.exit(2)
}
