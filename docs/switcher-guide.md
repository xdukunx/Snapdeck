# Switcher guide

How Preview, Program, CUT, AUTO and transitions work in Snapdeck + OBS, and how
they map to a hardware vision mixer.

## Preview and Program

| | Colour | Meaning |
|---|---|---|
| **Program (PGM)** | red | What is on air: what viewers and the recording see. |
| **Preview (PVW)** | green | The next shot, ready to check. Not on air yet. |

The LED bar on every scene key, the scene tiles and the monitor all use these
colours. Tapping a scene puts it on **Preview**; it goes on air when you press
**CUT** or **AUTO**. This needs **Studio Mode** in OBS (the **Studio** key on the
deck turns it on).

Without Studio Mode there is no Preview: a tap sends the scene straight to air
with the selected transition, and CUT / AUTO are disabled.

## CUT and AUTO

| | CUT | AUTO |
|---|---|---|
| What happens | Preview replaces Program on the next frame | Preview replaces Program with the selected transition |
| Transition | Always a hard cut, whatever is selected (your selection is restored) | Whatever is selected in OBS or on the deck, for its duration |
| Use it for | Camera changes in a conversation or Q&A, cutting on the beat | Starting soon / BRB, moving to slides, changing segment |

"Auto" means the switcher runs the transition to the end by itself, instead of
your hand moving the T-bar.

## Choosing the transition

The transition keys (iPad: **Transition** tab; iPhone: under CUT / AUTO) are built
from the transitions you have in OBS. Picking one changes it in OBS too.

| Key | OBS transition |
|---|---|
| **MIX** | Fade |
| **DIP** | Fade to Color |
| **WIPE** | Swipe, Slide, Luma Wipe |
| **STING** | Stinger |
| **Rate 0.5 / 1 / 2 s** | Transition duration (fixed-length transitions such as Stinger ignore it) |

## T-bar and fade to black

- **T-bar**: drag to mix Preview into Program live. Let go past 90% to take it to
  air; anywhere lower cancels and springs back. It works with adjustable
  transitions (Fade, Swipe…), not Cut or Stinger.
- **FTB**: fades Program to black and the key blinks. Press again to come back to
  what was on air. The first press creates an empty scene named `FTB` in OBS.

## Hardware switcher, OBS and Snapdeck

| Hardware term | In OBS | In Snapdeck |
|---|---|---|
| Program bus | Program column in Studio Mode | Red LED on scene keys; Program row in the 2-row bus |
| Preview bus | Preview column in Studio Mode | Tap a scene key (green LED) |
| CUT · AUTO | Transition button | CUT · AUTO keys |
| Transition style · Rate | Scene Transitions dock | MIX / DIP / WIPE / STING · Rate keys |
| T-bar | Studio Mode T-bar | T-bar on the iPad and iPhone |
| FTB | Empty scene + fade | FTB key |
| Multiview | Multiview projector | iPad monitor (Snap or Live HD) |
| Tally | Plugins / WebSocket | Red / green on keys, tiles and monitor |

## A typical show

1. **Before the start**: Program on *starting soon*. Pick **MIX** and **1 s**.
2. **Opening**: tap the speaker's camera (green), check it on Preview, press **AUTO**.
3. **During the talk**: tap another camera, press **CUT** for quick changes.
4. **Break**: tap *BRB*, press **AUTO**. Press **AUTO** again to come back: the
   previous scene is waiting on Preview.
5. **End**: **FTB**, then stop the stream or recording from the deck.
