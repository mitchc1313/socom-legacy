# Test-room stick lab

2026-12-15. A **browser addition** with no original (`STICK_LAB_ADAPTATION`, product track), like the target range
([`2026-12-11-test-room-aim-trainer.md`](2026-12-11-test-room-aim-trainer.md)). SOCOM II has no stick tester. This
note is not a research note and claims no parity level. Every number below is the lab's own choice, made for practice.
None of them reaches the game's own rules.

The code is `packages/viewer/src/stickLab/`. The test room (`packages/viewer/src/main.ts`) is the only page that mounts
it, and never in a replay frame (`REPLAY_WORLD`). The front end does not import it.

## Why

The look stick's preset decides most of how aiming feels, and the three presets differ a lot. These figures come from
the game's own look law (`look.ts` `stickFacts` through `lookStickOf`, `stickCurve`, `maxYawRateOf`, `rampPerSecondOf`):

| Preset | Dead zone (per axis) | Turn at full push | Turn at half push | Wind-up from rest |
|---|---|---|---|---|
| RECRUIT (the default) | 30% | 128°/s | 8°/s | 0.42 s |
| SAILOR | 16% | 162°/s | 30°/s | 0.28 s |
| SEAL | 16% | 197°/s | 37°/s | 0.26 s |

A player cannot tell from the OPTIONS screen which of these suits them. The lab runs the same drills on each preset and
shows the results side by side.

## What is the game's own, unchanged

