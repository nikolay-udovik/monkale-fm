// `:help`, the full reference: Keys (global, then by page) and Commands. `?` is not this: it toggles the key labels (spec §28).
import type { ComponentChildren } from 'preact'
import { helpOpen } from '../core/store'
import { Badge, Kbd, Modal } from './kit'
import { COMMANDS, type CommandDef } from './commands'
import { chatPanelsOn } from '../social/panels'

/** `chat`: a row about the Station Room, dropped while the chat panels are hidden; `nochat`: its stand-in, shown only then. */
type KeyRow = [keys: string[], text: string, only?: 'chat' | 'nochat']

/** The rule that splits the two: shown at the top of the reference. */
export const HELP_RULE = 'Keys for everyday actions, :commands for things that need a value or happen rarely.'

export const KEY_SECTIONS: { title: string; rows: KeyRow[] }[] = [
  {
    title: 'Keys · everywhere',
    rows: [
      [['1', '2', '3'], 'pages: Discover, Library, Settings'],
      [['N'], 'Now playing: what plays, big, over the page you are on (N or Esc closes it; a click on the player bar opens it too)'],
      [['Tab', 'S-Tab'], 'next, previous page (Discover: query, list, map or filter column)'],
      [['[', ']'], 'previous, next tab of the page: Discover Search | Live, Library Favorites | Recent | Songs'],
      [['?'], 'show or hide the key labels: a badge with its key on every control. Window keys always show, in brackets before the title: [s] Stations, [m] Map, [i] Chat, [v] Visualizer, [e] Equalizer, [Tab] Filters, [/] search', 'chat'],
      [['?'], 'show or hide the key labels: a badge with its key on every control. Window keys always show, in brackets before the title: [s] Stations, [m] Map, [v] Visualizer, [e] Equalizer, [Tab] Filters, [/] search', 'nochat'],
      [['Esc'], 'hide the key labels, close, leave, back to NORMAL'],
      [[':'], 'command palette: every command with a description, filtered as you type (the Commands list, right)'],
      [['j', 'k', '↓', '↑'], 'move'],
      [['g', 'G'], 'top, bottom'],
      [['Ctrl-d', 'Ctrl-u'], 'half page'],
      [['Enter'], 'play the selected Station'],
      [['Space'], 'pause, resume'],
      [['s'], 'focus the Stations list (Discover, Library); from the map, chat or filters too'],
      [['S'], 'stop'],
      [['n', 'p'], 'next, previous in the queue'],
      [['+', '=', '-'], 'volume ±5 (zoom while the Discover map has focus)'],
      [['Alt-↑', 'Alt-↓'], 'volume ±5, also while typing'],
      [['M'], 'mute'],
      [['a'], 'toggle Favorite on the selected Station'],
      [['A'], 'add the playing Station to Favorites'],
      [['d'], 'remove the selected one from Favorites'],
      [['l'], 'like the song playing (Song log on): it is marked in Library → Songs'],
      [['y'], 'copy the link of the selected or playing Station'],
      [['Y'], 'copy its stream URL'],
      [['o'], 'open its homepage'],
      [['r'], 'refresh the last search (in Discover → Live: ask the relays for who is listening again)'],
      [['R'], 'Recording on or off'],
      [['v', 'V'], 'next, previous Visualizer'],
      [['c'], 'auto-cycle Visualizers'],
      [['D'], 'save the Visualizer on screen as your default: v and V only browse, this one is what Now playing opens with'],
      [['t', 'T'], 'next, previous Theme'],
      [['f', 'F'], 'full-screen Visualizer (f or Esc leaves)'],
      [['h'], 'in full screen: hide or show the side column (now playing, Station Room, modes) to keep only the Visualizer', 'chat'],
      [['h'], 'in full screen: hide or show the side column (now playing, modes) to keep only the Visualizer', 'nochat'],
      [['m'], 'the map: from any page, jump to it (s is the list, f the filters)'],
      [['f'], 'Discover: the filters (sort, country, genre, language…) in place of the map, the [f] Filters tab; again, the map'],
      [['→', '←'], 'Discover: from the Stations list to the filters (they open if the map was showing), and back to the list'],
    ],
  },
  {
    title: 'Keys · Discover',
    rows: [
      [['L'], "I'm feeling lucky: play a random music Station with a map location and 192 kbps or more, and fly the map to it (the [ ⚄ lucky ] button, or :lucky jazz to narrow it). It follows the search on screen: tags, country, language"],
      [['/'], 'search: focus the query. The right pane becomes the filter column (Sort, Country, Tags, Codec, Language, Bitrate). In the Library, / filters the list shown instead (Esc clears it)'],
      [['Esc'], 'leave searching: the map comes back, the results stay'],
      [['P'], 'the Station that plays, on the map: at its place, else its city or country (the [P] playing button; ▶ on a touch screen)'],
      [['Esc', 'Esc'], 'reset: clear the search and zoom the map out to the whole world (the [ × reset ] button)'],
      [['Tab', 'j', 'k', 'Enter'], 'filter column: Tab moves into it, j/k move, Enter or a click toggles the token'],
      [['Tab', '↑', '↓'], 'in the query: plain words offer the genres, countries and languages they match; Enter searches what you typed, ↓ then Enter takes a row, Tab adds a filter and stays (add another). Also completes #genre, cc:, lang:, codec:, br>=, sort:. ↑/↓ on an empty input walks the last 30 queries. All of it: Settings → Search guide, or :help search'],
      [['Backspace'], 'on an empty query: remove the last filter chip'],
      [['m', 'i'], 'Live: the right column is the small map (it follows the selected Station) over its chat: m gives the map the keys, i writes ([m] and [i] in the titles)', 'chat'],
      [['m'], 'Live: the right column is the map (it follows the selected Station): m gives it the keys', 'nochat'],
      [['Enter'], 'Live: Join the selected Station (your own Station shows `playing`: you are in its group, pinned first)'],
      [['r'], 'Live: refresh Presence on all relays (also every 2 minutes, when the tab is shown again and when the network is back); `:live refresh` does the same. The header shows `updated 12 s ago · relays 4/6`'],
      [['i', 'x'], 'chat: write, mute the selected Listener', 'chat'],
    ],
  },
  {
    title: 'Keys · Discover map (after m)',
    rows: [
      [['+', '-', 'z', 'Z'], 'zoom in, out'],
      [['←', '↑', '↓', '→'], 'pan (h and l pan sideways too)'],
      [['j', 'k'], 'step through the Stations in view'],
      [['Enter'], 'play the selected Station (else the one nearest the crosshair)'],
      [['0'], 'reset to the world view: the list shows the search results again'],
      [['s'], 'give the Stations list the keys (while zoomed in, it lists the Stations in view)'],
      [['[+] zoom', '[-] out', '[0] reset', '[s] list'], 'the buttons on the map; each shows its key'],
      [['wheel', 'drag', 'click', 'double-click'], 'zoom at the pointer, pan, select a Station, play it'],
    ],
  },
  {
    title: 'Keys · Now playing',
    rows: [
      [['m'], 'Map: where the Station is (its city or country when it has no coordinates), in place of the cover and details; m, Esc or close ✕ bring them back'],
      [['u', 'o'], 'Vote, Homepage (the buttons here). Favorite a, Share y, Record R and Full screen f work everywhere; their buttons are in the player bar'],
      [['e'], 'the Equalizer: opens over the Visualizer area (Esc closes it); drag the sliders, or h/l band, j/k gain, 0 reset, P next preset, E on/off'],
      [['s', 'r', 'd', 'x'], 'in the Equalizer: s name this curve as a ★ profile, r rename, d delete the focused profile, x export the profiles as a file'],
      [['v', 'V', 'c'], 'next, previous Visualizer mode (the panel is one of them: spectrum, waveform, stereo meters), auto-cycle. The same ‹ mode › · ★ · ⟳ auto controls sit in the Visualizer title'],
      [['f', 'F'], 'full screen (h hides its side column; i writes in its Station Room); on Discover f is the filters, F full screen', 'chat'],
      [['f', 'F'], 'full screen (h hides its side column); on Discover f is the filters, F full screen', 'nochat'],
      [['i'], 'write in the Station Room', 'chat'],
    ],
  },
  {
    title: 'Keys · Library',
    rows: [
      [['[', ']'], 'tabs: Favorites, Recent, Songs'],
      [['j', 'k'], 'move; the selected row opens its details'],
      [['Enter'], 'play'],
      [['a', 'd'], 'add, remove a Favorite'],
      [['Enter', 'y'], 'in Songs: copy the song (Artist - Title)'],
      [['l'], 'in Songs: like or unlike the song'],
    ],
  },
  {
    title: 'Keys · Settings',
    rows: [
      [['j', 'k'], 'pick a section'],
      [['Enter', 'l'], 'enter the section'],
      [['j', 'k', 'h', 'l'], 'in a section: move, change a value'],
      [['Enter'], 'toggle, run, edit'],
      [['x'], 'remove a relay or mute'],
      [['Esc'], 'back to the section list'],
      [['w', 'G'], 'Diagnostics (Log): follow on or off, jump to the end'],
      [['y'], 'Diagnostics (Log): copy the whole log, to paste into a message ([ copy log ])'],
    ],
  },
  {
    title: 'Keys · command line',
    rows: [
      [['↑', '↓'], 'move through the palette'],
      [['Tab'], 'take the highlighted command into the line; after the name, complete Themes, presets…'],
      [['Enter'], 'run the highlighted command (one that needs a value waits for it)'],
      [['Ctrl-p', 'Ctrl-n'], 'command history'],
      [['Ctrl-u', 'Ctrl-w'], 'clear, delete word'],
      [['Esc'], 'cancel'],
    ],
  },
]

