# Test-room aim trainer

2026-12-11. A **browser addition** with no original (`AIM_TRAINER_ADAPTATION`, product track, as the test room's
zombies are, [`2026-10-19-test-room-zombies.md`](2026-10-19-test-room-zombies.md)). SOCOM II had no firing range. This
note is not a research note and claims no parity level: every number below is the trainer's own choice, tuned for
practice, and none of them reaches the game's own rules.

The code is `packages/viewer/src/aimTrainer/`. The test room (`packages/viewer/src/main.ts`) is the only page that
mounts it, and not in a replay frame (`REPLAY_WORLD`). The front end does not import it.

## What it is

A practice range in the test room's own offline match (the room the page runs itself, `net/loopback`). Real SEALs and
terrorists stand, move or fight back at chosen distances; you pick your guns from the game's own ARMORY and WEAPON
EXCHANGE, and the room's own damage model decides every hit.

What is the game's own, unchanged:

- **The targets are seats of the room.** Each is seated where the trainer asks through the room's release row
  (`Room.seatRuleRelease`, the Forge's NPC releases' path), on the side opposite the player, in one of the map's own
  ARMORY outfits for that side (the hello's `types`, `LoadedMap.types`). They are hit on their own volumes, hurt,
  killed and scored by the room. They move through the room's mover by the commands any seat sends (`Room.binary`) and
  turn no faster than the stick's law (`net/botAim` `lookStep`). A duel target's rounds are `fire` requests the room
  judges as it judges the player's.
- **The guns.** Whatever the ARMORY and the in-match WEAPON EXCHANGE give, with the game's spread, recoil, damage and
  reloads.
- **The numbers.** Every shot's outcome is the room's combat report (`CombatReport`, the playtest instrument,
  `RoomOptions.combatReport`), which changes nothing the room does. The test room's offline room is made with it on.

What is the trainer's own (`AIM_TRAINER_ADAPTATION`):

- where a target stands (`drills.ts` `chooseTargetPoint`: in the distance band, inside an arc ahead of where the range
  was set up, on reachable ground near the player's floor, in sight of the player's eye at chest and head height);
- how a moving target moves (`stepMotion`: strafes, pauses, crouches, goes prone, peeks), held near its post;
- a duel target's timing (no round in its first 1.5 s, a 0.5 s reaction, then a round each 0.5 to 1.5 s) and its aim
  error (up to 6 units off the player's torso, redrawn each round);
- freeing a killed target's seat and seating a new one after a short wait;
- the stats, the saved bests, the hit feedback overlay, and unlimited ammo (below).

### Why a kill never ends the round

In classic rules a killed target leaves its seat inside the kill itself, as the Forge's releases do. A side with nobody
seated is never eliminated in the solo room (`SOLO_ROUND_PLACEHOLDER`), so killing the last target does not end the
round. In respawn rules (no elimination) the body is left down for 1.5 s first. A round that ends on its clock starts
the next round as usual, and the range is set up again where the player then stands.

### The player killed in a run

While a run is on, an elimination decides no round of the solo room (`RoomOptions.trainerKeepsRound`,
AIM_TRAINER_RESPAWN_ADAPTATION; read by a solo room only). The player stays down 3 s, the HUD saying so, then the
trainer brings the player back where the range was set up, facing down it (`Room.trainerRespawn`: `spawn` as the rule
spawner's own respawn, a new body with full health and the kit last chosen, every page told by the room's `spawn`).
The range is then set up again with fresh targets, so a duel restarts with its 1.5 s opening grace. Each death counts in
the run's numbers (`Deaths`). The same holds under respawn rules, ahead of the game's own respawn press. A run stopped
while the player is down hands the round back to the game: the player's side is eliminated as the game would decide.

### Unlimited ammo

Off by default: reloading is part of practice. On, every 0.1 s the room tops up the magazine in each firearm of the
player's seat to its record's capacity (`Room.trainerTopUp`, AIM_TRAINER_AMMO_ADAPTATION) and tells the page with the
room's own `kit` event (`filled` and `added`, PICKUP_POUR_READING's path), so the page adds the amount to its own count,
exact with rounds in flight. Only a solo room takes it; nothing of the game calls it.

The trainer's three `this.opts.solo` guards (`trainerTopUp`, `trainerRespawn`, and the elimination hold) are named in
P33's inventory of the room's solo branches, fifteen with them (`packages/match/test/roomSoloBranches.test.ts`).

### Unlimited grenades (2026-12-14)

Off by default. On (the panel's *Unlimited grenades*, or *Grenades at the range* in the Training menu), the same 0.1 s
top-up puts every throwable and charge slot of the player's seat back to full (`Room.trainerTopUp`'s `pouch`,
AIM_TRAINER_GRENADES_ADAPTATION) and tells the page with the room's own `kit` event (its `equipment` rows, each with the
amount `added`, the path a pickup uses), so the page's rings follow exactly. The firearms' magazines are only touched
when unlimited ammo is on as well. It extends the existing guard, so P33's count of solo branches is unchanged.

