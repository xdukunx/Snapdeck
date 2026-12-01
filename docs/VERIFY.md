# Verification checklist (real devices)

Everything below was built and unit-tested on the PC, and checked in a desktop
browser at iPhone/iPad sizes. These steps cover what only real hardware can show.
Tick them in order; each one assumes the previous worked.

## 0. Start

```powershell
pnpm install
pnpm build
pnpm start
```

The banner should say `HTTPS (tailscale)`, `OS adapter: windows`, and print a QR code.
If phones cannot connect at all: `pnpm firewall` (admin prompt), and check the Tailscale
app is connected on the phone.

## 1. iPhone: sync and feel (Phase 1)

- [ ] Scan the QR with the Camera app → Safari opens the deck, already paired.
- [ ] Share → Add to Home Screen → open it → type the 6-digit code once.
- [ ] Keys react on touch-down; pressed look is instant.
- [ ] Lock the phone for 1 minute, unlock: the deck shows "Live" again within a second.
- [ ] Settings (⚙︎) → Wake lock says "On" (needs iOS 18.4+ in the Home Screen app).

## 2. Windows control (Phase 2)

- [ ] Drag the touch strip: PC volume follows. Change volume on the PC: the strip follows.
- [ ] Tap the speaker on the strip: PC mutes, strip turns red.
- [ ] Prev/Next Desk switch virtual desktops (create a second desktop first: Win+Ctrl+D).
- [ ] Snap Left/Right, Maximize, Minimize act on the focused PC window.
- [ ] Browser / Terminal / OBS keys bring the app forward, or start it.
- [ ] Edit a label in `config/decks.json` and save: the deck updates and shows "decks.json reloaded".

## 3. OBS (Phase 3)

- [ ] OBS → Tools → WebSocket Server Settings → enable; put the password in `.env`
      as `OBS_PASSWORD`; restart Snapdeck.
- [ ] Open OBS: the iPhone flips to Broadcast by itself (Auto Broadcast = running).
- [ ] Enable Studio Mode: tap a scene key → green tally; CUT → it goes red (on air).
- [ ] AUTO uses your selected transition (e.g. Fade); CUT is always a hard cut.
- [ ] Stream/Record keys light up when OBS is live/recording.
- [ ] Mixer tab (iPad) / mixer section (iPhone): mute and faders match OBS.
- [ ] Close OBS: decks return to System and show "OBS disconnected".

## 4. Live preview (Phase 4)

- [ ] iPad console → monitor chip **Snap**: Preview/Program/scene tiles update a few times a second.
- [ ] Tap a scene tile: it is cued (green).
- [ ] Tier 2 (go2rtc is installed, `.env` already points at it): run `pnpm go2rtc`, open
      OBS → right-click preview → Multiview (Windowed), then **Live** on the iPad → video plays,
      dot turns green, tapping a camera box switches OBS.
- [ ] If the Live picture is black: switch `WHEP_URL` to `src=test`; if the test pattern plays,
      the window capture is the problem (see "Sources" in [live-preview.md](live-preview.md)).
- [ ] Leave Live running ~15 min: note how warm the iPad gets and the CPU/GPU load in Task Manager.

## If something fails

Note the step number and what the deck or the server window said; the server
log line plus the step is enough to reproduce it.