/** The rows to show: the chat ones only while the chat panels are on screen, and their stand-ins only while hidden. */
export function visibleRows(rows: readonly KeyRow[], chat: boolean): KeyRow[] {
  return rows.filter(([, , only]) => only === undefined || (only === 'chat') === chat)
}

const GROUP_ORDER = ['Look and sound', 'Stations and search', 'Social and Account', 'Data', 'App']

function Section(props: { title: string; children: ComponentChildren }) {
  return (
    <section class="mr-help__sec">
      <h3>{props.title}</h3>
      {props.children}
    </section>
  )
}

function Legend() {
  return (
    <Section title="What the labels mean">
      <div class="mr-help__row">
        <span class="mr-help__keys">
          <Badge tone="accent2">EQ+VIZ</Badge>
        </span>
        <span class="mr-help__text">player bar: the EQ, Visualizers and Recording all work</span>
      </div>
      <div class="mr-help__row">
        <span class="mr-help__keys">
          <Badge tone="warn">AUDIO ONLY</Badge>
        </span>
        <span class="mr-help__text">it plays, but the EQ, Visualizers and Recording are unavailable for this Station</span>
      </div>
      <div class="mr-help__row">
        <span class="mr-help__keys tone-warn">⚠</span>
        <span class="mr-help__text">in a Station row: it did not play here last time (hover for the reason). Press play to try again; a success clears it</span>
      </div>
      <div class="mr-help__row">
        <span class="mr-help__keys tone-accent">◉</span>
        <span class="mr-help__text">Live (Discover): Stations other Listeners play now, with their country flags (Social mode). Join tunes you to one</span>
      </div>
    </Section>
  )
}

