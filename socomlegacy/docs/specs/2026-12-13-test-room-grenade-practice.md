# Test-room grenade practice

2026-12-13. A **browser adaptation** with no original (`TEST_ROOM_GRENADE_PRACTICE_ADAPTATION`, product track). SOCOM II
has no practice mode, no camera that rides a grenade and no bottomless pouch: this is a tool for learning throws in the
test room, beside zombies (`2026-10-19-test-room-zombies.md`). This note is not a research note and claims no parity
level. The throw, the flight, the bounces, the fuse and the blast stay the port's own (`packages/viewer/src/grenadeCore.ts`),
and practice reads them without changing them.

The code is `packages/viewer/src/grenadePractice/`. The test room (`packages/viewer/src/main.ts`) is the only page that
mounts it, and it is not mounted in a replay frame (`REPLAY_WORLD`). The front end does not import it.

## What it is

- **Unlimited grenades.** After each throw, and after each charge is set down, every item the pouch carries is put back
  at its full count (`GrenadeCore.setLeft`, the path the room's resume uses). The hand is not touched. This is the one
  game rule practice changes, and only while it is on, outside any match.
- **The camera follows the grenade.** On a throw the view leaves the thrower and rides behind the grenade along its
  travel over the ground, turning as it bounces (`FollowCamera`). The grenade is followed where it is drawn, between its
  last two 30 Hz game frames (MISSION R8), so the camera stays smooth at any refresh rate.
- **It stays where the grenade went off.** At the blast the camera stops there and can turn all the way round the blast
  point, look up and down, and zoom (`OrbitCamera`), until the player sends it back. Then the camera returns to the
  thrower, who is still where they threw from and facing the same way, so the next throw starts from the same lineup.
- **What each throw did.** The newest four throws keep their flight path drawn, with a ring where each went off. For a
  blast grenade (a frag, an HE), a second ring shows its blast reach: the damage sphere's radius, the record's
  `explosionRadius` (`Explosion_Radius` ×10, `packages/scene/src/projectile.ts`), as the grenade core reports it in its
  `explode` event. A line over the view reads the last throw:
  `M67 · power 64% · 2.5 s · 12.3 m · 0 bounces · blast reach 15.0 m` (metres from the map's `metersPerUnit`, or game
  units when the map has none).
- **Follow switch.** The panel's *Camera follows the grenade* checkbox turns the camera off. Throws are still drawn and
  read, but the view stays with the thrower.

## How to use it

Open `/testroom`, load a map and enter walk mode (Play). Then open **Training** (F4; on a pad hold Select and press
Start) and choose *Grenade practice*, or press the panel's **Grenade practice** button. The button again, the running
entry in Training, a map load or a room being made ends it.

| When | Input | Does |
|---|---|---|
| aiming | every key is the game's | throw as usual |
| following, or at the blast | Fire (mouse, pad), Space, Enter, a click | back to the thrower |
| at the blast | mouse (captured), a drag (not captured), arrows, A/D, right stick | turn round the blast |
| at the blast | wheel, W/S, +/-, left stick up and down | zoom |

While the camera is away from the thrower, practice holds the game's input the way a screen over the game does (the
`menu` of `padFrame`). The walker takes no key, stick or look, the trigger press that sends the camera back fires
nothing, and its release reaches nothing either. Practice's keys are taken in the window's capture phase and reach no
other listener. While aiming, practice takes no input.

2026-12-14: F4 moved to the Training menu (`2026-12-14-test-room-training-menu.md`), which the target range shared it
with; practice has no key of its own. With `?devtools` the page also exposes `window.__grenadePractice`, with `start`,
`stop`, `toggle`, `back`, `turn`, `zoom`, `setFollow` and `stats()`.

It does not start in a match (`Grenade practice runs outside a match. Leave the match, then open Training (F4).`),
meaning a networked one: online or a replay. It does not start before walk mode either (`Grenade practice starts in
walk mode. Press Play, then open Training (F4).`). A room made while it is on ends it that frame.

### Live, over the target range (2026-12-14)

