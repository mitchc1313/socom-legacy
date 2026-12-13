import { expect, it } from 'vitest';
import { GAME_FRAME_DT, M67 } from '@s2u/scene';
import { GrenadeCore } from '../src/grenadeCore';
import type { PlaySnapshot } from '../src/walk';

// TEST_ROOM_GRENADE_PRACTICE_ADAPTATION (`../src/grenadePractice`): `GrenadeCore.ownThrowWatch` -- a read-only view of
// the page's own hand throw that left the hand last, for the test room's practice camera. A browser adaptation with no
// original: it reads the flight and changes nothing the grenades do.

const source = () => ({
  grid: () => null,
  snapshot: (): PlaySnapshot => ({ feet: [0, 0, 0], yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, airborne: false, crouched: false,
    stance: 'stand', landing: null, jumps: 0 } as PlaySnapshot),
  view: () => 'third' as const,
});

it('watches nothing before a throw', () => {
  expect(new GrenadeCore(source()).ownThrowWatch()).toBeNull();
});

it('watches the throw the `throw` event announces, from inside that event', () => {
  const core = new GrenadeCore(source());
  let seen: ReturnType<GrenadeCore['ownThrowWatch']> = null;
  core.on('throw', () => { seen = core.ownThrowWatch(); });
  const info = core.throwNow(0.5);
  expect(info).not.toBeNull();
  const view = seen!();
  expect(view?.state).toBe('flight');
  expect(view?.item).toBe('M67');
  expect(view?.pos).toEqual(info!.from);
  expect(view?.age).toBe(0);
});

it('reads the drawn point between the last two game frames, as the thrower draws its model', () => {
  const core = new GrenadeCore(source());
  core.throwNow(0.5);
  const watch = core.ownThrowWatch()!;
  core.update(GAME_FRAME_DT);                     // one game frame flown
  const a = watch()!.pos;
  core.update(GAME_FRAME_DT);                     // a second: drawn from `a` (MISSION R8's lag of one frame)
  const b = watch()!.pos;
  expect(b).not.toEqual(a);
  expect(watch()!.drawn).toEqual(a);
  core.update(GAME_FRAME_DT / 2);                 // half a game frame on: no step, drawn half way
  const half = watch()!;
  expect(half.pos).toEqual(b);
  for (let i = 0; i < 3; i++) expect(half.drawn[i]).toBeCloseTo(a[i]! + (b[i]! - a[i]!) * 0.5, 9);
});

it('shows the detonation at the blast point, then goes null once the grenade is gone', () => {
  const core = new GrenadeCore(source());
  core.throwNow(0.5);
  const watch = core.ownThrowWatch()!;
  let atBlast: ReturnType<typeof watch> = null;
  let blast: number[] | null = null;
  core.on('explode', (e) => { blast = e.pos; atBlast = watch(); });
  for (let t = 0; t < M67.fuse + 1 && !blast; t += GAME_FRAME_DT) core.update(GAME_FRAME_DT);
  expect(blast).not.toBeNull();
  expect(atBlast!.state).toBe('detonated');
  expect(atBlast!.pos).toEqual(blast);
  expect(atBlast!.drawn).toEqual(blast);          // a detonated grenade is drawn where it went off, not eased
  core.reset();
  expect(watch()).toBeNull();
});

it('never watches another player\'s grenade or a launched round', () => {
  const core = new GrenadeCore(source());
  core.launchRemote('M67', [0, 10, 0], [0, 0, -10], 7);
  core.launchRound(M67, [0, 10, 0], [0, 0, -10]);
  expect(core.ownThrowWatch()).toBeNull();
  core.throwNow(0.5);
  core.launchRemote('M67', [5, 10, 0], [0, 0, -10], 7);   // pushed after the own throw: still the own one watched
  expect(core.ownThrowWatch()!()?.pos).toEqual(core.stats().lastThrow!.from);
});

it('changes nothing the grenades do', () => {
  const run = (watching: boolean) => {
    const core = new GrenadeCore(source(), undefined, () => 0.25);
    core.throwNow(0.7);
    const watch = core.ownThrowWatch();
    const log: unknown[] = [];
    for (let i = 0; i < 200; i++) {
      core.update(1 / 60);
      if (watching) watch?.();
      log.push(core.stats().live);
    }
    return { log, explosions: core.stats().explosions, left: core.stats().left };
  };
  expect(run(true)).toEqual(run(false));
});
