// The Listener's shared country flag (spec §20).
// `listenerCountry` is 'auto', 'off', or an ISO 3166-1 alpha-2 code. 'auto' uses, in order: the IP lookup (opt-out
// `countryLookup`; one GET to wtfismyip.com while Social mode is on, only the country code is kept), the browser locale
// region, then the time zone.
import { computed, effect, signal } from '@preact/signals'
import { settings } from '../core/store'
import { PIRATE_FLAG, flagEmoji } from '../core/flags'
import type { Settings } from '../core/types'

/** All ISO 3166-1 alpha-2 codes (officially assigned). */
export const ISO_COUNTRIES: readonly string[] = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT ' +
  'MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG ' +
  'UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ')

const TWO_UPPER = /^[A-Z]{2}$/

/** A country code as it travels on the wire and in Settings: exactly two uppercase letters, else null. */
export function validCc(v: unknown): string | null {
  return typeof v === 'string' && TWO_UPPER.test(v) ? v : null
}

/** The region subtag of a BCP 47 tag: `en-US` -> US, `zh-Hans-CN` -> CN, `de` -> null. */
export function regionOfLocale(tag: string | undefined): string | null {
  if (!tag) return null
  const parts = tag.split(/[-_]/).slice(1)
  for (const p of parts) if (/^[A-Za-z]{2}$/.test(p)) return p.toUpperCase()
  return null
}