`start({ live: true })`, which only the Training menu's *Grenades at the range* uses: practice leaves the offline room
up (the range's targets are its seats) and does not fill the pouch itself; the room does
(`2026-12-11-test-room-aim-trainer.md`, *Unlimited grenades*). Each throw's readout ends with what the room's blast
did to the targets, or `no one hit`. Stopping the range stops it.

## The offline room, shared with zombies

The test room's own offline match (Play mode's loopback room) refuses a throw beyond its pouch, so practice stands it
down at its start, as zombies does. Both modes now read that room through one counted hold
(`packages/viewer/src/testroomOfflineHold.ts`, `TEST_ROOM_OFFLINE_HOLD_ADAPTATION`). The first mode to start stands the
room down, and the room comes back only when the last mode lets go, so neither brings it back under the other. Starting
zombies ends practice and the target range, starting practice resets a zombies run and stops the range (unless live
over it), and starting the range ends zombies and practice on its own. A map load and every room made (`connectNet`) clear
the hold, because the load makes its own room. The lambdas zombies used to stand the room down and bring it back are
the hold's, unchanged.

## The numbers

Every number below is a choice of this tool's presentation (`PRACTICE_CAMERA_ADAPTATION`,
`packages/viewer/src/grenadePractice/camera.ts`), not something read from the original, and none of them reaches the
game's camera, the flight or the room.

| Name | Value | What it is |
|---|---|---|
| `followBack`, `followUp` | 36, 12 units | the follow camera's place behind and above the grenade |
| `followRate`, `turnRate` | 6, 4 a second | how fast the follow closes on its place and turns to the travel |
| `turnMinSpeed` | 6 units a second | below this ground speed the heading is held (a drop, a roll to a stop) |
| `orbitMin`, `orbitMax`, `orbitDefault` | 12, 400, 70 units | the orbit's zoom range and the least it opens at |
| `zoomStep`, `zoomRate` | 1.15 a notch, 5 a second | the zoom's step and ease |
| `pitchMin`, `pitchMax` | -1.45, 0.2 rad | from nearly straight down to a little above level |
| `pivotLift` | 4 units | the orbit's centre above the blast point |
| `wallMargin` | 2 units | how far short of a wall the eye stops (the map's camera surfaces, `segmentHit`) |
| `mouseRadPerPx`, `keyRadPerS`, `padRadPerS` | 0.0035, 1.8, 2.6 | the turn from a mouse pixel, a held key's second, a full stick's second |
| `PRACTICE_TRAILS` | 4 | the throws whose path stays drawn |

## What it does not change

- The grenade's flight, fuse, bounces, blast, damage and sound: the core's own, read through `ownThrowWatch` (a
  read-only watch of the newest own hand throw) and its `throw` and `explode` events.
- The listener: the sound keeps hearing from the game's camera (`walk.gameCamera()`), not from practice's view.
- Any match: practice never runs in one, and a room made ends it.
- The game camera (`playerCamera`): practice places the drawn view after the game's camera has been placed for the frame,
  once before the effects build their camera-facing sprites and once after the grenades' step, so the next frame starts
  from the game's own camera again.

## Evidence

Unit tests only. No disc was present, so there was no rendered browser run and no capture.
`test/grenadeOwnThrowWatch.test.ts`, `test/testroomOfflineHold.test.ts`, `test/grenadePractice/{camera,session,overlay,mode}.test.ts`
(the last one under jsdom), and the text pins of the wiring in `test/grenadePractice/wiring.test.ts` and
`test/zombies/wiring.test.ts`. 2026-12-14: live mode's tests in `session.test.ts` and `mode.test.ts`; the menu's wiring
in `test/training/wiring.test.ts`.

## Later

- Throw the last throw again exactly (same place, facing and power) to compare small changes.
- A landing marker that predicts the throw before it is let go. That would need a dry run of the flight's step, and it
  must read the core's own step rather than a copy of it.
- Slow motion is left out on purpose: it would change the game's timing (PAR-34's real-time rules).
