import { expect, it } from 'vitest';
import { GAME_FRAME_DT, M67 } from '@s2u/scene';
import { GrenadeCore } from '../../src/grenadeCore';
import type { PlaySnapshot } from '../../src/walk';
import { PRACTICE_CAMERA_ADAPTATION as CAM, type CameraPose } from '../../src/grenadePractice/camera';
import {
  PracticeSession, PRACTICE_IN_MATCH, PRACTICE_NEEDS_WALK, throwReadout, type PracticeDeps,
} from '../../src/grenadePractice/session';
import { OfflineHold } from '../../src/testroomOfflineHold';

// TEST_ROOM_GRENADE_PRACTICE_ADAPTATION: the practice session over the page's real grenade core. The flight, the fuse and
// the blast are the core's own; the session only tops the pouch up, takes the camera and reads what happened.

function rig(over: Partial<PracticeDeps> = {}) {
  const grenade = new GrenadeCore({
    grid: () => null,
    snapshot: (): PlaySnapshot => ({ feet: [0, 0, 0], yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, airborne: false, crouched: false,
      stance: 'stand', landing: null, jumps: 0 } as PlaySnapshot),
    view: () => 'third' as const,
  });
  const placed: CameraPose[] = [];
  let walking = true, released = 0;
  const session = new PracticeSession({
    grenade, ready: () => walking, inMatch: () => false, grid: () => null, eye: () => [0, 17, 30],
    place: (pose) => { placed.push(pose); }, release: () => { released++; }, metresPerUnit: () => 0.1, ...over,
  });
  const tick = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) { grenade.update(1 / 60); session.frame(1 / 60); }
  };
  return { grenade, session, placed, tick, released: () => released, walk: (on: boolean) => { walking = on; } };
}

it('refuses in a networked match and outside walk mode, with the line that says why', () => {
  expect(rig({ inMatch: () => true }).session.start()).toBe(PRACTICE_IN_MATCH);
  expect(rig({ ready: () => false }).session.start()).toBe(PRACTICE_NEEDS_WALK);
  const { session } = rig();
  expect(session.start()).toBe(true);
  expect(session.phase()).toBe('aim');
  expect(session.start()).toBe(true);           // already on: nothing new
});

it('takes the grenade up at the start, and keeps the pouch full: unlimited grenades', () => {
  const { grenade, session, tick } = rig();
  session.setFollow(false);
  session.start();
  expect(grenade.equipped()).toBe(true);
  const capacity = grenade.stats().left;
  expect(capacity).toBe(M67.capacity);
  for (let i = 0; i < capacity * 3; i++) {
    expect(grenade.throwNow(0.5)).not.toBeNull();
    tick(GAME_FRAME_DT);
    expect(grenade.stats().left).toBe(capacity);
  }
  expect(grenade.stats().thrown).toBe(capacity * 3);
});

it('without the session the pouch runs out, as the game\'s does', () => {
  const { grenade } = rig();
  grenade.equip(true);
  const capacity = grenade.stats().left;
  for (let i = 0; i < capacity; i++) { expect(grenade.throwNow(0.5)).not.toBeNull(); grenade.update(1 / 60); }
  expect(grenade.throwNow(0.5)).toBeNull();
});

it('follows the thrown grenade, then orbits the blast until the trigger sends it back to the thrower', () => {
  const { grenade, session, placed, tick } = rig();
  session.start();
  const info = grenade.throwNow(0.6)!;
  expect(session.phase()).toBe('follow');
  expect(session.holdsInput()).toBe(true);
  tick(1 / 60);
  expect(placed[0]!.eye).toEqual([0, 17, 30]);   // the follow opens on the thrower's own eye: no cut
  const watch = grenade.ownThrowWatch()!;
  tick(0.5);
  expect(placed.at(-1)!.target).toEqual(watch()!.drawn);
  let blast: number[] | null = null;
  grenade.on('explode', (e) => { blast = e.pos; });
  tick(M67.fuse + 0.2);
  expect(blast).not.toBeNull();
  expect(session.phase()).toBe('orbit');
  const pivot = [blast![0]!, blast![1]! + CAM.pivotLift, blast![2]!];
  expect(placed.at(-1)!.target).toEqual(pivot);
  // all the way round, the target held
  const before = session.stats().orbit!.yaw;
  session.turn(Math.PI, 0);
  tick(1 / 60);
  expect(Math.abs(session.stats().orbit!.yaw - before)).toBeCloseTo(Math.PI, 6);
  expect(placed.at(-1)!.target).toEqual(pivot);
  // the trigger's press goes back to the thrower and is not the game's; its release is not either
  const count = placed.length;
  expect(session.takeTrigger(true)).toBe(true);
  expect(session.phase()).toBe('aim');
  expect(session.takeTrigger(false)).toBe(true);
  tick(0.2);
  expect(placed.length).toBe(count);             // the walk's camera again
  expect(session.takeTrigger(true)).toBe(false);  // aiming: the press is the game's
  expect(session.takeTrigger(false)).toBe(false);
  expect(info.item).toBe('M67');
});

