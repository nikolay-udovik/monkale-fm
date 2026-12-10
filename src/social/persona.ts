// Persona: a playful cyberpunk name, tag, colours and pixel sprite derived from a pubkey. Pure and
// deterministic, so every client shows the same persona with no extra events. Spec §16.

/** 64 adjectives, ASCII, harmless. With NOUNS they give 4,096 names. */
export const ADJECTIVES: readonly string[] = [
  'Neon', 'Chrome', 'Glitch', 'Synth', 'Holo', 'Laser', 'Quantum', 'Rogue',
  'Static', 'Turbo', 'Pixel', 'Cyber', 'Vapor', 'Ghost', 'Plasma', 'Nano',
  'Hyper', 'Binary', 'Retro', 'Fuzzy', 'Atomic', 'Cosmic', 'Electric', 'Lunar',
  'Solar', 'Stealth', 'Sonic', 'Magnetic', 'Analog', 'Digital', 'Rusty', 'Sleepy',
  'Grumpy', 'Zippy', 'Wobbly', 'Spicy', 'Cranky', 'Jazzy', 'Funky', 'Chunky',
  'Bouncy', 'Sneaky', 'Dizzy', 'Crispy', 'Frosty', 'Shiny', 'Mystic', 'Lucid',
  'Feral', 'Neural', 'Cobalt', 'Magenta', 'Violet', 'Amber', 'Overclocked', 'Encrypted',
  'Rebooted', 'Looping', 'Glowing', 'Buzzing', 'Flickering', 'Midnight', 'Chill', 'Wired',
]

/** 64 nouns, ASCII, harmless. */
export const NOUNS: readonly string[] = [
  'Ronin', 'Ferret', 'Otter', 'Samurai', 'Raccoon', 'Drone', 'Gecko', 'Yak',
  'Phantom', 'Byte', 'Toaster', 'Llama', 'Noodle', 'Mantis', 'Goblin', 'Wombat',
  'Hacker', 'Taco', 'Kraken', 'Pigeon', 'Axolotl', 'Badger', 'Capybara', 'Panda',
  'Lynx', 'Falcon', 'Gizmo', 'Robot', 'Cyborg', 'Android', 'Droid', 'Ninja',
  'Pirate', 'Wizard', 'Jester', 'Gremlin', 'Hamster', 'Penguin', 'Narwhal', 'Platypus',
  'Moth', 'Beetle', 'Octopus', 'Squid', 'Sloth', 'Koala', 'Fox', 'Crow',
  'Cobra', 'Raven', 'Pangolin', 'Mongoose', 'Marmot', 'Dumpling', 'Waffle', 'Pretzel',
  'Muffin', 'Biscuit', 'Rocket', 'Comet', 'Modem', 'Cactus', 'Pickle', 'Walrus',
]

/** Neon colours that read on all four Theme backgrounds (the avatar also sits on its own dark tile). */
export const PALETTE: readonly string[] = [
  '#ff2a6d', '#05d9e8', '#f9f871', '#7cff6b', '#b967ff',
  '#ff9f1c', '#00f5d4', '#ff5ea8', '#4dd2ff', '#c6ff00',
]

export const SPRITE_SIZE = 8

export interface PersonaSprite {
  /** 8 rows of 8 cells, true when lit. Always mirrored left to right. */
  cells: readonly (readonly boolean[])[]
  /** Body colour, then eye or visor colour. */
  colors: readonly [string, string]
  /** Row index of the guaranteed eyes or visor. */
  eyeRow: number
}

const CACHE_MAX = 2000
const bytesCache = new Map<string, Uint8Array>()
const spriteCache = new Map<string, PersonaSprite>()

function remember<T>(cache: Map<string, T>, key: string, value: T): T {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string)
  cache.set(key, value)
  return value
}

/** At least 16 bytes of the pubkey; anything that is not hex is stretched with FNV-1a so any string works. */
function bytesOf(pubkey: string): Uint8Array {
  const hit = bytesCache.get(pubkey)
  if (hit) return hit
  const out = new Uint8Array(32)
  if (/^(?:[0-9a-fA-F]{2}){16,}$/.test(pubkey)) {
    for (let i = 0; i < 32; i++) out[i] = Number.parseInt(pubkey.slice(i * 2, i * 2 + 2) || '00', 16)
  } else {
    let h = 0x811c9dc5
    for (let i = 0; i < 32; i++) {
      for (let j = 0; j < pubkey.length; j++) h = Math.imul(h ^ pubkey.charCodeAt(j), 0x01000193)
      h = Math.imul(h ^ (i + 1), 0x01000193)
      out[i] = (h >>> 24) ^ (h & 0xff)
    }
  }
  return remember(bytesCache, pubkey, out)
}

/** `GlitchRonin`: bytes 0 and 1 of the pubkey pick the adjective and the noun. */
export function personaName(pubkey: string): string {
  const b = bytesOf(pubkey)
  return ADJECTIVES[b[0] % 64] + NOUNS[b[1] % 64]
}

/** `4abf09`, the first six hex characters of the pubkey (24 bits, so a look-alike costs millions of key tries); shown dim as `#4abf09`. */
export function personaTag(pubkey: string): string {
  if (/^[0-9a-fA-F]{6}/.test(pubkey)) return pubkey.slice(0, 6).toLowerCase()
  return [...bytesOf(pubkey).slice(0, 3)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

/** Two distinct neon colours from the palette. */
export function personaColors(pubkey: string): [string, string] {
  const b = bytesOf(pubkey)
  const i = b[2] % PALETTE.length
  const j = (i + 1 + (b[3] % (PALETTE.length - 1))) % PALETTE.length
  return [PALETTE[i], PALETTE[j]]
}

/** Left halves (4 cells, col 0 is the outer edge) of the eye or visor row. */
const EYES: readonly (readonly number[])[] = [
  [0, 1, 1, 1], // wide visor
  [1, 1, 1, 1], // full visor
  [0, 1, 1, 0], // two round eyes
  [0, 0, 1, 0], // two small, far-apart eyes
]

/** An 8x8 horizontally mirrored "cyber critter": antennae, head, a guaranteed eye or visor row, jaw, body, feet. */
export function personaSprite(pubkey: string): PersonaSprite {
  const hit = spriteCache.get(pubkey)
  if (hit) return hit
  const b = bytesOf(pubkey)
  let bit = 0
  const next = (): number => {
    const v = (b[4 + (bit >> 3)] >> (bit & 7)) & 1
    bit++
    return v
  }
  const half = (forced: readonly number[]): number[] => forced.map((f) => f || next())
  // forced[c] = 1 pins that cell on; 0 leaves it to the hash. Column 0 is the outer edge, 3 sits at the centre.
  const rows: number[][] = [
    half([0, 0, 0, 0]).map((v, c) => (c === 3 ? 0 : v)), // antennae, never on the centre line
    half([0, 1, 1, 1]), // top of the head
    half([1, 1, 1, 1]).map((v, c) => (c === 0 ? next() : v)), // forehead
    [...EYES[b[30] % EYES.length]], // eyes or visor
    half([0, 0, 1, 1]), // cheeks and nose
    half([0, 1, 0, 0]).map((v, c) => (c === 3 ? next() : v)), // mouth and jaw
    half([0, 0, 1, 1]), // shoulders
    half([0, 0, 0, 0]), // feet
  ]
  const cells = rows.map((r) => [...r, ...[...r].reverse()].map((v) => v === 1))
  const colors = personaColors(pubkey)
  return remember(spriteCache, pubkey, { cells, colors, eyeRow: 3 })
}
