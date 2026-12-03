<p align="center">
  <img src="docs/assets/banner.svg" alt="Snapdeck: stream deck and broadcast switcher for the iPhone and iPad you already own" width="100%">
</p>

<p align="center">
  <b>Turn an iPhone into a hardware-feel stream deck and an iPad into an OBS switcher</b><br>
  with tally lights, CUT / AUTO, a T-bar and a live multiview. No app store, no account, no cloud.
</p>

<p align="center">
  <img alt="Windows 10/11" src="https://img.shields.io/badge/PC-Windows%2010%2F11-0b0c0f?style=flat-square">
  <img alt="OBS WebSocket v5" src="https://img.shields.io/badge/OBS-WebSocket%20v5-0b0c0f?style=flat-square">
  <img alt="iOS Home Screen app" src="https://img.shields.io/badge/iPhone%20%2F%20iPad-Home%20Screen%20app-0b0c0f?style=flat-square">
  <img alt="Node 22+" src="https://img.shields.io/badge/Node-22%2B-0b0c0f?style=flat-square">
</p>

<br>

<table>
  <tr>
    <td width="68%"><img src="docs/assets/tablet-console.png" alt="iPad broadcast console: multiview with tally, scene bus, CUT and AUTO, transition keys and T-bar"></td>
    <td width="16%"><img src="docs/assets/phone-deck.png" alt="iPhone system deck: volume touch strip and keys"></td>
    <td width="16%"><img src="docs/assets/phone-broadcast.png" alt="iPhone broadcast page: scene keys with tally, CUT and AUTO, T-bar"></td>
  </tr>
  <tr>
    <td align="center"><sub>iPad · broadcast console</sub></td>
    <td align="center"><sub>iPhone · system deck</sub></td>
    <td align="center"><sub>iPhone · broadcast</sub></td>
  </tr>
</table>

<sub>Screenshots use the built-in demo data (<code>?demo</code>).</sub>

---

## Contents

