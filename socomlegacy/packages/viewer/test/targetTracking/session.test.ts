import { describe, expect, it } from 'vitest';
import { applyHit, freshHealth, PART, quantiseHit } from '../../src/net/damage';
import type { CombatReport } from '../../src/net/protocol';
import { CLEAR_SECONDS, READY_SECONDS, SESSION_SECONDS, TARGET_TRACKING_ADAPTATION, TrackingSession } from '../../src/targetTracking/session';

/**
 * A target tracking session (TARGET_TRACKING_ADAPTATION, a browser addition with no original): 90 seconds, a point for
 * each target held under the crosshair for 5, the rounds that hit, and whether each target cleared would have died.
 */

const DT = 1 / 60, SEAT = 100, ME = 1;

let seq = 0;
const row = (o: Partial<CombatReport> = {}): CombatReport => ({
  type: 'combat', eventId: 0, tick: 0, round: 1, map: 'MP99', status: 'miss', request: 'fire', reason: null, weapon: 5,
  attacker: { id: ME, team: 'seal' }, target: null, part: null, hitLocations: null, distance: null, distanceMetres: null,
  healthBefore: null, healthAfter: null, armourBefore: null, armourAfter: null, rawDamage: null, damageApplied: 0,
  killed: false, selfDamage: false, friendlyFire: false, point: null, direction: null, hitLocation: null, hitLocationNames: [],
  struckPartHealthChange: null, totalBodyPartHealthChange: null, seq: ++seq, ...o,
});
const hit = (part: number, rawDamage: number, o: Partial<CombatReport> = {}): CombatReport =>
  row({ status: 'applied', target: { id: SEAT, team: 'terrorist' }, part, rawDamage, ...o });

/** A session past its get-ready, a target up; frames at 60 a second, the room's tick one a frame. */
function rig() {
  const s = new TrackingSession(ME);
  let tick = 0;
  const run = (seconds: number, on: boolean, live = true): number[] => {
    const cleared: number[] = [];
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      tick++;
      const id = s.frame(DT, { on, live, tick });
      if (id !== null) cleared.push(id);
    }
    return cleared;
  };
  s.start();
  s.shown(SEAT, tick);
  return { s, run, tick: () => tick, next: () => { s.shown(SEAT, tick); }, fire: (r: CombatReport) => { s.report({ ...r, tick }, 0); } };
}

describe('the clock', () => {
  it('is what was asked for: 90 seconds, a target every 5 on it, after a short get-ready', () => {
    expect(SESSION_SECONDS).toBe(90);
    expect(CLEAR_SECONDS).toBe(5);
    expect(TARGET_TRACKING_ADAPTATION).toMatch(/no original/);
    const r = rig();
    expect(r.s.view()).toMatchObject({ phase: 'ready', left: 90, cleared: 0 });
    r.run(READY_SECONDS + DT, true);
    expect(r.s.view().phase).toBe('live');
    expect(r.s.view().current!.onS).toBeLessThan(0.1);          // the get-ready counts for nothing
    r.run(89, false);
    expect(r.s.view().phase).toBe('live');
    r.run(1.1, false);
    expect(r.s.view()).toMatchObject({ phase: 'done', left: 0 });
    expect(r.s.active()).toBe(false);
  });

  it('stands still while the game is held, or no target can stand', () => {
    const r = rig();
    r.run(READY_SECONDS + DT, false);
    const left = r.s.view().left;
    r.run(20, true, false);
    expect(r.s.view().left).toBe(left);
    expect(r.s.view().current!.onS).toBe(0);
    expect(r.s.view().paused).toBe(true);
  });

  it('takes no more than a quarter second from one long frame', () => {
    const r = rig();
    r.run(READY_SECONDS + DT, false);
    const left = r.s.view().left;
    r.s.frame(30, { on: true, live: true, tick: 999 });
    expect(left - r.s.view().left).toBeCloseTo(0.25, 6);
  });
});