/** The main IANA time zones, by country. A zone that is missing here gives no flag. */
const ZONES: Readonly<Record<string, string>> = {
  'Europe/London': 'GB', 'Europe/Dublin': 'IE', 'Europe/Lisbon': 'PT', 'Atlantic/Madeira': 'PT', 'Atlantic/Azores': 'PT',
  'Europe/Madrid': 'ES', 'Atlantic/Canary': 'ES', 'Europe/Paris': 'FR', 'Europe/Brussels': 'BE', 'Europe/Amsterdam': 'NL',
  'Europe/Luxembourg': 'LU', 'Europe/Berlin': 'DE', 'Europe/Zurich': 'CH', 'Europe/Vienna': 'AT', 'Europe/Rome': 'IT',
  'Europe/Malta': 'MT', 'Europe/Copenhagen': 'DK', 'Europe/Oslo': 'NO', 'Europe/Stockholm': 'SE', 'Europe/Helsinki': 'FI',
  'Atlantic/Reykjavik': 'IS', 'Europe/Tallinn': 'EE', 'Europe/Riga': 'LV', 'Europe/Vilnius': 'LT', 'Europe/Warsaw': 'PL',
  'Europe/Prague': 'CZ', 'Europe/Bratislava': 'SK', 'Europe/Budapest': 'HU', 'Europe/Ljubljana': 'SI', 'Europe/Zagreb': 'HR',
  'Europe/Belgrade': 'RS', 'Europe/Sarajevo': 'BA', 'Europe/Podgorica': 'ME', 'Europe/Skopje': 'MK', 'Europe/Tirane': 'AL',
  'Europe/Athens': 'GR', 'Europe/Sofia': 'BG', 'Europe/Bucharest': 'RO', 'Europe/Chisinau': 'MD', 'Europe/Kyiv': 'UA',
  'Europe/Kiev': 'UA', 'Europe/Minsk': 'BY', 'Europe/Moscow': 'RU', 'Europe/Kaliningrad': 'RU', 'Europe/Samara': 'RU',
  'Europe/Istanbul': 'TR', 'Asia/Istanbul': 'TR', 'Asia/Nicosia': 'CY', 'Europe/Monaco': 'MC', 'Europe/Andorra': 'AD',
  'Europe/Vaduz': 'LI', 'Europe/San_Marino': 'SM', 'Europe/Vatican': 'VA', 'Europe/Gibraltar': 'GI',
  'Asia/Yekaterinburg': 'RU', 'Asia/Omsk': 'RU', 'Asia/Novosibirsk': 'RU', 'Asia/Krasnoyarsk': 'RU', 'Asia/Irkutsk': 'RU',
  'Asia/Yakutsk': 'RU', 'Asia/Vladivostok': 'RU', 'Asia/Magadan': 'RU', 'Asia/Kamchatka': 'RU',
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Phoenix': 'US', 'America/Los_Angeles': 'US',
  'America/Anchorage': 'US', 'America/Detroit': 'US', 'America/Boise': 'US', 'America/Indiana/Indianapolis': 'US',
  'America/Kentucky/Louisville': 'US', 'Pacific/Honolulu': 'US', 'America/Adak': 'US',
  'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Edmonton': 'CA', 'America/Winnipeg': 'CA', 'America/Halifax': 'CA',
  'America/St_Johns': 'CA', 'America/Regina': 'CA', 'America/Montreal': 'CA',
  'America/Mexico_City': 'MX', 'America/Cancun': 'MX', 'America/Monterrey': 'MX', 'America/Tijuana': 'MX', 'America/Guatemala': 'GT',
  'America/Belize': 'BZ', 'America/El_Salvador': 'SV', 'America/Tegucigalpa': 'HN', 'America/Managua': 'NI', 'America/Costa_Rica': 'CR',
  'America/Panama': 'PA', 'America/Havana': 'CU', 'America/Jamaica': 'JM', 'America/Port-au-Prince': 'HT', 'America/Santo_Domingo': 'DO',
  'America/Puerto_Rico': 'PR', 'America/Port_of_Spain': 'TT', 'America/Barbados': 'BB', 'America/Nassau': 'BS',
  'America/Bogota': 'CO', 'America/Caracas': 'VE', 'America/Guayaquil': 'EC', 'America/Lima': 'PE', 'America/La_Paz': 'BO',
  'America/Santiago': 'CL', 'America/Asuncion': 'PY', 'America/Montevideo': 'UY', 'America/Argentina/Buenos_Aires': 'AR',
  'America/Buenos_Aires': 'AR', 'America/Argentina/Cordoba': 'AR', 'America/Sao_Paulo': 'BR', 'America/Manaus': 'BR',
  'America/Fortaleza': 'BR', 'America/Recife': 'BR', 'America/Bahia': 'BR', 'America/Belem': 'BR', 'America/Cuiaba': 'BR',
  'America/Guyana': 'GY', 'America/Paramaribo': 'SR', 'America/Cayenne': 'GF', 'America/Godthab': 'GL', 'America/Nuuk': 'GL',
  'Africa/Casablanca': 'MA', 'Africa/Algiers': 'DZ', 'Africa/Tunis': 'TN', 'Africa/Tripoli': 'LY', 'Africa/Cairo': 'EG',
  'Africa/Khartoum': 'SD', 'Africa/Juba': 'SS', 'Africa/Addis_Ababa': 'ET', 'Africa/Asmara': 'ER', 'Africa/Djibouti': 'DJ',
  'Africa/Mogadishu': 'SO', 'Africa/Nairobi': 'KE', 'Africa/Kampala': 'UG', 'Africa/Dar_es_Salaam': 'TZ', 'Africa/Kigali': 'RW',
  'Africa/Bujumbura': 'BI', 'Africa/Lagos': 'NG', 'Africa/Accra': 'GH', 'Africa/Abidjan': 'CI', 'Africa/Dakar': 'SN',
  'Africa/Bamako': 'ML', 'Africa/Conakry': 'GN', 'Africa/Freetown': 'SL', 'Africa/Monrovia': 'LR', 'Africa/Ouagadougou': 'BF',
  'Africa/Niamey': 'NE', 'Africa/Ndjamena': 'TD', 'Africa/Douala': 'CM', 'Africa/Libreville': 'GA', 'Africa/Brazzaville': 'CG',
  'Africa/Kinshasa': 'CD', 'Africa/Lubumbashi': 'CD', 'Africa/Luanda': 'AO', 'Africa/Lusaka': 'ZM', 'Africa/Harare': 'ZW',
  'Africa/Maputo': 'MZ', 'Africa/Blantyre': 'MW', 'Africa/Windhoek': 'NA', 'Africa/Gaborone': 'BW', 'Africa/Johannesburg': 'ZA',
  'Africa/Maseru': 'LS', 'Africa/Mbabane': 'SZ', 'Indian/Antananarivo': 'MG', 'Indian/Mauritius': 'MU', 'Indian/Reunion': 'RE',
  'Asia/Jerusalem': 'IL', 'Asia/Tel_Aviv': 'IL', 'Asia/Beirut': 'LB', 'Asia/Damascus': 'SY', 'Asia/Amman': 'JO', 'Asia/Baghdad': 'IQ',
  'Asia/Riyadh': 'SA', 'Asia/Kuwait': 'KW', 'Asia/Qatar': 'QA', 'Asia/Bahrain': 'BH', 'Asia/Dubai': 'AE', 'Asia/Muscat': 'OM',
  'Asia/Aden': 'YE', 'Asia/Tehran': 'IR', 'Asia/Baku': 'AZ', 'Asia/Tbilisi': 'GE', 'Asia/Yerevan': 'AM', 'Asia/Kabul': 'AF',
  'Asia/Tashkent': 'UZ', 'Asia/Samarkand': 'UZ', 'Asia/Almaty': 'KZ', 'Asia/Aqtobe': 'KZ', 'Asia/Bishkek': 'KG',
  'Asia/Dushanbe': 'TJ', 'Asia/Ashgabat': 'TM', 'Asia/Karachi': 'PK', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN',
  'Asia/Colombo': 'LK', 'Asia/Kathmandu': 'NP', 'Asia/Katmandu': 'NP', 'Asia/Thimphu': 'BT', 'Asia/Dhaka': 'BD',
  'Indian/Maldives': 'MV', 'Asia/Yangon': 'MM', 'Asia/Rangoon': 'MM', 'Asia/Bangkok': 'TH', 'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Saigon': 'VN', 'Asia/Phnom_Penh': 'KH', 'Asia/Vientiane': 'LA', 'Asia/Kuala_Lumpur': 'MY', 'Asia/Singapore': 'SG',
  'Asia/Jakarta': 'ID', 'Asia/Makassar': 'ID', 'Asia/Jayapura': 'ID', 'Asia/Brunei': 'BN', 'Asia/Manila': 'PH',
  'Asia/Shanghai': 'CN', 'Asia/Chongqing': 'CN', 'Asia/Urumqi': 'CN', 'Asia/Hong_Kong': 'HK', 'Asia/Macau': 'MO',
  'Asia/Taipei': 'TW', 'Asia/Seoul': 'KR', 'Asia/Pyongyang': 'KP', 'Asia/Tokyo': 'JP', 'Asia/Ulaanbaatar': 'MN',
  'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Australia/Brisbane': 'AU', 'Australia/Perth': 'AU',
  'Australia/Adelaide': 'AU', 'Australia/Darwin': 'AU', 'Australia/Hobart': 'AU', 'Pacific/Auckland': 'NZ',
  'Pacific/Fiji': 'FJ', 'Pacific/Port_Moresby': 'PG', 'Pacific/Guam': 'GU', 'Pacific/Noumea': 'NC', 'Pacific/Tahiti': 'PF',
  'Pacific/Tongatapu': 'TO', 'Pacific/Apia': 'WS',
}

