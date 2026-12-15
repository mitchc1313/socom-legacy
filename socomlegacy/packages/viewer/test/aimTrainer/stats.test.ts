import { describe, expect, it } from 'vitest';
import type { CombatReport } from '../../src/net/protocol';
import {
  BESTS_KEY, bestKey, MIN_SHOTS_FOR_BEST, mergeBest, outcomeOf, readBests, TrainerStats, writeBests, type ShotOutcome,
} from '../../src/aimTrainer/stats';
import { hitLine } from '../../src/aimTrainer/feedback';

/** The aim trainer's numbers (`AIM_TRAINER_ADAPTATION`): read off the room's combat reports, never changing them. */

const PLAYER = 1;
const TARGET = 100;

function report(o: Partial<CombatReport>): CombatReport {
  return {
    type: 'combat', eventId: 1, tick: 0, round: 1, map: 'MP99', status: 'applied', request: 'fire', reason: null, weapon: 7,
    attacker: { id: PLAYER, team: 'seal' }, target: { id: TARGET, team: 'terrorist' }, part: 3, hitLocations: null,
    distance: 230, distanceMetres: 23, healthBefore: null, healthAfter: null, armourBefore: null, armourAfter: null,
    rawDamage: 34, damageApplied: 34, killed: false, selfDamage: false, friendlyFire: false, point: null, direction: null,
    hitLocation: 'body', hitLocationNames: ['body'], struckPartHealthChange: 34, totalBodyPartHealthChange: 34, ...o,
  };
}

const names = (id: number): string => (id === 7 ? 'M4A1' : id === 9 ? 'M14' : `#${id}`);
const isTarget = (id: number): boolean => id >= 100;

describe('a combat report as a shot', () => {
  it('a hit on a target: its part, damage, distance and kill', () => {
    expect(outcomeOf(report({ part: 0, damageApplied: 8, killed: true, tick: 50 }), PLAYER, names, isTarget)).toEqual({
      weapon: 'M4A1', hit: true, part: 0, damage: 8, metres: 23, killed: true, tick: 50, target: TARGET,
    } satisfies ShotOutcome);
  });

  it('a miss is a shot that hit nothing', () => {
    expect(outcomeOf(report({ status: 'miss', target: null, part: null, damageApplied: 0, distanceMetres: null }), PLAYER, names, isTarget))
      .toMatchObject({ hit: false, part: null, damage: 0, target: null });
  });

  it('is not a shot: another seat\'s, a refused request, a throw, a hit on someone who is not a target', () => {
    expect(outcomeOf(report({ attacker: { id: TARGET, team: 'terrorist' }, target: { id: PLAYER, team: 'seal' } }), PLAYER, names, isTarget)).toBeNull();
    expect(outcomeOf(report({ status: 'rejected', reason: 'stale' }), PLAYER, names, isTarget)).toBeNull();
    expect(outcomeOf(report({ request: 'throw' }), PLAYER, names, isTarget)).toBeNull();
    expect(outcomeOf(report({ target: { id: 5, team: 'terrorist' } }), PLAYER, names, isTarget)).toBeNull();
  });
});

describe('a session\'s numbers', () => {
  const hit = (o: Partial<ShotOutcome> = {}): ShotOutcome => ({ weapon: 'M4A1', hit: true, part: 3, damage: 34, metres: 20, killed: false, tick: 0, target: TARGET, ...o });
  const miss = (o: Partial<ShotOutcome> = {}): ShotOutcome => ({ weapon: 'M4A1', hit: false, part: null, damage: 0, metres: null, killed: false, tick: 0, target: null, ...o });

  it('starts empty, with nothing to divide', () => {
    const s = new TrainerStats();
    expect(s.summary()).toEqual({
      shots: 0, hits: 0, accuracy: null, headshots: 0, headshotRate: null, kills: 0, avgFirstHitS: null, avgKillS: null, avgKillMetres: null,
    });
    expect(s.byWeapon()).toEqual([]);
  });

  it('counts accuracy, headshots and kills', () => {
    const s = new TrainerStats();
    s.shot(hit({ part: 0 })); s.shot(hit()); s.shot(miss()); s.shot(hit({ part: 0, killed: true, metres: 30 }));
    const sum = s.summary();
    expect(sum).toMatchObject({ shots: 4, hits: 3, headshots: 2, kills: 1, avgKillMetres: 30 });
    expect(sum.accuracy).toBeCloseTo(0.75);
    expect(sum.headshotRate).toBeCloseTo(2 / 3);
  });

  it('times each target from the moment it appears: to the first hit, and to the kill', () => {
    const s = new TrainerStats();
    s.targetShown(TARGET, 100);
    s.shot(miss({ tick: 110 }));
    s.shot(hit({ tick: 130 }));                         // first hit 30 ticks after it appeared: 0.5 s
    s.shot(hit({ tick: 160, killed: true }));           // killed 60 ticks after: 1 s
    s.targetShown(101, 200);
    s.shot(hit({ tick: 215, target: 101, killed: true }));   // a one-shot kill: 0.25 s to both
    const sum = s.summary();
    expect(sum.avgFirstHitS).toBeCloseTo((0.5 + 0.25) / 2);
    expect(sum.avgKillS).toBeCloseTo((1 + 0.25) / 2);
  });

  it('a target seen again (a new body on the same seat) starts its clock over', () => {
    const s = new TrainerStats();
    s.targetShown(TARGET, 0);
    s.shot(hit({ tick: 600, killed: true }));
    s.targetShown(TARGET, 1000);
    s.shot(hit({ tick: 1030, killed: true }));
    expect(s.summary().avgKillS).toBeCloseTo((10 + 0.5) / 2);
  });

  it('breaks the numbers down by gun', () => {
    const s = new TrainerStats();
    s.shot(hit()); s.shot(miss());
    s.shot(hit({ weapon: 'M14', part: 0, killed: true }));
    const rows = s.byWeapon();
    expect(rows.map((r) => r.weapon)).toEqual(['M4A1', 'M14']);
    expect(rows[0]).toMatchObject({ shots: 2, hits: 1, kills: 0 });
    expect(rows[0]!.accuracy).toBeCloseTo(0.5);
    expect(rows[1]).toMatchObject({ shots: 1, hits: 1, headshots: 1, kills: 1 });
  });

  it('resets', () => {
    const s = new TrainerStats();
    s.shot(hit());
    s.reset();
    expect(s.summary().shots).toBe(0);
    expect(s.byWeapon()).toEqual([]);
  });
});

