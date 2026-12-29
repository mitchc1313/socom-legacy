# Test-room target tracking

2026-12-29. A **browser addition** with no original (`TARGET_TRACKING_ADAPTATION`, product track), like the target range
([`2026-12-11-test-room-aim-trainer.md`](2026-12-11-test-room-aim-trainer.md)) and the stick lab
([`2026-12-15-test-room-stick-lab.md`](2026-12-15-test-room-stick-lab.md)). SOCOM II has no such mode. This note is not a
research note and claims no parity level. Every number below is the mode's own choice, made for practice. None of them
reaches the game's own rules.

The code is `packages/viewer/src/targetTracking/`. The test room (`packages/viewer/src/main.ts`) is the only page that
mounts it, and never in a replay frame (`REPLAY_WORLD`).

## What it is

The stick lab's tracking drill with a person in the ring's place. For 90 seconds the player keeps the crosshair on a
moving SEAL or terrorist, and may fire all the while.

- **The glow.** The target glows while the crosshair is on it.
- **A point.** Five seconds on a target clears it: one point, and a new target appears a quarter of a second later.
- **Infinite health.** No target ever dies.
- **The results.** Targets cleared, shots hit of shots fired, the hit percentage, and how many of the cleared targets the
  hits would have killed. A table gives the same for each target.

## The rules

- **The clock** starts after a 3 second get-ready. Shots and tracking in the get-ready count for nothing. The clock waits
  while a menu holds the input, while the player is off foot or dead, and while no target can stand.
- **The five seconds are added up.** Slipping off a target holds the time kept on it; it does not start over.
- **On the target** means a round down the crosshair would meet its body: the page's own crosshair pick
  (`net/hostageOrder.ts` `crosshairPick`) on the drawn reticle's ray, against the bone boxes the room judges a round by,
  with the walls before them (`aim.ts`).
- **A shot** is a round the room judged. A round that met two parts, or a shotgun's pellets, counts once. A round the room
  refused is no shot, nor is one fired between two targets. A grenade's blast neither counts nor hurts here.
- **Would have been killed** is the game's own damage model (`net/damage.ts`). The session lays each hit the room reports
  on a health of the target's own, and that health says whether it died. Only a cleared target scores.
- **Unlimited ammo** is on by default (the room's `trainerTopUp`, as at the range); the panel can turn it off.
- **Distance** is one of the range's bands, 15-35 m by default.

## What is the room's own, unchanged

The targets are the range's (`aimTrainer/range.ts` `TargetRange`), on a drill of their own that the range's panel does not
offer: one at a time, moving as the *Moving targets* drill does. Each is a seat of the page's offline room, in one of the
map's own outfits, moved by the commands any seat sends.

They do not die because the room already has an option for that: `RoomOptions.deathlessSeat`, which the cell tests use. The
room judges every hit on such a seat as any other and lays it on a copy of the seat's health. It finds the seat by its
name, so these targets are called `TRACKING TARGET`; the range's own targets are `TARGET` and die as before.

## The glow

`glow.ts` hangs shells on the meshes the body built: three thinning layers pushed out along the normals, and a faint wash
over the body. They share the body's geometry and skeleton, so they follow its pose, and nothing of the body is changed. A
wall hides the glow as it hides the target. The layers keep their width in screen pixels, so the glow reads the same at
any distance or zoom, up to 25 cm. A weapon in the target's hands does not glow.

## How to open it

- **Training menu** (F4; on a pad, hold Select and press Start; on a touch screen, the *Training* button): the *Target
  tracking* entry. One mode runs at a time.
- **Side panel:** the *Target tracking* section has the distance, *Unlimited ammo*, *Start* and *Last results*.

The results screen owns the pad and the keys while it is open, as the stick lab's does (both use
`training/screenInput.ts`). It takes no press for its first 0.7 s, because the player may still be firing when it opens.

## Evidence

- **Unit tests** (vitest):
  - `test/targetTracking/session.test.ts`: the clock, clearing, the shot count, the kill score, the results;
  - `test/targetTracking/aim.test.ts`: the body under the crosshair, and walls;
  - `test/targetTracking/glow.test.ts`: the shells on a small built body, put on, followed and taken off;
  - `test/targetTracking/mode.test.ts` (jsdom, the page's own offline room on a flat map): targets fired on for eight
    seconds each and never killed, the next one after five seconds, the results, the refusals, the pause. One test makes
    the same targets mortal and checks the session's health against the room's after every hit, to the kill;
  - `test/training/modes.test.ts` and `test/training/screenInput.test.ts`.
- **Wiring pins:** `test/training/wiring.test.ts`, plus `test/matchMount.test.ts` and `test/matchArmory.test.ts` for
  `padFrame`'s menu line.
- **A rendered run on a harness page, not the game:** headless Chromium (WebGL2) with the real mode, room and body builder,
  a flat floor and a figure made of capsules. It showed the glow at several distances and zooms, by day and night and
  behind a wall, the overlay, and the results screen. The real `/testroom` page, with no disc, showed the menu entry and
  the panel with no page errors.

Not yet done: a run on a map with the disc's own bodies (no disc in the environment that wrote it), a run under WebGPU, and
a run on a real pad.