- **The settings under test.** Only the three presets, using the words CONTROLLER OPTIONS' own choice gives
  (`lookStickOf(n, null)`, `FUN_002da6c0` through the options' sliders, OT.R72), plus the player's own stick as stored
  (a CUSTOM one).
- **The look law.** The lab puts one of those sticks on the camera through `FlyCamera.setLookOptions({ stick })`, the
  same call `matchOptions` makes when the stored option changes. It moves no view, adds no curve, speed or zone, and
  reads the view only through the reticle's own ray (`walk.aim()` from the drawn camera).
- **Saving a choice.** The results screen's *Use SAILOR* button calls the options' own `setStickPreset`
  (`modern/settings/store` `cardOptionStore`), the path the console's CONTROLLER OPTIONS row takes.

While a run is on, the stick has the preset under test. When the run ends, is stopped, or a new map loads, the lab
gives back the stick the options store (`playOptions.current().stick`). If something else changes the stick mid-run
(a stored option changed), the lab puts the preset under test back on the next frame.

## What is the lab's own (`STICK_LAB_ADAPTATION`)

- **The rings.** Each ring is drawn in the scene over the world (no depth test) at a fixed angle from where the player
  looked when the drill started. Its height is levelled to within 10° of the horizon, so every ring stays inside the
  prone pitch limits. A ring's size is an angle: large 3°, medium 1.5°, small 0.75°. When the ring is more than 20° off
  the reticle, an arrow points the way.
- **The flick drill** (`drills.ts` `FLICK_TARGETS`). The same 16 turns on every run, 8° to 90°, both ways, some up and
  down: five small (under 20°), five medium (20–45°) and six large. A ring counts after the reticle stays on it for 0.3 s.
  A ring not taken in 4 s is a miss.
- **The tracking drill.** The ring holds still for 1 s, then moves 11.2 s on a fixed path. It turns back seven times,
  bobs 3° up and down, and ends where it began. Its speed is 15, 25 or 40°/s.
- **A comparison** runs flicks then tracking on RECRUIT, SAILOR and SEAL, plus the player's own setting when it is none
  of them. A 2.5 s intro names each setting and its figures before its drills start. *Flicks only* and *Tracking only*
  run one setting. A run on "yours" counts as the preset the player's stick is, if it is one.
- **The measures** (`measure.ts`), from the reticle's aim each frame and the look stick's push (`padRaw` of the merged
  look pair; none without a pad):
  - per flick: time to reach the ring, time to settle on it, and time to take it;
  - per flick: how far the view went past the ring along the turn (overshoot, in degrees and as a share of the turn);
  - per flick: corrections, meaning changes of direction past 3°/s;
  - per flick: when the view started moving (past 5°/s), and how long after the thumb moved the stick past 8%;
  - per flick: the share of the flick the stick spent at the rim (95% or more);
  - tracking: the share of time on the ring, the mean error, and how far ahead of or behind the ring along its motion.
- **The advice** (`advice.ts` `ADVICE`). Each rule reads a setting's numbers:
  - big turns with the stick at the rim 50% or more of the time and still slower than 1.2 s read as *too slow*;
  - small turns 40% or more past the ring, or 1.5 corrections or more on average, read as *too fast*;
  - a stick-to-view delay of 0.12 s or more reads as *slow start* (the dead zone and the wind-up);
  - tracking on the ring under 40% reads as *trailing* when the player is behind by at least the ring's radius, and
    *wobble* otherwise.
- **The suggestion.** For each setting the lab adds its rank on mean flick time (lower is better) to its rank on time on
  the tracking ring (higher is better). The lowest sum wins. A tie goes to the setting with fewer warnings from the
  advice, then to the faster flicks.
- **What it keeps.** The page's settings (`s2u.stickLab.settings`, `s2u.stickLab.results`) hold the panel's choices and
  each setting's latest numbers, per ring size and tracking speed. A run of one drill keeps that setting's last numbers
  for the other drill.

## How to open it

- **Training menu** (F4; on a pad, hold Select and press Start; on a touch screen, the *Training* button): the *Stick lab*
  entry, before *Zombies*, starts a run with the panel's choices. One mode runs at a time: the lab's start stops the
  range, grenade practice and zombies, and any of those starting stops the lab and says which one did.
- **Side panel:** the *Stick lab* section sets the run, the setting for one drill, the ring size and the tracking speed.
  It has *Start*, *Results* and *Clear results*, and lists what each preset does to the look stick.

The results screen opens at the end of a run. While it is open it owns the pad and the keys, as the Training menu does:
`padFrame` counts it as a screen over the game (`labOwns`). The d-pad or the arrows move between its buttons, Cross or
Enter presses one, and Circle, Triangle, Start, Escape or Backspace closes it.

A screen over the game (any menu that holds the input, `fly.inputSuspended()`), being off foot, or dying restarts the
interrupted drill from its intro, so no drill is measured across a gap.

## Evidence

- **Unit tests** (vitest):
  - `test/stickLab/settings.test.ts`: the presets are `lookStickOf`'s, and the figures in the table above;
  - `test/stickLab/drills.test.ts`: the fixed layouts and the tracking path;
  - `test/stickLab/measure.test.ts`: flick and tracking measures over scripted aims;
  - `test/stickLab/advice.test.ts`: each rule and the suggestion;
  - `test/stickLab/store.test.ts`: what is kept, and junk dropped;
  - `test/stickLab/session.test.ts`: the plan, a whole comparison driven by a simulated aimer, pause and stop;
  - `test/stickLab/mode.test.ts` (jsdom): the refusals, the preset put on and given back, the rings in a three.js
    scene, the results screen's pad and keys, saving through `keepPreset`;
  - `test/training/modes.test.ts`: the Training entry.
- **Wiring pins:** `test/training/wiring.test.ts`, plus `test/matchMount.test.ts` and `test/matchArmory.test.ts` for
  `padFrame`'s menu line.
- **A rendered run of the lab's own screens, not the game:** headless Chromium on a small harness page. The harness
  gives `installStickLab` a fake aim, a fake push and seeded results, with no map and no three.js scene. It showed the
  panel, the intro, the flick overlay with its arrow and graph, the stick check, and the results screen, with no page
  errors.

Not yet done: a rendered run of the lab on a map (no disc in the environment that wrote it), and a run on a real pad.
Whether the rings match the drawn reticle in third person was checked only by construction (both come from
`walk.aim()` and the drawn camera), not by a capture.