describe('clearing a target', () => {
  it('takes 5 seconds on it, and gives one point', () => {
    const r = rig();
    r.run(READY_SECONDS + DT, false);
    expect(r.run(4.9, true)).toEqual([]);
    expect(r.s.view().cleared).toBe(0);
    expect(r.run(0.2, true)).toEqual([SEAT]);
    expect(r.s.view()).toMatchObject({ cleared: 1, current: null });
  });

  it('adds up the time on it: slipping off keeps what was held', () => {
    const r = rig();
    r.run(READY_SECONDS + DT, false);
    r.run(3, true);
    r.run(4, false);
    expect(r.s.view().current!.onS).toBeCloseTo(3, 1);
    expect(r.run(1.8, true)).toEqual([]);
    expect(r.run(0.3, true)).toEqual([SEAT]);
  });

  it('starts the next from nothing', () => {
    const r = rig();
    r.run(READY_SECONDS + DT, false);
    r.run(5.1, true);
    r.next();
    expect(r.s.view().current).toMatchObject({ n: 2, onS: 0, hits: 0, shots: 0 });
    expect(r.run(5.1, true)).toEqual([SEAT]);
    expect(r.s.view().cleared).toBe(2);
  });

  it('clears at most 18 in a perfect session', () => {
    const r = rig();
    r.run(READY_SECONDS + DT, true);
    while (r.s.active()) if (r.run(DT, true).length) r.next();
    expect(r.s.results()!.cleared).toBe(18);
  });
});

describe('the rounds', () => {
  const live = () => { const r = rig(); r.run(READY_SECONDS + 2 * DT, false); return r; };

  it('counts each round once: a hit or a miss, and the share that hit', () => {
    const r = live();
    r.fire(row());
    r.fire(hit(PART.BODY, 10));
    r.fire(hit(PART.BODY, 10));
    r.fire(row({ status: 'miss', reason: 'no damage' }));
    expect(r.s.view()).toMatchObject({ shots: 4, hits: 2, accuracy: 0.5 });
    expect(r.s.view().current).toMatchObject({ shots: 4, hits: 2 });
  });

  it('counts a round that met two parts, or a shotgun pull\'s rays, as one', () => {
    const r = live();
    r.fire(hit(PART.RARM, 10, { seq: 9001 }));
    r.fire(hit(PART.BODY, 10, { seq: 9001 }));
    r.fire(row({ seq: 9002 }));
    r.fire(hit(PART.BODY, 10, { seq: 9002 }));
    expect(r.s.view()).toMatchObject({ shots: 2, hits: 2 });
  });

  it('leaves out what is not the player\'s round: another seat\'s, a refusal, a blast', () => {
    const r = live();
    r.fire(row({ attacker: { id: 7, team: 'seal' } }));
    r.fire(row({ status: 'rejected', reason: 'too soon' }));
    r.fire(row({ request: 'blast' }));
    expect(r.s.view()).toMatchObject({ shots: 0, hits: 0, accuracy: null });
  });

  it('leaves out rounds fired in the get-ready, and between two targets', () => {
    const r = rig();
    r.run(1, false);
    r.fire(hit(PART.BODY, 10));
    expect(r.s.view().shots).toBe(0);
    r.run(READY_SECONDS, false);
    r.run(5.1, true);
    r.run(DT, false);
    r.fire(row());
    expect(r.s.view().shots).toBe(0);
  });

  it('a round on someone else is a miss', () => {
    const r = live();
    r.fire(hit(PART.BODY, 10, { target: { id: 7, team: 'terrorist' } }));
    expect(r.s.view()).toMatchObject({ shots: 1, hits: 0 });
  });

  it('a report that comes after its target was cleared still counts for that target', () => {
    const r = live();
    r.run(4.9, true);
    const late = { ...hit(PART.HEAD, 200), tick: r.tick() };
    r.run(0.2, true);
    expect(r.s.view().cleared).toBe(1);
    expect(r.s.view().kills).toBe(0);
    r.next();
    r.s.report(late, 0);
    expect(r.s.view()).toMatchObject({ shots: 1, hits: 1, kills: 1 });
    expect(r.s.view().current).toMatchObject({ shots: 0, hits: 0 });
  });
});

