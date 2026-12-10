// Country flag emoji from an ISO 3166-1 alpha-2 code, via regional indicator symbols.

/** 'DE' -> '🇩🇪'. Returns '' for anything that is not two ASCII letters. */
export function flagEmoji(countrycode: string | undefined | null): string {
  const cc = (countrycode ?? '').trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(cc)) return ''
  const base = 0x1f1e6 - 65
  return String.fromCodePoint(base + cc.charCodeAt(0), base + cc.charCodeAt(1))
}

/** The flag of a Listener whose country is unknown, hidden (`off`) or not shared. Never sent on the wire. */
export const PIRATE_FLAG = '🏴‍☠️'

/** The flag to show for a Listener: their country's, or the pirate flag when there is none (null, `off`, anything but a code). */
export function displayFlag(cc: string | undefined | null): string {
  return flagEmoji(cc) || PIRATE_FLAG
}