[Why](#why) · [Features](#features) · [Quick start](#quick-start) · [Using it](#using-it) · [Switcher](#the-switcher) · [Live preview](#live-preview) · [Configuration](#configuration) · [Performance](#performance-on-the-pc) · [How it works](#how-it-works) · [Development](#development) · [Docs](#more-docs)

## Why

- **Feels like hardware.** Keys fire on touch-down, the UI updates before the PC answers, and a reopened app is live again in well under a second.
- **Nothing to install on the phone.** Scan a QR code, add to Home Screen, done. Works over the LAN or over Tailscale when the network isolates devices (campus, venues).
- **A real switcher, not just buttons.** Preview / Program tally, hard CUT, AUTO with your OBS transition, T-bar, fade to black, and a live multiview.
- **Local-first.** Everything runs on your PC. Config is plain JSON.

## Features

| | iPhone | iPad |
|---|---|---|
| **System deck** | Volume touch strip, virtual desktops, window snapping, FancyZones layouts, app launcher, hotkeys, media keys, lock PC | Same, in the Keys tab |
| **Broadcast** | Scene keys with tally, CUT / AUTO, T-bar, transition and rate keys, FTB, stream / record / replay, OBS mixer | Full console: monitor, scene bus (1 or 2 rows), sidebar with Transition / Graphics / Keys / Mixer, vertical T-bar |
| **Graphics** | Lower thirds you write and put on air from the phone, plus Downstream Keyer overlay scenes | Same, in the Graphics tab |
| **Live preview** | — | Snap (screenshots, no setup) or Live HD (30 fps WebRTC video) |
| **Auto mode** | Flips to Broadcast when OBS opens | Pinned to Broadcast by default |

## Quick start

> Needs Windows 10/11, Node 22+, OBS 30+ (for broadcast) and, for HTTPS without certificates on the phone, Tailscale.

```powershell
corepack enable
pnpm install
pnpm certs        # HTTPS certificate from Tailscale (or: pnpm certs:mkcert for LAN only)
pnpm build        # build the phone/tablet app
pnpm start        # prints a QR code and a 6-digit pairing code
```

1. On the iPhone or iPad, scan the QR code with the Camera app. Safari opens the deck, already paired.
2. **Share → Add to Home Screen**, open it, and type the pairing code once (iOS keeps the Home Screen app's storage separate from Safari).
3. For OBS: **Tools → WebSocket Server Settings → Enable**, and put the password in `.env` as `OBS_PASSWORD`. Restart Snapdeck.

Step-by-step with screenshots of the iOS menus: [docs/ios-setup.md](docs/ios-setup.md).

## Using it

| Where | What |
|---|---|
| Header pill | Page switch (System / Broadcast / Auto), connection and round-trip time, settings |
| Settings (⚙︎) | Device name, phone or tablet layout, Wake Lock status, load-to-live time, unpair |
| `https://localhost:7420/host` (on the PC) | Current QR code and pairing code |

The deck reconnects on its own when the phone wakes, the app is reopened or Wi-Fi comes back. If the PC restarts, decks reconnect without pairing again.

## The switcher

Turn on **Studio Mode** in OBS for the full workflow. New to switchers? Read the [switcher guide](docs/switcher-guide.md) first.

| Control | What it does |
|---|---|
| **Scene key** | Studio Mode: cue on Preview (green). Otherwise: straight to Program (red). |
| **CUT** | Preview → Program instantly, whatever transition is selected. |
| **AUTO** | Preview → Program with the selected transition. The key shows which one and how long. |
| **MIX · DIP · WIPE · STING** | Pick the OBS transition (Fade, Fade to Color, Swipe/Slide/Luma, Stinger). Changes it in OBS too. |
| **Rate 0.5 / 1 / 2 s** | Transition duration (off for fixed-length ones like Stinger). |
| **T-bar** | Drag to mix live in OBS. Let go past 90% to take, lower to cancel. |
| **FTB** | Fade Program to black and back. First use creates an empty `FTB` scene in OBS. |
| **2-row bus** (iPad) | Program row on top (hard cut to air), Preview row below (cue). |
| **Stream · Record · Replay · Studio** | Toggle the output; LEDs follow OBS. **Save Clip** saves the replay buffer. |
| **Mixer** | Mute and fader per audio source, on OBS's fader curve. |

### Graphics: lower thirds

Snapdeck draws its own lower thirds. Write names and titles on the iPad or iPhone, tap one to put it on air, tap it again (or **Hide**) to take it off. Pick a look (**Line**: logo, accent rule and text that slides out from behind it; **Strap**: solid blocks; **Card**: a white card), the colour, an optional auto-hide time, and add your logo from Photos or Files. Everything is saved on the PC in `data/`.

**Setup is one tap.** The first time, the Graphics tab shows **Set up in OBS**. It creates a `Snapdeck Graphics` scene with a browser source that loads `http://127.0.0.1:7419/overlay`, then adds that scene, locked, on top of every scene. The graphics then stay on screen through cuts and transitions. Scenes you make later get it automatically. If one ever loses it, the tab names the scene and offers **Add to all**. The overlay page is served on loopback only (`OVERLAY_PORT`); open it with `?photo&demo&style=line` in a browser to preview a look.

Using the [Downstream Keyer](https://github.com/exeldro/obs-downstream-keyer) plugin? Its scenes (timer, logo…) appear under **Overlay scenes** as on/off keys with an on-air LED that comes live from the plugin.

Scenes on a keyer are treated as overlays, so they drop off the camera bus. A deck key can toggle a keyer directly:

```json
{ "id": "lower-third", "label": "Lower 3rd", "icon": "layers",
  "action": { "type": "obs.dsk.toggle", "dsk": "DSK 1", "scene": "Lowerthird" } }
```

**Auto Broadcast Mode** (`AUTO_BROADCAST`): `running` switches decks that follow the PC to Broadcast while OBS is open; `focused` only while OBS is focused or live (20 s grace); `off` never. The **Auto Lock** key freezes the current mode.

## Live preview

The iPad monitor has a **Snap · Live · Off** switch.

| | Snap | Live HD |
|---|---|---|
| Picture | Preview, Program and scene tiles from OBS screenshots | Preview and Program as **real video, 1280×720 each**, scene tiles from screenshots |
| Smoothness | ~4 fps | 30 fps, ~100–200 ms behind OBS |
| Setup | none | `pnpm go2rtc:setup` once, then `pnpm go2rtc` |

For Live HD, Snapdeck opens OBS's Preview and Program projectors itself, sizes them to exactly 1280×720 and parks them off-screen. They are captured with Windows Graphics Capture (so nothing covers your desktop) and encoded on the GPU (NVENC, AMF or QSV, picked automatically). Details and troubleshooting: [docs/live-preview.md](docs/live-preview.md).

## Configuration

<details open>
<summary><b><code>.env</code></b> (copy from <code>.env.example</code>)</summary>

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `7420` | Server port (HTTPS when a certificate exists) |
| `TLS_MODE` | `auto` | `auto` · `tailscale` · `mkcert` · `custom` · `none` |
| `OBS_URL` / `OBS_PASSWORD` | `ws://127.0.0.1:4455` / — | OBS WebSocket |
| `AUTO_BROADCAST` | `running` | `running` · `focused` · `off` |
| `WHEP_URL` | go2rtc `src=hd` | Live preview source; `src=multiview` for the OBS Multiview picture, empty to turn off |
| `FTB_SCENE` / `FTB_MS` | `FTB` / `1000` | Fade-to-black scene and length |
| `OS_ADAPTER` | `auto` | `mock` simulates system actions (no keys sent) |
| `PAIR_CODE_TTL_MIN` | `10` | Minutes before the pairing code rotates |

</details>

<details>
<summary><b><code>config/decks.json</code></b> · deck layouts (hot-reloaded)</summary>

Each key has a `label` and an `action`, plus optional styling:

| Field | Meaning |
|---|---|
| `icon` | Lucide name (`globe`, `panel-left`, …) or a broadcast glyph (`sd:cut`, `sd:auto`, `sd:broadcast`, `sd:record`, `sd:replay`, `sd:studio`). The bundled set is in [icons.tsx](apps/client/src/components/icons.tsx). Any other text shows as-is. |
| `accent` | Backlight / LED colour |
| `led` | Light the key while true: `muted`, `autoSwitchLock`, `broadcast`, `obsConnected`, `streaming`, `recording`, `replayBuffer`, `studioMode`. Keys with an `obs.dsk.toggle` action light up by themselves while their scene is on air. |
| `readout` | Live badge: `volume` or `mode` |
| `widget` | `touch-strip` (`strip.step` sets ± step), `mode-toggle`, `auto-lock` |
| `span` | `{ "cols": n }` for wider items |

A broken edit keeps the previous version and shows the error as a toast on the decks.

</details>

<details>
<summary><b><code>config/apps.json</code></b> · programs a deck may start (hot-reloaded)</summary>

An allow-list: decks send an app id, never a command line. Each entry can `focus` running processes by name and otherwise `launch` a command (`%VARS%` expanded).

</details>

<details>
<summary><b>System actions on Windows</b></summary>

| Action | How |
|---|---|
| Volume / mute | Core Audio on the default playback device; PC-side changes reach the deck within ~0.5 s |
| `system.desktop.switch` | Ctrl+Win+← / → |
| `system.window.snap` | Win+← / → (FancyZones takes over if it overrides Windows Snap); maximize / minimize / restore on the focused window |
| `system.window.layout` | `"1"`–`"9"` → FancyZones quick layout (Ctrl+Win+Alt+n); or any combo like `"ctrl+alt+k"` |
| `system.hotkey` | Any combo, media keys (`playpause`, `nexttrack`, …); `["win","l"]` locks the PC |
| `system.app.launch` | Brings the app forward if running, else starts it |

Keys go to whatever window has focus on the PC. Windows blocks injected keys into windows running as Administrator.

</details>

## Performance on the PC

Measured on the development PC (32-thread CPU, RTX 5060 Ti) with OBS running, an iPad on **Live HD** and an iPhone connected:

| Process | CPU (whole machine) | RAM | Notes |
|---|---|---|---|
| Snapdeck server | ~0% | ~100 MB | Node; idles between events |
| Windows helper | ~0.3% | ~30 MB | Polls volume / focused window every 0.4 s, every 2 s when no deck is connected |
| go2rtc | ~0.1% | ~90 MB | WebRTC relay |
| ffmpeg (Live HD) | ~1.1% | ~330 MB | Window capture + side-by-side; **only runs while an iPad has Live open** |
| GPU | 6% total, NVENC 2–3% | | 2560×720 at a steady 30 fps |
| OBS (extra) | ~0.4% | | Screenshots for Snap / scene tiles, only while a deck is looking |

All together under **2.5% CPU**. Without Live HD it is well under 1%. On the iPad, the video is decoded by the hardware decoder; the screen being kept awake is the main battery cost.

## How it works

```mermaid
flowchart LR
  subgraph Phone["iPhone / iPad · Home Screen app"]
    UI["React deck<br/>optimistic UI"]
  end
  subgraph PC["Windows PC"]
    S["Snapdeck server<br/>Fastify + WebSocket"]
    H["Windows helper<br/>Core Audio · SendInput"]
    O["OBS Studio"]
    G["go2rtc + ffmpeg<br/>NVENC"]
  end
  UI <-- "WSS: snapshot, patches, actions" --> S
  S <--> H
  S <-- "OBS WebSocket v5" --> O
  UI -- "WHEP offer (HTTPS)" --> S --> G
  O -. "projector windows" .-> G
  G == "WebRTC video" ==> UI
```

- The app opens its WebSocket before React mounts and shows the last cached state on the first frame; the server answers with one snapshot, then sends only changed slices.
- Keys fire on `pointerdown` and the result is predicted locally; the server's patch arrives before its acknowledgement.
- iOS often leaves a dead socket after sleep, so on wake the app reconnects at once or proves the link with a ping (600 ms timeout).
- A small C# helper, compiled on first start with the `csc.exe` that ships with Windows, handles audio, keys and windows without native npm modules.

## Development

```powershell
pnpm dev          # server (watch) + Vite dev server with the same certificate
pnpm test         # protocol, pairing, sync, Windows, OBS and preview tests
pnpm typecheck
```

| Command | What it does |
|---|---|
| `pnpm certs` · `pnpm certs:mkcert` | Create the TLS certificate |
| `pnpm firewall` | Open TCP 7420/5173 and UDP/TCP 8555 on Private networks (asks for admin) |
| `pnpm go2rtc:setup` · `pnpm go2rtc` | Install / run go2rtc for Live HD |
| `pnpm icons` | Regenerate the app icons |

```
apps/server       Fastify + WebSocket server, Windows helper, OBS bridge, preview
apps/client       React app for iPhone / iPad
packages/shared   Protocol, state and deck types
config/           decks.json, apps.json
docs/             setup guides, go2rtc config, product brief
```

## More docs

| | |
|---|---|
| [docs/ios-setup.md](docs/ios-setup.md) | Certificates, pairing, Home Screen, troubleshooting |
| [docs/live-preview.md](docs/live-preview.md) | Snap and Live HD in depth, go2rtc sources |
| [docs/switcher-guide.md](docs/switcher-guide.md) | Preview / Program, CUT vs AUTO, hardware-switcher terms |
| [docs/VERIFY.md](docs/VERIFY.md) | Checklist for testing on real devices |
| [docs/PRODUCT.md](docs/PRODUCT.md) | Product direction and roadmap |