describe('would it have been killed', () => {
  const live = () => { const r = rig(); r.run(READY_SECONDS + 2 * DT, false); return r; };

  it('is the game\'s own damage, laid on a health of the target\'s own', () => {
    const r = live(), h = freshHealth();
    let mortal = false, n = 0;
    while (!mortal) { mortal = applyHit(h, PART.BODY, 20, quantiseHit(0, 2.1).piercing); n++; }
    for (let i = 0; i < n - 1; i++) r.s.report({ ...hit(PART.BODY, 20), tick: r.tick() }, 2.1);
    expect(r.s.view().current!.killed).toBe(false);
    expect(r.s.view().current!.health).toBeLessThan(1);
    r.s.report({ ...hit(PART.BODY, 20), tick: r.tick() }, 2.1);
    expect(r.s.view().current!.killed).toBe(true);
    expect(n).toBeGreaterThan(1);
  });

  it('counts a kill only for a target cleared', () => {
    const r = live();
    r.fire(hit(PART.HEAD, 200));
    expect(r.s.view()).toMatchObject({ kills: 0, current: { killed: true } });
    r.run(5.1, true);
    expect(r.s.view()).toMatchObject({ cleared: 1, kills: 1 });
    r.next();
    r.run(5.1, true);                                            // no round at all: cleared, and alive
    expect(r.s.view()).toMatchObject({ cleared: 2, kills: 1 });
  });

  it('lays a shotgun pull\'s pellets each on its part, at the ammo\'s own piercing', () => {
    const r = live(), h = freshHealth();
    const pellets = [PART.BODY, PART.RARM, PART.BODY].map((part) => ({ part, rawDamage: 17.5 }));
    for (const p of pellets) applyHit(h, p.part, p.rawDamage, 1.23);
    r.s.report({ ...hit(PART.BODY, 52.5, { part: null, hitLocations: pellets }), tick: r.tick() }, 1.23);
    expect(r.s.view()).toMatchObject({ shots: 1, hits: 1 });
    expect(r.s.targetHealth()).toEqual(h);
  });
});

describe('the end', () => {
  it('gives the targets cleared, the hits and their share, the kills, and each target\'s own', () => {
    const r = rig();
    r.run(READY_SECONDS + 2 * DT, false);
    r.fire(hit(PART.HEAD, 200)); r.fire(row());
    r.run(5.1, true);
    r.next();
    r.fire(hit(PART.BODY, 5)); r.fire(row());
    r.run(2, true);
    r.run(90, false);
    const out = r.s.results()!;
    expect(out).toMatchObject({ cleared: 1, kills: 1, shots: 4, hits: 2, accuracy: 0.5 });
    expect(out.onShare).toBeGreaterThan(0.06);
    expect(out.onShare).toBeLessThan(0.1);
    expect(out.targets.map((t) => ({ n: t.n, cleared: t.cleared, killed: t.killed, hits: t.hits, shots: t.shots }))).toEqual([
      { n: 1, cleared: true, killed: true, hits: 1, shots: 2 },
      { n: 2, cleared: false, killed: false, hits: 1, shots: 2 },
    ]);
    expect(out.targets[1]!.onS).toBeCloseTo(2, 1);
  });

  it('a session stopped early has no results; the next starts clean', () => {
    const r = rig();
    r.run(READY_SECONDS + 10, true);
    r.s.stop();
    expect(r.s.active()).toBe(false);
    expect(r.s.results()).toBeNull();
    r.s.start();
    expect(r.s.view()).toMatchObject({ phase: 'ready', left: 90, cleared: 0, shots: 0, current: null });
  });
});