export const TIMEZONE_COUNTRIES: Readonly<Record<string, string>> = ZONES

/** The country of an IANA time zone, from the compact table above. */
export function countryOfTimeZone(tz: string | undefined): string | null {
  return (tz && ZONES[tz]) || null
}

function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return undefined
  }
}

/** Save the choice: 'auto', 'off' or an ISO code (anything else becomes 'auto'). */
export function setListenerCountry(v: string): void {
  const next = v === 'auto' || v === 'off' ? v : (validCc(v) ?? 'auto')
  if (settings.peek().listenerCountry !== next) settings.value = { ...settings.peek(), listenerCountry: next }
}

/**
 * The Settings row's value: `auto (🇩🇪 DE)`, `auto (🏴‍☠️ none found)`, `🇫🇷 FR · France` or `🏴‍☠️ off · not shared`.
 * With Social mode off nothing is shared, so it reads `🏴‍☠️ auto` / `🏴‍☠️ FR` (user, 2026-12-10: no real flag until then).
 */
export function countryLabel(s: Pick<Settings, 'listenerCountry'>, resolved: string | null, socialOn = true): string {
  if (s.listenerCountry === 'off') return `${PIRATE_FLAG} off · not shared`
  if (!socialOn) return `${PIRATE_FLAG} ${s.listenerCountry === 'auto' ? 'auto' : (validCc(s.listenerCountry) ?? 'auto')}`
  if (s.listenerCountry === 'auto') return resolved ? `auto (${flagEmoji(resolved)} ${resolved})` : `auto (${PIRATE_FLAG} none found)`
  const cc = validCc(s.listenerCountry)
  return cc ? `${flagEmoji(cc)} ${cc} · ${countryName(cc)}` : `auto (${PIRATE_FLAG} none found)`
}

export interface LocaleSource {
  languages?: readonly string[]
  language?: string
}

/**
 * The country code to publish, or null for none. `off` gives null; a code gives that code; `auto` reads the region of
 * the first browser language (`en-US` -> US; `de` has none), then the time zone, then the region of any later language.
 */
export function resolveListenerCountry(
  s: Pick<Settings, 'listenerCountry'>,
  nav: LocaleSource | undefined,
  timeZone?: string | null,
  ipCc?: string | null,
): string | null {
  const tz = timeZone === undefined ? browserTimeZone() : timeZone
  const v = s.listenerCountry
  if (v === 'off') return null
  if (v !== 'auto') return validCc(v)
  const byIp = validCc(ipCc)
  if (byIp) return byIp
  const langs = nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : []
  const first = regionOfLocale(langs[0])
  if (first) return first
  const byZone = countryOfTimeZone(tz ?? undefined)
  if (byZone) return byZone
  for (const l of langs.slice(1)) {
    const r = regionOfLocale(l)
    if (r) return r
  }
  return null
}

