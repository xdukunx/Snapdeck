# Snapdeck

A local stream deck and broadcast switcher. A Node server on the Windows PC
controls the system (and OBS, from Phase 3); an iPhone or iPad runs the deck as
an installed full-screen web app.

```
apps/server      Fastify + WebSocket companion server (single source of truth)
apps/client      React PWA for iPhone / iPad
packages/shared  Protocol, state and deck types shared by both
config/decks.json  Deck layouts
```

## Quick start

```powershell
corepack enable
pnpm install
pnpm certs        # Tailscale HTTPS certificate (or: pnpm certs:mkcert)
pnpm build        # build the PWA
pnpm start        # serve it; prints a QR code and a pairing code
```

For development, `pnpm dev` runs the server and the Vite dev server together.
Vite serves the same certificate and proxies `/ws` and `/api` to the server, so
the phone can use either port without certificate errors.

Phone setup, pairing and troubleshooting: [docs/ios-setup.md](docs/ios-setup.md).

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Server (watch mode) + Vite dev server |
| `pnpm build` | Build the PWA into `apps/client/dist` |
| `pnpm start` | Run the server and serve the built PWA |
| `pnpm test` | Protocol, pairing and WebSocket sync tests |
| `pnpm typecheck` | Type-check every workspace |
| `pnpm certs` / `pnpm certs:mkcert` | Create the TLS certificate |
| `pnpm firewall` | Allow ports 7420 and 5173 on Private networks (admin) |
| `pnpm icons` | Regenerate the app icons |

## Deck keys (`config/decks.json`)

| Field | Meaning |
|---|---|
| `icon` | Lucide name (`globe`, `panel-left`, …) or a broadcast glyph (`sd:cut`, `sd:auto`, `sd:broadcast`, `sd:record`, `sd:replay`, `sd:studio`). The bundled set is listed in [icons.tsx](apps/client/src/components/icons.tsx); add an import there to use another Lucide icon. Any other text shows as-is (emoji works). |
| `accent` | Backlight and LED color for the key. |
| `led` | Lights the key in its accent while a state is true: `muted`, `autoSwitchLock`, `broadcast`. |
| `readout` | Small live badge: `volume` (e.g. `60%`) or `mode`. |
| `widget` | `touch-strip` (volume strip; `strip.step` sets the ± step, `0` hides it), `mode-toggle`, `auto-lock`. |
| `span` | `{ "cols": n }` to make an item wider. |

A key without an `action` renders but is disabled (the OBS keys stay that way until Phase 3).

Add `?demo` to the URL on the tablet console to fill it with fake OBS scenes; scene keys,
CUT and AUTO then work locally so the switcher can be tried without OBS.

## How sync works

- The client opens the WebSocket before React mounts and draws the last cached
  snapshot immediately, so a reopened app shows real buttons on its first frame.
- The server answers `HELLO` with one `STATE_SNAPSHOT`, then sends `STATE_PATCH`
  messages containing only the changed top-level slices.
- Buttons fire on `pointerdown`. The client predicts the result
  (`applyOptimistic` in `packages/shared`), and the server's patch arrives before
  its `ACTION_ACK`, which clears the prediction.
- iOS often leaves a dead socket that still looks open after sleep. On
  `visibilitychange`, `focus`, `pageshow` and `online`, the client reconnects at
  once or sends a probe `PING`; no reply within 600 ms forces a reconnect.

## Status

Phase 1 (foundation and sync) is done. Volume and mute run against an in-memory
mock; the other system buttons answer "arrives in Phase 2" until the Windows
adapter lands.