function CommandRow({ c }: { c: CommandDef }) {
  return (
    <div class="mr-help__row">
      <span class="mr-help__keys">
        <span class="tone-accent">{c.usage}</span>
        {c.aliases.length > 0 && <span class="tone-muted"> [{c.aliases.join(', ')}]</span>}
      </span>
      <span class="mr-help__text">{c.summary}</span>
    </div>
  )
}

export function Help() {
  if (!helpOpen.value) return null
  return (
    <Modal title="Help · keys and commands" wide onClose={() => (helpOpen.value = false)}>
      <div class="mr-help__rule">{HELP_RULE}</div>
      <div class="mr-help">
        <div class="mr-help__col">
          {KEY_SECTIONS.map((s) => (
            <Section title={s.title} key={s.title}>
              {visibleRows(s.rows, chatPanelsOn.value).map(([keys, text]) => (
                <div class="mr-help__row" key={keys.join('+') + text}>
                  <span class="mr-help__keys">
                    {keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </span>
                  <span class="mr-help__text">{text}</span>
                </div>
              ))}
            </Section>
          ))}
        </div>
        <div class="mr-help__col">
          {GROUP_ORDER.map((g) => (
            <Section title={`Commands · ${g}`} key={g}>
              {COMMANDS.filter((c) => c.group === g).map((c) => (
                <CommandRow c={c} key={c.name} />
              ))}
            </Section>
          ))}
          <Legend />
        </div>
      </div>
      <div class="mr-help__foot tone-muted">
        Press <Kbd>?</Kbd> anywhere to label every control with its key, <Kbd>:</Kbd> for the command palette. <Kbd>Esc</Kbd> closes this.
      </div>
      <div class="mr-help__foot tone-muted">
        Using Vimium or a similar vim extension? Exclude this site, or it will consume digits, / and j/k/m/… before the page sees them.
      </div>
    </Modal>
  )
}
