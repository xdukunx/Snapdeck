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
| `pnpm go2rtc:setup` / `pnpm go2rtc` | Install / run go2rtc for the WebRTC live preview (GPU encode) |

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

## System control (Windows)

The server compiles a small helper (`apps/server/native/SnapdeckHelper.cs`) with the
`csc.exe` that ships with Windows (.NET Framework 4) on first start and keeps it
running. It handles:

| Action | How |
|---|---|
| Volume / mute, live slider sync | Core Audio on the default playback device; changes made on the PC show up on the deck within ~0.5 s |
| `system.desktop.switch` | Ctrl+Win+←/→ |
| `system.window.snap` | Win+←/→ for left/right (FancyZones takes over if "override Windows Snap" is on); maximize/minimize/restore act on the focused window directly |
| `system.window.layout` | `"1"`–`"9"` → FancyZones quick layout (Ctrl+Win+Alt+n, enable it in PowerToys); or any combo like `"ctrl+alt+k"` |
| `system.hotkey` | Any combo, e.g. `["win","shift","s"]`; media keys `playpause`, `nexttrack`, `volumeup`…; `["win","l"]` locks the PC |
| `system.app.launch` | Brings the app to the front if running, else starts it, using `config/apps.json` |
| Active window | Shown in state (`system.activeWindow`) and used by Auto Broadcast Mode |

Keys are injected like a real keyboard, so they go to whatever window has focus on the PC.
Windows blocks injected keys into windows running as Administrator.

`config/apps.json` is an allow-list: a deck can only start programs listed there, by id.
Both `decks.json` and `apps.json` hot-reload; a broken edit keeps the previous version
and shows the error as a toast on the decks.

Set `OS_ADAPTER=mock` in `.env` to simulate system actions (no keys sent, volume in memory).

## OBS (broadcast mode)

1. OBS → Tools → WebSocket Server Settings → Enable WebSocket server. Copy the password
   into `OBS_PASSWORD` in `.env` (or turn authentication off for a trusted PC).
2. Start Snapdeck. It connects to `OBS_URL` (default `ws://127.0.0.1:4455`) whenever OBS
   is running and reconnects on its own after OBS restarts.

| On the deck | OBS behaviour |
|---|---|
| Scene key | Studio Mode: cue to Preview (green tally). Otherwise: switch Program (red tally). |
| CUT | Preview → Program as a hard cut, whatever transition is selected (the selected one is restored). |
| MIX / DIP / WIPE / STING keys | Pick the OBS transition that AUTO and the T-bar use (built from your OBS transitions). |
| Rate keys (0.5 / 1 / 2 s) | Set the OBS transition duration. |
| T-bar | Drag to mix live; let go past 90% to take, lower to cancel. |
| FTB | Fade Program to black (an empty `FTB` scene is created in OBS on first use) and back. |
| Bus: 2 rows | Program row on top (tap = hard cut to air), Preview row below (tap = cue). |
| AUTO | Preview → Program with the selected transition (Fade, Stinger, …). |
| Stream / Record / Replay Buf / Studio keys | Toggle the output; the LED follows OBS's real state. |
| Save Clip | Saves the replay buffer. |
| Mixer | Mute and fader per audio source, on the same curve as the OBS mixer. |

**Auto Broadcast Mode** (`AUTO_BROADCAST`): `running` (default) flips decks that follow
the PC to Broadcast while OBS is open; `focused` only while OBS is focused or live
(with a 20 s grace period); `off` never. The Auto Lock key freezes the current mode.
The iPad is pinned to Broadcast by default, the iPhone follows the PC.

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

## Live preview

The iPad monitor shows a live Multiview with tap-to-switch:

- **Snap** (no setup): OBS screenshots, ~4 fps, only while a deck is looking.
- **Live** (go2rtc + ffmpeg): the real OBS Multiview over WebRTC at 30–60 fps with
  touch hitboxes laid over the video.

Setup and troubleshooting: [docs/live-preview.md](docs/live-preview.md).

## Status

| Phase | State |
|---|---|
| 1. Foundation and instant sync | Done |
| 1.5 Hardware-style UI | Done |
| 2. Windows system control, config hot reload | Done |
| 3. OBS switcher, mixer, Auto Broadcast Mode | Done (tested against a simulated OBS; needs a run with real OBS) |
| 4. Live preview (screenshots + WebRTC/WHEP) | Done (Tier 2 needs go2rtc set up; not yet tested end to end) |

Product direction and roadmap: [docs/PRODUCT.md](docs/PRODUCT.md).
