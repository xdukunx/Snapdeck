# Live multicam preview

The iPad console's monitor has two preview tiers, switched with the
**Snap / Live / Off** chip in its top-right corner.

| | Tier 1: Snap | Tier 2: Live |
|---|---|---|
| What you see | OBS-style Multiview built from screenshots: Preview, Program and scene tiles | The real OBS Multiview (or Program) as video |
| Frame rate / latency | ~4 fps Program/Preview, scene tiles refresh in turn; ~150–300 ms | 30–60 fps, ~100–200 ms glass to glass on Wi-Fi |
| Extra software | None (uses OBS WebSocket `GetSourceScreenshot`) | go2rtc and ffmpeg (`pnpm go2rtc:setup`) |
| Load on the PC | Only while a deck has the monitor open on Snap; stops when the iPad sleeps | One H.264 encode on the GPU (NVENC / AMF / QSV) |
| Touch | Tap a scene tile to cue it (or take it without Studio Mode) | Transparent hitboxes over the video; tap a camera box to cue it |

Tally rings (green = Preview, red = Program) follow OBS on both tiers.

## Tier 1: nothing to install

Connect OBS (see the README). Open the console on the iPad, choose **Snap**.
Screenshots are only taken while a deck is subscribed, never faster than the
deck asked for, and frames are skipped for a device whose connection is backed
up, so a slow phone never slows down the others.

## Tier 2: go2rtc (GPU encode by default)

1. `pnpm go2rtc:setup` downloads go2rtc for Windows into `tools/go2rtc` and writes
   `tools/go2rtc/go2rtc.yaml` for this PC: the encoder is picked from the graphics card
   (NVIDIA → NVENC, AMD → AMF, Intel → QSV, otherwise x264 on the CPU) and the WebRTC
   candidates are set to this PC's Tailscale and LAN IPs. Needs ffmpeg in PATH
   (`winget install Gyan.FFmpeg`). Re-run with `-Force` to regenerate the config.
2. `pnpm go2rtc` starts it. http://127.0.0.1:1984 lists the streams; `test` plays a
   test pattern without OBS, handy for checking the iPad connection first.
3. Nothing to open by hand: when an iPad picks **Live**, Snapdeck asks OBS to open
   its windowed Multiview projector if it is not open yet. Keep that window open and
   not minimized; it can sit behind other windows (it is captured with Windows
   Graphics Capture, which reads the window itself, not the screen). If OBS runs in
   another language, set `MULTIVIEW_WINDOW` in `.env` to the projector's title.
4. `.env`: `WHEP_URL=http://127.0.0.1:1984/api/webrtc?src=hd`
   (`src=multiview` for the whole OBS Multiview, `src=test` for the test pattern).
5. `pnpm firewall` (adds UDP/TCP 8555), then restart Snapdeck.
6. On the iPad, choose **Live**. The dot next to it turns green when video plays.

### Live HD (default)

`WHEP_URL=...?src=hd`. The iPad monitor's top half is a real 30 fps video of
**Preview | Program at full 1280×720 each**; the bottom half is scene tiles from OBS
screenshots (two refreshed per round, so each updates about every second).

When an iPad picks Live, Snapdeck opens OBS's Preview and Program projectors if they
are not open, gives each exactly 1280×720 and parks them off-screen. OBS keeps
rendering them there and Windows Graphics Capture still reads them, so nothing
covers your desktop. Don't close or minimize them while Live is in use; if you do,
the next Live request opens them again.

Why not the OBS Multiview? It squeezes ten pictures into one 1280×720 frame, so
each scene tile is only about 320×180 before compression. Why not screenshots at
30 fps? About 300 screenshots a second (render, GPU readback, JPEG, base64) would
load OBS and the network far more than one hardware-encoded video.

`src=multiview` is still available for the whole Multiview as one picture.

### Sources in go2rtc.yaml

| Stream | Capture | Encode | Use when |
|---|---|---|---|
| `hd` (default) | Windows Graphics Capture of the Preview and Program projectors, side by side 2560×720 at 12 Mbit/s | GPU | Live HD |
| `multiview` | Windows Graphics Capture of the Multiview projector window (GPU; works when covered) | GPU | Whole Multiview as one picture (ffmpeg 8+) |
| `multiview_gdi` | gdigrab of the same window (copies the screen area, so it must stay uncovered) | GPU | Older ffmpeg only |
| `program` | OBS Virtual Camera | GPU | Program only, no Multiview |
| `test` | Test pattern | GPU | Checking the setup without OBS |

Measured on this PC (RTX 5060 Ti, ffmpeg 9): the real OBS Multiview arrives through
go2rtc at 1280×720; with the `test` stream the NVENC encoder sits at about 1% and
ffmpeg at about 5% of one CPU core.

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
| Black video | The projector window is minimized, or OBS titles it differently (set `MULTIVIEW_WINDOW`); check http://127.0.0.1:1984. |
| Taps hit the wrong camera | Set `multiview.layout` to match OBS. |
