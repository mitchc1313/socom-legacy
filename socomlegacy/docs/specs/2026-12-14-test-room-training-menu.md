# Test-room Training menu

2026-12-14. A **browser addition** with no original (`TRAINING_ADAPTATION`, product track). SOCOM II has no training
menu. This note is not a research note and claims no parity level. The menu starts and stops the test room's practice
modes through their own calls and changes nothing any of them does.

The code is `packages/viewer/src/training/`. The test room (`packages/viewer/src/main.ts`) is the only page that mounts
it, and not in a replay frame (`REPLAY_WORLD`).

## Why

The target range (`2026-12-11-test-room-aim-trainer.md`) and grenade practice (`2026-12-13-test-room-grenade-practice.md`)
were written apart and both took **F4**, so one key press started both. And neither could be started from a pad or a
touch screen. The menu takes F4 for itself, and each mode keeps its panel button.

## How to open it

- **Keyboard:** F4. F4 again, or Escape, closes it.
- **Pad:** hold **Select**, then press **Start**. The START menu never sees that Start: while the Training menu has the
  pad, `padFrame` gives the START menu and the game no button (`down.clear()`), and counts it as a screen over the game
  (the `menu` of `padFrame`). Start pressed first, then Select, opens the START menu as usual.
- **Touch screen** (`touch.ts` `touchDevice`): a *Training* button at the top of the screen.
- **Mouse:** the side panel's *Training (F4)* button. Opening the menu lets go of a captured mouse.

Inside it: the arrows or W/S (the d-pad) move, Enter or Space (Cross) chooses, Escape or Backspace (Circle, Triangle,
Start) closes. While it is open, every key but the function keys is the menu's and reaches no other listener.

## The entries

| Entry | Starts |
|---|---|
| Target range | the aim trainer with its panel's choices |
| Grenade practice | grenade practice on its own (the offline room stood down, the page fills the pouch) |
| Grenades at the range | the range's grenade drill with the room keeping the pouch full, and grenade practice live over it |
| Stick lab | the stick lab with its panel's choices ([`2026-12-15-test-room-stick-lab.md`](2026-12-15-test-room-stick-lab.md)) |
| Target tracking | target tracking with its panel's choices ([`2026-12-29-test-room-target-tracking.md`](2026-12-29-test-room-target-tracking.md)) |
| Zombies | the zombies' waves; Crossroads (MP72) only |
| Stop training | stops whatever runs |

One mode at a time: choosing an entry stops the one running first. Choosing the running entry stops it. A refusal (in a
match, not in walk mode, not on Crossroads) keeps the menu open with the mode's own reason. Zombies load their pack
first, so the menu closes at once and opens again with a reason if the start does not take.

The same holds outside the menu: zombies' start ends the range and practice; practice's start (on its own) ends a
zombies run and the range; the range's start ends a zombies run and practice on its own.

## Evidence

Unit tests only, in jsdom: `test/training/menu.test.ts` (the rows, the cursor, choosing, refusals, the keys, the pad's
chord and buttons, the touch button), `test/training/modes.test.ts` (each entry over fakes of the modes), and the text
pins of the wiring in `test/training/wiring.test.ts`, `test/matchArmory.test.ts` and `test/matchMount.test.ts` (the menu
line of `padFrame`). The menu has not yet been opened in a rendered browser run, and the pad chord has not been tried
on a real pad.