### Grenades at the range (2026-12-14)

A fifth drill, **Grenade targets** (`grenades`): four still targets, standing, crouched or prone, seated in a group
(each within 50 units of one already seated, `DrillSpec.cluster`), so one grenade can catch several. The room alone
decides who a blast hurts. The trainer reads its blast reports (`grenades.ts` `blastOutcomeOf`: the player's
`applied` blasts on targets) and groups them by the room's tick and the item, one group per detonation
(`GrenadeTally`). The overlay's hit line names each detonation's take (`M67: 2 hit · 87 dmg · 1 kill`), the panel adds
`Grenades: N went off on targets · ...`, and a run of grenades alone still ends with that line (bests stay the guns').
A blast that hurt no one sends no report, so it is not counted.

From the Training menu, *Grenades at the range* starts this drill with the pouch kept full and runs grenade practice
**live** over it: its camera, paths and readout, but the offline room left up for the targets and the pouch the room's.
Each throw's readout line then ends with what its blast did, or `no one hit` (`grenadePractice/session.ts`
`blast`, joined to the throw by the room's tick, else the oldest throw still waiting; a throw with no report a second
after it went off is a miss). Stopping the range stops live practice with it.

### The spray board and practice tracers (2026-12-14)

`SPRAY_BOARD_ADAPTATION`, on by default (*Spray board and tracers*). The original draws no board, and its own tracers
(every fourth round of the guns that carry them, research 89 section 4) are left exactly as they are: this is drawn
beside them, only while a run is on with the option chosen.