// ---- IP lookup (opt-out) ----

export const IP_COUNTRY_URL = 'https://wtfismyip.com/json'
/** localStorage key of the looked-up code: `{ cc, at }`. Never the IP, city or ISP. */
export const IP_CC_KEY = 'mr:v1:ipcc'
export const IP_CC_TTL_MS = 12 * 60 * 60 * 1000
const IP_TIMEOUT_MS = 6000

function readCachedIpCc(now = Date.now()): string | null {
  try {
    const raw = localStorage.getItem(IP_CC_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as { cc?: unknown; at?: unknown } | null
    return v && typeof v.at === 'number' && now - v.at >= 0 && now - v.at < IP_CC_TTL_MS ? validCc(v.cc) : null
  } catch {
    return null
  }
}

/** The country code the IP lookup found (cached 12 h), or null. */
export const ipCountry = signal<string | null>(typeof localStorage === 'undefined' ? null : readCachedIpCc())

let inflight: Promise<void> | null = null

/** One GET to wtfismyip.com; keeps only `YourFuckingCountryCode`. No cookies, no referrer; failures are silent. */
export function lookupIpCountry(fetchFn: typeof fetch = fetch, now = Date.now()): Promise<void> {
  if (inflight) return inflight
  const cached = readCachedIpCc(now)
  if (cached) {
    ipCountry.value = cached
    return Promise.resolve()
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), IP_TIMEOUT_MS)
  inflight = fetchFn(IP_COUNTRY_URL, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: unknown) => {
      const cc = validCc(d && typeof d === 'object' ? (d as Record<string, unknown>).YourFuckingCountryCode : null)
      if (!cc) return
      ipCountry.value = cc
      try {
        localStorage.setItem(IP_CC_KEY, JSON.stringify({ cc, at: now }))
      } catch {
        /* storage full or blocked: keep it for this session only */
      }
    })
    .catch(() => undefined)
    .finally(() => {
      clearTimeout(timer)
      inflight = null
    })
  return inflight
}

/** Drop the looked-up code (the lookup was switched off). */
export function forgetIpCountry(): void {
  ipCountry.value = null
  try {
    localStorage.removeItem(IP_CC_KEY)
  } catch {
    /* ignore */
  }
}

/** Run the lookup whenever Social mode is on, the flag is `auto` and the lookup is allowed; forget it when switched off. */
export function startIpCountry(fetchFn: typeof fetch = fetch): () => void {
  return effect(() => {
    const s = settings.value
    if (!s.countryLookup) {
      if (ipCountry.peek() !== null) forgetIpCountry()
      return
    }
    if (s.socialEnabled && s.listenerCountry === 'auto') void lookupIpCountry(fetchFn)
  })
}

/** The code this Listener publishes right now (null when off or unknown). */
export const myCountry = computed<string | null>(() =>
  resolveListenerCountry(settings.value, typeof navigator === 'undefined' ? undefined : navigator, undefined, settings.value.countryLookup ? ipCountry.value : null),
)

/** The flag this Listener shows on their own screen (header, Persona row): the real one only while Social mode is on and
 *  sharing it; otherwise null, which `displayFlag` turns into 🏴‍☠️. */
export const shownCountry = computed<string | null>(() => (settings.value.socialEnabled ? myCountry.value : null))

/** Display name of a country in English ("Germany"); the code itself when the runtime has no names. */
export function countryName(cc: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) ?? cc
  } catch {
    return cc
  }
}

export interface CountryEntry {
  cc: string
  name: string
}

let entries: CountryEntry[] | null = null

/** Every ISO country with its English name, sorted by name. */
export function countryEntries(): CountryEntry[] {
  if (!entries) {
    let dn: Intl.DisplayNames | null = null
    try {
      dn = new Intl.DisplayNames(['en'], { type: 'region' })
    } catch {
      dn = null
    }
    entries = ISO_COUNTRIES.map((cc) => ({ cc, name: dn?.of(cc) ?? cc })).sort((a, b) => a.name.localeCompare(b.name))
  }
  return entries
}

/** The picker's search: a code prefix or a name substring (case-insensitive). Empty query lists all. */
export function filterCountries(query: string, all: readonly CountryEntry[] = countryEntries()): CountryEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...all]
  const exact: CountryEntry[] = []
  const starts: CountryEntry[] = []
  const has: CountryEntry[] = []
  for (const c of all) {
    const name = c.name.toLowerCase()
    if (c.cc.toLowerCase() === q) exact.push(c)
    else if (name.startsWith(q)) starts.push(c)
    else if (c.cc.toLowerCase().startsWith(q) || name.includes(q)) has.push(c)
  }
  return [...exact, ...starts, ...has]
}
