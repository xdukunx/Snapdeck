# Snapdeck: product brief

*Draft, December 2026. Hypotheses are marked as such; none have been tested with users yet.*

## One line

Turn the iPhone and iPad you already own into a hardware-feel stream deck and a
broadcast switcher with tally lights and a live Multiview, with no app store,
no subscription and no cloud.

## The problem

- **Creators and small production teams** want physical-feeling controls
  (scene switching, mute, record) but hardware decks and switchers cost real
  money and add another box to carry, power and configure.
- **Phone deck apps** exist, but they are typically installed apps tied to a
  vendor ecosystem, and most stop at buttons: no Preview/Program tally, no
  live view of the cameras, no proper CUT/AUTO workflow.
- **Volunteer crews** (campus media, churches, schools, community events)
  rotate people constantly. Every extra install, account or licence is
  friction on show day.

## What Snapdeck does differently

| | Snapdeck |
|---|---|
| Install on the phone | None: scan a QR code, add to Home Screen. |
| Feel | Fires on touch-down, optimistic UI, reopens and reconnects in well under a second. |
| Broadcast | Real Studio Mode workflow: tap to cue (green tally), CUT/AUTO to take (red tally), OBS mixer, stream/record/replay with live LEDs. |
| See the cameras | Live Multiview on the iPad: screenshots with zero setup, or WebRTC at 30–60 fps with tap-to-switch hitboxes. |
| Works anywhere | LAN, or Tailscale when the network isolates devices (campus, venues, hotels). |
| Data | Local-first: nothing leaves the PC; config is plain JSON. |
| Daily use | The same deck drives Windows: volume, virtual desktops, FancyZones layouts, apps, hotkeys; flips to Broadcast automatically when OBS opens. |

## Who it is for (in order of focus)

1. **Small live-production teams** (campus media, churches, schools, local
   events) running OBS with 2–6 cameras. They need a switcher surface and
   tally that volunteers learn in minutes. *Wedge:* "an ATEM-style switcher on
   the iPad you already have."
2. **Solo streamers and educators** who record or stream from one PC and want a
   deck on their phone. Large audience, price-sensitive, word-of-mouth driven.
3. **Knowledge workers** who want a macro pad for Windows. Nice to have, not the
   focus: crowded and hard to monetise on its own.

## Competitive landscape (qualitative)

| Alternative | Strength | Where Snapdeck wins |
|---|---|---|
| Hardware stream decks | Physical keys, big ecosystem | Zero hardware, live Multiview, tally, works with devices already owned |
| Vendor phone deck apps | Polished, large plugin libraries | No install, no account, broadcast switcher depth |
| Bitfocus Companion | Free, open source, huge device support, broadcast-grade | Far simpler setup for OBS-only teams; designed-for-touch UI with live preview |
| Touch Portal / Macro Deck | Flexible, free tiers | Broadcast workflow and tally are first-class, not a plugin |
| Hardware video switchers | True hardware switching | Software-only and far cheaper for OBS-based productions |

Takeaway: do not fight the deck apps on plugin count. Win on **"OBS production
surface for small teams, set up in three minutes."**

## Business model (hypothesis to test)

Open-core:

- **Free:** System deck, OBS switching and tally on one device, screenshot preview.
- **Pro (one-time licence per PC):** WebRTC Multiview, multiple decks/profiles,
  multi-page layouts, deck editor, plugins.
- **Crew (per venue, yearly):** several operator iPads with roles, **tally-only
  mode for camera operators' phones**, show profiles, priority support.

Why one-time for Pro: the target users dislike subscriptions for local tools;
recurring revenue comes from Crew, where value is ongoing (multiple operators,
support on show days). Price points are deliberately not set here: test two
bands with the first 20 teams before committing.

## Biggest risks

| Risk | Mitigation |
|---|---|
| iOS limits for Home Screen apps (sleep, Wake Lock on older iOS) | Instant reconnect already built; document iOS 18.4+ for Wake Lock; keep a native shell as a later option. |
| Setup friction (certificates, firewall, go2rtc) | Ship a signed Windows installer with a tray app that does certs, firewall and go2rtc for the user. |
| Windows only | macOS adapter next (the OSAdapter interface is already split out). |
| OBS dependency | OBS is free and dominant for this segment; vMix/Companion bridges later if demand appears. |

## Roadmap: next 90 days

1. **Installer + tray app** (Windows): one-click setup, autostart, update channel,
   go2rtc bundled. Target: QR scanned within 3 minutes of download.
2. **Tally-only mode** for camera operators' phones: full-screen red/green,
   haptics on take. Cheap to build on the existing state sync; very high value
   for crews, and the clearest reason for teams to pay.
3. **Deck editor** on the PC (drag keys, pick icons) instead of hand-editing JSON.
4. **Multi-page decks and profiles** per show.
5. **macOS adapter**.
6. **Plugins**: Spotify/media, Discord mute, Home Assistant.

## What to measure

- Time from download to first successful press (target: under 3 minutes).
- Week-1 retention of paired devices.
- Share of sessions that use Broadcast mode (signal for the production segment).
- For Crew pilots: devices per venue, and whether teams use it on a real show day.

## Next step

Recruit 5 pilot teams (campus media first: easiest to reach), watch one live
show each, and fix whatever makes an operator hesitate.