describe('saved bests', () => {
  const summary = (o: Partial<ReturnType<TrainerStats['summary']>> = {}): ReturnType<TrainerStats['summary']> => ({
    shots: 40, hits: 20, accuracy: 0.5, headshots: 5, headshotRate: 0.25, kills: 10, avgFirstHitS: 0.8, avgKillS: 1.5, avgKillMetres: 20, ...o,
  });

  it('keys a best by drill, range and gun', () => {
    expect(bestKey('static', 'medium', 'M4A1')).toBe('static/medium/M4A1');
    expect(bestKey('static', 'medium', 'M4A1', 5)).toBe('static/medium/M4A1');     // the drill's own count: the same key
    expect(bestKey('duel', 'close', 'M4A1', 4)).toBe('duel-4/close/M4A1');         // another count: its own
  });

  it('a first run with enough shots is the best; a short run sets no accuracy', () => {
    const first = mergeBest(undefined, summary());
    expect(first.best).toMatchObject({ accuracy: 0.5, headshotRate: 0.25, kills: 10, avgFirstHitS: 0.8, avgKillS: 1.5 });
    expect(first.improved.sort()).toEqual(['accuracy', 'firstHit', 'headshots', 'kill', 'kills']);
    const short = mergeBest(undefined, summary({ shots: MIN_SHOTS_FOR_BEST - 1 }));
    expect(short.best.accuracy).toBeNull();
    expect(short.best.headshotRate).toBeNull();
    expect(short.best.kills).toBe(10);
  });

  it('keeps the better of each: higher rates and kills, lower times', () => {
    const old = mergeBest(undefined, summary()).best;
    const next = mergeBest(old, summary({ accuracy: 0.4, headshotRate: 0.3, kills: 8, avgFirstHitS: 0.6, avgKillS: 2 }));
    expect(next.best).toMatchObject({ accuracy: 0.5, headshotRate: 0.3, kills: 10, avgFirstHitS: 0.6, avgKillS: 1.5 });
    expect(next.improved.sort()).toEqual(['firstHit', 'headshots']);
  });

  it('reads and writes through the page\'s settings, and reads junk as none', () => {
    const store = new Map<string, string>();
    const settings = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => { store.set(k, v); } };
    expect(readBests(settings)).toEqual({});
    const best = mergeBest(undefined, summary()).best;
    writeBests(settings, { 'static/medium/M4A1': best });
    expect(store.has(BESTS_KEY)).toBe(true);
    expect(readBests(settings)).toEqual({ 'static/medium/M4A1': best });
    store.set(BESTS_KEY, '{not json');
    expect(readBests(settings)).toEqual({});
    store.set(BESTS_KEY, '[1,2]');
    expect(readBests(settings)).toEqual({});
  });
});

describe('hit feedback', () => {
  it('names the part, the damage and the distance, and a kill', () => {
    expect(hitLine({ weapon: 'M4A1', hit: true, part: 0, damage: 8, metres: 23.4, killed: true, tick: 0, target: TARGET })).toBe('HEAD · 8 dmg · 23 m · KILL');
    expect(hitLine({ weapon: 'M4A1', hit: true, part: 4, damage: 30, metres: null, killed: false, tick: 0, target: TARGET })).toBe('RIGHT LEG · 30 dmg');
    expect(hitLine({ weapon: 'M4A1', hit: false, part: null, damage: 0, metres: null, killed: false, tick: 0, target: null })).toBe('MISS');
  });
});
