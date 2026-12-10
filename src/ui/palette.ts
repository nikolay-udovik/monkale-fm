// The command palette's model (spec §29): which commands the text after `:` selects. Pure; the keymap and Palette.tsx use it.
import { COMMANDS, resolveCommand, type CommandDef } from './commands'

/** Rows the list shows at once; the rest scroll with the selection. */
export const PALETTE_ROWS = 10

/** Every command, `:help` first, then the others in their usual order. */
export function allPaletteCommands(): readonly CommandDef[] {
  const help = COMMANDS.find((c) => c.name === 'help')
  return help ? [help, ...COMMANDS.filter((c) => c !== help)] : COMMANDS
}

/**
 * The commands that match what is typed after `:`. Nothing typed: all of them, `:help` first. One word: the names and
 * aliases it starts (prefix), then those that contain it (substring), then, from three letters on, those whose
 * description does. A word followed by a space (arguments follow): only that command, with its usage as the hint.
 */
export function paletteItems(text: string): CommandDef[] {
  const t = text.replace(/^:+\s*/, '').replace(/^\s+/, '')
  const sp = t.search(/\s/)
  if (sp >= 0) {
    const def = resolveCommand(t.slice(0, sp))
    return def ? [def] : []
  }
  const q = t.toLowerCase()
  const all = allPaletteCommands()
  if (!q) return [...all]
  const words = (c: CommandDef): string[] => [c.name, ...c.aliases]
  const prefix = all.filter((c) => words(c).some((w) => w.startsWith(q)))
  const substr = all.filter((c) => !prefix.includes(c) && words(c).some((w) => w.includes(q)))
  const descr = q.length >= 3 ? all.filter((c) => !prefix.includes(c) && !substr.includes(c) && c.summary.toLowerCase().includes(q)) : []
  return [...prefix, ...substr, ...descr]
}

/** Does the command take a value, so accepting it should leave the prompt open for the argument? */
export function needsArgument(c: CommandDef): boolean {
  return c.usage.includes('<')
}

/** The window of `n` rows that keeps `sel` in sight. Returns the first row and the count shown. */
export function paletteWindow(total: number, sel: number, n = PALETTE_ROWS): { start: number; count: number } {
  const count = Math.min(total, n)
  const start = Math.max(0, Math.min(total - count, sel - Math.floor(count / 2)))
  return { start, count }
}

/** The argument hint of a command: its usage without the name (`<0-100|+n|-n>`), or ''. */
export function argHint(c: CommandDef): string {
  return c.usage.replace(/^:\S+\s*/, '')
}
