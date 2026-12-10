# Local QA lab

A fully local setup to test Social mode (Presence, Station Rooms, chat) with no public relays.

- `scripts/lab-relay.ts` is an in-memory Nostr relay on `ws://127.0.0.1:7777` (NIP-01, NIP-11, NIP-40, replaceable and ephemeral kinds).
- `src/lab/` points the Nostr transport at that relay. It loads only on the dev server with `?lab`, and is not part of production builds. The override lives in `src/core/lab.ts` (`labConfig.relays`) and is never saved into settings.

## Commands

| Command | What it does |
| --- | --- |
| `task lab:up` | Start the relay and the dev server (both in the background) and print the URLs |
| `task lab:down` | Stop both by pid file |
| `task lab:status` | Show what runs |
| `task lab:check` | Verify a relay round trip (store, replace, ephemeral kinds, bad signature, NIP-11) |
| `task lab:relay` / `lab:dev` | The individual steps |

Pid files and logs are in `.lab/` (`relay.log`, `relay.out`, `dev.log`, `*.pid`). The relay keeps events in memory only, so `lab:down` clears them.

Open both origins for two separate Listeners with separate storage (each gets its own Account and Persona):

- `http://localhost:5199/?lab`
- `http://127.0.0.1:5199/?lab`

A `[LAB]` badge shows in the status line and the tab title. Ports used: 7777, 5199.

The relay also serves its stored events as JSON at `http://127.0.0.1:7777/_events`.