it('places the last frame\'s pose again for the frame\'s first half (the effects face their sprites to it), none once back', () => {
  const { grenade, session, placed, tick } = rig();
  session.again();
  expect(placed).toEqual([]);                     // aiming: the walk's camera
  session.start();
  grenade.throwNow(0.6);
  tick(0.3);
  const last = placed.at(-1)!;
  session.again();
  expect(placed.at(-1)).toEqual(last);
  session.back();
  const count = placed.length;
  session.again();
  expect(placed.length).toBe(count);
});

it('the trigger during the follow skips back to the thrower', () => {
  const { grenade, session, tick } = rig();
  session.start();
  grenade.throwNow(0.6);
  tick(0.2);
  expect(session.takeTrigger(true)).toBe(true);
  expect(session.phase()).toBe('aim');
  tick(M67.fuse);
  expect(session.phase()).toBe('aim');           // the blast after the skip takes no camera
});

it('reads each throw: its power, its seconds to the blast, how far it went, its bounces and its blast reach', () => {
  const { grenade, session, tick } = rig();
  session.setFollow(false);
  session.start();
  const info = grenade.throwNow(0.6)!;
  tick(M67.fuse + 0.2);
  const last = session.stats().last!;
  expect(last.item).toBe('M67');
  expect(last.power).toBe(info.power);
  expect(last.seconds).toBeCloseTo(M67.fuse, 1);
  expect(last.detonation).toBe('blast');
  expect(last.radius).toBe(M67.explosionRadius);
  expect(last.distance).toBeGreaterThan(0);
  expect(last.path.length).toBeGreaterThan(10);
  expect(session.phase()).toBe('aim');            // follow off: the camera never left the thrower
  expect(throwReadout(last, 0.1)).toMatch(/^M67 · power \d+% · \d+\.\d s · \d+\.\d m · \d+ bounces? · blast reach \d+\.\d m$/);
  expect(throwReadout(last, null)).toMatch(/ u · /);
});

it('stands the offline room down at its start and brings it back at its stop; a map load\'s stop does not', () => {
  let up = true;
  const calls: string[] = [];
  const hold = new OfflineHold({ active: () => up, stop: () => { up = false; calls.push('stop'); }, restore: () => { up = true; calls.push('restore'); } });
  const a = rig({ offline: hold.lease() });
  a.session.start();
  expect(calls).toEqual(['stop']);
  a.session.stop();
  expect(calls).toEqual(['stop', 'restore']);
  const b = rig({ offline: hold.lease() });
  b.session.start();
  b.session.stop({ restore: false });
  expect(calls).toEqual(['stop', 'restore', 'stop']);
  expect(b.session.phase()).toBe('off');
});

it('hands the camera back when the walk ends under it', () => {
  const r = rig();
  r.session.start();
  r.grenade.throwNow(0.6);
  r.tick(0.2);
  const count = r.placed.length;
  r.walk(false);
  r.tick(0.2);
  expect(r.session.phase()).toBe('aim');
  expect(r.placed.length).toBe(count);
});

