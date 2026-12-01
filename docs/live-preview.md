# Live multicam preview

The iPad console's monitor has two preview tiers, switched with the
**Snap / Live / Off** chip in its top-right corner.

| | Tier 1: Snap | Tier 2: Live |
|---|---|---|
| What you see | OBS-style Multiview built from screenshots: Preview, Program and scene tiles | The real OBS Multiview (or Program) as video |
| Frame rate / latency | ~4 fps Program/Preview, scene tiles refresh in turn; ~150–300 ms | 30–60 fps, ~100–200 ms glass to glass on Wi-Fi |
| Extra software | None (uses OBS WebSocket `GetSourceScreenshot`) | go2rtc (or MediaMTX) and ffmpeg |
| Load on the PC | Only while a deck has the monitor open on Snap; stops when the iPad sleeps | One H.264 encode (GPU encoders supported) |
| Touch | Tap a scene tile to cue it (or take it without Studio Mode) | Transparent hitboxes over the video; tap a camera box to cue it |

Tally rings (green = Preview, red = Program) follow OBS on both tiers.

## Tier 1: nothing to install

Connect OBS (see the README). Open the console on the iPad, choose **Snap**.
Screenshots are only taken while a deck is subscribed, never faster than the
deck asked for, and frames are skipped for a device whose connection is backed
up, so a slow phone never slows down the others.

## Tier 2: go2rtc

1. Run `powershell -ExecutionPolicy Bypass -File scripts/setup-go2rtc.ps1`. It downloads the
   latest go2rtc for Windows into `tools/go2rtc` and copies [go2rtc.yaml](go2rtc.yaml).
   Install ffmpeg if it says so (`winget install Gyan.FFmpeg`).
2. In OBS, right-click the preview → **Multiview (Windowed)**. Leave that window open
   (behind other windows is fine; minimized is not).
3. Edit `tools/go2rtc/go2rtc.yaml`:
   - `candidates`: the Tailscale and/or LAN IP of this PC (the iPad connects to these).
   - the `multiview` source: the projector's window title, and a GPU encoder if you have one.
4. Start go2rtc: `tools\go2rtc\go2rtc.exe -config tools\go2rtc\go2rtc.yaml`.
   http://127.0.0.1:1984 should list `multiview` and play it.
5. In `.env`: `WHEP_URL=http://127.0.0.1:1984/api/webrtc?src=multiview`
6. `pnpm firewall` (adds UDP/TCP 8555), then restart Snapdeck.
7. On the iPad, choose **Live**. The dot next to it turns green when video plays.

### Making the touch boxes line up

Set the layout that OBS uses (Settings → General → Multiview → Layout) in
`config/decks.json`:

```json
{ "version": 1, "multiview": { "layout": "top-8" }, "pages": { ... } }
```

Supported: `top-8` (OBS default: Preview/Program on top, 8 scenes below),
`bottom-8`, `top-18`, `top-24`. Scene boxes map to your scenes in OBS list
order, the same order OBS fills the Multiview.

### MediaMTX instead of go2rtc

Publish the Multiview to MediaMTX (for example with the same ffmpeg command,
`-f rtsp rtsp://127.0.0.1:8554/multiview`) and set
`WHEP_URL=http://127.0.0.1:8889/multiview/whep`.

### How it is wired

```
iPad ──HTTPS POST /api/whep (SDP offer, device token)──▶ Snapdeck ──▶ go2rtc :1984 (loopback)
iPad ◀──────────────── SDP answer ───────────────────── Snapdeck ◀──
iPad ◀═══════════ WebRTC media, UDP/TCP 8555 (LAN or Tailscale) ═══════════ go2rtc
```

Signaling stays on the Snapdeck origin, so the HTTPS page never makes a
mixed-content request and only paired devices can open a stream. go2rtc's API
listens on loopback only.

### Troubleshooting

| Symptom | Fix |
|---|---|
| "Is go2rtc / MediaMTX running?" | Start go2rtc; check `WHEP_URL`. |
| Dot stays amber, then "Media connection failed" | The iPad cannot reach port 8555: add the right IP to `candidates`, run `pnpm firewall`. |
| Black video | The projector window title is wrong or the window is minimized; check http://127.0.0.1:1984. |
| Taps hit the wrong camera | Set `multiview.layout` to match OBS. |