- **The board** (left of the view): each round the page fires, placed in degrees right and up of the crosshair it was
  fired on (the round's own bare look, `FireEvent.aim`, and its line from the eye), numbered in the string, coloured by
  its place in it, filled when the room says it hit, a ring when it missed, dashed when it was fired before the
  crosshair settled. A pause over 0.45 s or a change of gun starts a new string; the string before stays in grey; at
  most 40 rounds are drawn. The board's edge fits the farthest round, in half degrees.
- **The crosshair at the round** is read, never changed, through `Accuracy.aimAtRound()` (`accuracy.ts`): the frame's
  sampled size the cone used (SWAPFIRE-CONE-ORDER's `sampleCone`), the movement target the tick set, the stance and its
  floor (`TargetMin`). Settled: the size within 0.5 px of the floor. Moving or turning: the target more than 0.5 px over
  the floor.
- **Hits by how you fired** (the panel): the run's rounds counted by stance, still against moving, and settled against
  early, with the room's verdict joined on by the round's command (`seq`), else the oldest round waiting. A refused
  round is not counted; a round reported on two bodies counts once, a hit if either was.
- **Practice tracers**: a line for every round (pellets too), from where it left to where it ended, pale gold for the
  first of a string and redder by the twentieth, fading over 2 s; at most 64 lit. Stopping the run puts them out.

Every number here (0.45 s, 40 rounds, 0.5 px, 2 s, 64) is the board's own choice, not the game's.

## The drills

| drill | targets (default) | what they do | runs |
|---|---|---|---|
| Static range | 5 | stand, crouch or lie still (60 / 30 / 10 %) | until stopped |
| Moving targets | 3 | strafe, stop, crouch, go prone and peek, within 4 m of their posts | until stopped |
| Reaction pop-ups | 1 | appear anywhere in a 150-degree arc ahead, a new one 0.3 to 1 s after each kill | 60 s, scored by kills |
| Duel | 2 | move like moving targets, turn on the player and fire | until stopped |

Distances: close 5-15 m, medium 15-35 m, long 35-70 m, extreme 70-120 m, mixed 5-70 m.

**Targets at once:** each drill keeps its own count (the table's default) until the player picks another, 1 to 8 (a
side's 8 seats); the panel remembers one count per drill. When the band ahead is too small for the drill's spacing at
that count, the spacing is eased to half, then to 1.5 m, so bodies never stand in one another. A run with a count other
than the drill's own keeps its bests apart (`static-2/medium/<gun>`).

**Targets wear:** a random outfit each, or one outfit of the map's four for the target side. Targets are always the
other side from the player (the room refuses friendly fire), so to shoot SEALs you play as a Terrorist: the panel's
switch reloads the test room with `?side=terrorist` (TESTROOM-SIDE), keeping the trainer's choices.

## The numbers

Per run: shots, hits (accuracy), headshots (of hits), kills, the time from a target appearing to the first hit on it
and to its kill, and the average kill distance, broken down by gun. A shotgun's pellets each count as a round.

When a run ends (Stop, a change of setting, a timed run's clock, a map load, another training mode started), its numbers are kept as bests on the
device (`s2u.aimTrainer.bests`, the page's settings) by drill, distance and gun (the gun the run fired most):
the best accuracy and headshot rate (from runs of at least 20 rounds), the most kills, and the fastest times. The
panel shows the bests for the drill and distance chosen; the overlay says which a run bettered.

## How to start

1. `npm run dev`, open `/testroom`, choose your disc, load a map, and press **Play** for the offline match.
2. Face open ground. In the side panel's **Aim trainer** section pick a drill, a distance, the targets' outfit and the
   options, then press **Start**; or open **Training** (F4; on a pad hold Select and press Start; on a touch screen its
   button) and choose *Target range* or *Grenades at the range*.
3. Change guns with the ARMORY or the WEAPON EXCHANGE as in a match. **Re-centre here** sets the range up again where
   you stand. **Stop**, or the running entry in Training, stops and keeps your bests.

F4 is the Training menu's (`2026-12-14-test-room-training-menu.md`); the trainer has no key of its own.

## Boundaries

- Offline test room only. A start in a networked match (online, a replay) is refused with
  `The aim trainer runs in the offline test room only. Leave the match first.`; the zombies' run stands the offline
  room down, and the trainer waits for it to come back.
- Targets take seats 100 to 115; a side holds 8, and a player can ask for at most 8.
- Standing points come from the zombies' flood of reachable ground (`zombies/spawns` `ZombieSpawnMap`), 170 m around the
  player. Should the zombies' code leave the repository for a mod pack (CM-9), the trainer will need its own copy of
  that flood.

## Tests

`packages/viewer/test/aimTrainer/`: the drill tables, placement and motion (`drills.test.ts`); the numbers, bests and
hit feedback (`stats.test.ts`); the targets in a real room on a flat map built in memory, no disc (`range.test.ts`:
seating, sides and outfits, kills freeing the seat without ending the round, respawn rules, a new round, moving
targets held near their posts, reaction pop-ups and their clock, a duel's rounds accepted and hurting the player, the
other drills never firing, unlimited ammo on and off, the player killed and brought back at the range with the round
played on, a run stopped while the player is down, the chosen target counts); and the panel and overlay in jsdom
(`mode.test.ts`, seeded so its placements are the same each run). 2026-12-14: unlimited grenades, the grenade drill's
groups and a real M67's blast read back (`grenades.test.ts`); the spray board, its verdicts and buckets and the
practice tracers (`spray.test.ts`); the board, tracers and grenade lines in the panel (`mode.test.ts`); the read-only
`aimAtRound` (`test/accuracy.test.ts`). None needs the disc; the trainer has not yet been played on a disc map in a
browser, and the board and tracers have not been seen rendered.

## Follow-ups

Not in this pass: a respawn-on-demand to try a new gun at once (the respawn above is on death only); target armour
options; leaderboards beyond the device.