it('stop lets go of everything and the next throw is not watched', () => {
  const { grenade, session, placed, tick } = rig();
  session.start();
  grenade.throwNow(0.6);
  tick(0.2);
  session.stop();
  const count = placed.length;
  expect(session.phase()).toBe('off');
  expect(session.stats().trails).toBe(0);
  grenade.throwNow(0.6);
  tick(0.5);
  expect(placed.length).toBe(count);
  expect(session.holdsInput()).toBe(false);
});

// AIM_TRAINER_GRENADES_ADAPTATION: grenades at the range -- practice in the offline room with the trainer's targets. The
// room stays up and keeps the pouch full itself (`Room.trainerTopUp`'s pouch); each blast's reports the room laid on a
// target become the throw's take, read on its line.

function liveRoom() {
  let up = true, stops = 0;
  const hold = new OfflineHold({ active: () => up, stop: () => { up = false; stops++; }, restore: () => { up = true; } });
  return { lease: hold.lease(), up: () => up, stops: () => stops };
}
const take = (tick: number, target: number, damage: number, killed = false, weapon = 'M67') => ({ tick, weapon, target, damage, killed, metres: 3 });

it('live: the offline room stays up, and the pouch is the room\'s to fill, not the page\'s', () => {
  const room = liveRoom();
  const { grenade, session, tick } = rig({ offline: room.lease });
  session.setFollow(false);
  expect(session.start({ live: true })).toBe(true);
  expect(session.live()).toBe(true);
  expect(room.up()).toBe(true);
  expect(room.stops()).toBe(0);
  const capacity = grenade.stats().left;
  grenade.throwNow(0.5);
  tick(0.2);
  expect(grenade.stats().left).toBe(capacity - 1);   // the room's kit event puts it back, not practice
  session.stop();
  expect(room.up()).toBe(true);
});

it('alone (not live) it stands the room down as before, and a blast report is none of its business', () => {
  const room = liveRoom();
  const { grenade, session, tick } = rig({ offline: room.lease });
  session.setFollow(false);
  session.start();
  expect(session.live()).toBe(false);
  expect(room.up()).toBe(false);
  grenade.throwNow(0.5);
  tick(M67.fuse + 0.2);
  session.blast(take(500, 101, 40, true));
  expect(session.stats().last!.take).toBeNull();
  session.stop();
  expect(room.up()).toBe(true);
});

it('live: the reports of one blast become its throw\'s take -- the targets caught, the damage, the kills -- on its line', () => {
  const { grenade, session, tick } = rig();
  session.setFollow(false);
  session.start({ live: true });
  grenade.throwNow(0.6);
  tick(M67.fuse + 0.1);
  session.blast(take(500, 101, 40, true));
  session.blast(take(500, 102, 20));
  session.blast(take(500, 102, 5));                    // a second fragment on one target: still one target
  const last = session.stats().last!;
  expect(last.take).toEqual({ targets: 2, damage: 65, kills: 1 });
  expect(throwReadout(last, 0.1)).toMatch(/· 2 hit · 65 dmg · 1 kill$/);
});

it('live: with two in the air, the first blast is the first throw\'s and the next the second\'s', () => {
  const { grenade, session, tick } = rig();
  session.setFollow(false);
  session.start({ live: true });
  grenade.throwNow(0.4);
  tick(0.6);
  grenade.throwNow(0.8);
  tick(0.1);
  session.blast(take(300, 101, 30));
  session.blast(take(340, 102, 50, true));
  const [a, b] = session.trails();
  expect(a!.take).toEqual({ targets: 1, damage: 30, kills: 0 });
  expect(b!.take).toEqual({ targets: 1, damage: 50, kills: 1 });
});

it('live: a throw that went off and caught no one reads so, once the room has had its moment to say otherwise', () => {
  const { grenade, session, tick } = rig();
  session.setFollow(false);
  session.start({ live: true });
  grenade.throwNow(0.6);
  tick(M67.fuse + 0.1);
  expect(throwReadout(session.stats().last!, 0.1)).not.toMatch(/no one hit/);
  tick(1.2);
  expect(session.stats().last!.missed).toBe(true);
  expect(throwReadout(session.stats().last!, 0.1)).toMatch(/· no one hit$/);
  session.blast(take(900, 101, 30));                  // a late report finds no throw still waiting: it is dropped
  expect(session.stats().last!.take).toBeNull();
});
