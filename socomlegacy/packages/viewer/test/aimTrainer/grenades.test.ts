import { afterEach, describe, expect, it } from 'vitest';
import type { Conn } from '../../../match/src/room';
import { LoopbackMatch } from '../../src/net/loopback';
import { PROTOCOL_VERSION, TICK_HZ, type CombatReport, type ServerEvent } from '../../src/net/protocol';
import { DRILLS, MIN_TARGET_SEPARATION, RANGES, UNITS_PER_METRE, type V3 } from '../../src/aimTrainer/drills';
import { blastOutcomeOf, GrenadeTally, type BlastOutcome } from '../../src/aimTrainer/grenades';
import { isTargetSeat, TargetRange, type RangeSettings } from '../../src/aimTrainer/range';
import { flat, flatGround, PLAYER, player, seeded } from './fixture';

/**
 * Grenades at the range (AIM_TRAINER_GRENADES_ADAPTATION, a browser addition with no original): the room keeps the
 * player's pouch full while a run asks for it, the grenade drill stands its targets in groups, and each blast the room
 * lays on a target is read back from the room's own combat report. A flat map; no disc.
 */

interface Rig {
  loop: LoopbackMatch;
  range: TargetRange;
  heard: ServerEvent[];
  tick(n?: number): void;
  feet(id: number): V3;
}

let open: Rig | null = null;
afterEach(() => { open?.range.stop(); open?.loop.stop(); open = null; });

function rig(settings: RangeSettings, seed = 7): Rig {
  let loop!: LoopbackMatch;
  const range = new TargetRange({ room: () => loop.room, random: seeded(seed), sight: () => true, ground: () => flatGround, outfits: () => 4 });
  loop = new LoopbackMatch(flat(), null, {
    auto: false, launchCountdownS: 0, combatReport: true,
    soloSide: (id) => range.sideOf(id) ?? (id === PLAYER ? 'seal' : undefined),
    beforeStep: () => range.step(), beforeRoundStart: () => range.beforeRound(), trainerKeepsRound: () => range.active,
  });
  const heard: ServerEvent[] = [];
  const conn: Conn = { send: (frame) => { if (typeof frame === 'string') heard.push(JSON.parse(frame) as ServerEvent); }, close: () => {} };
  expect(loop.room.hello(PLAYER, conn, { type: 'hello', version: PROTOCOL_VERSION, name: 'TRAINEE', map: 'MP99' })).toBe(true);
  const { tick, feet } = player(loop);
  range.start(settings);
  open = { loop, range, heard, tick, feet };
  return open;
}

const settings = (o: Partial<RangeSettings> = {}): RangeSettings => ({
  drill: 'grenades', range: 'close', outfit: 'random', unlimitedAmmo: false, unlimitedGrenades: false, ...o,
});

/** The first throwable the player's pouch holds, and how many. */
function pouchItem(r: Rig): [string, number] {
  const entry = Object.entries(r.loop.room.player(PLAYER)!.grenades).find(([, n]) => n > 0);
  expect(entry, 'the seat carries a throwable').toBeDefined();
  return entry!;
}

describe('unlimited grenades', () => {
  it('on: a spent throwable is put back by the room, and the page told by the room\'s own kit event with the amount added', () => {
    const r = rig(settings({ unlimitedGrenades: true }));
    r.tick(30);
    const [kind, full] = pouchItem(r);
    const seat = r.loop.room.player(PLAYER)!;
    expect(seat.equipmentSlots.spend(kind)).not.toBeNull();       // a throw the room took
    expect(seat.grenades[kind]).toBe(full - 1);
    r.heard.length = 0;
    r.tick(12);
    expect(seat.grenades[kind]).toBe(full);
    const kits = r.heard.filter((e): e is Extract<ServerEvent, { type: 'kit' }> => e.type === 'kit');
    expect(kits.length).toBeGreaterThanOrEqual(1);
    const told = kits[0]!.equipment?.find((e) => e.kind === kind);
    expect(told?.added?.reduce((a, b) => a + b, 0)).toBe(1);   // the page adds it to its own count, exact with a throw in flight
    expect(kits[0]!.filled).toEqual([[], []]);                    // no firearm magazine was touched
    expect(kits[0]!.added).toEqual([[], []]);
  });

  it('off: the pouch is left as the game leaves it, and nothing is told', () => {
    const r = rig(settings({ unlimitedGrenades: false }));
    r.tick(30);
    const [kind, full] = pouchItem(r);
    r.loop.room.player(PLAYER)!.equipmentSlots.spend(kind);
    r.heard.length = 0;
    r.tick(12);
    expect(r.loop.room.player(PLAYER)!.grenades[kind]).toBe(full - 1);
    expect(r.heard.filter((e) => e.type === 'kit')).toEqual([]);
  });

  it('a full pouch is not told again: no kit event while nothing was spent', () => {
    const r = rig(settings({ unlimitedGrenades: true }));
    r.tick(30);
    r.heard.length = 0;
    r.tick(30);
    expect(r.heard.filter((e) => e.type === 'kit')).toEqual([]);
  });

  it('the room refuses it outside the page\'s own offline room', async () => {
    const { Room } = await import('../../../match/src/room');
    const room = new Room(flat(), null, {});
    const conn: Conn = { send: () => {}, close: () => {} };
    room.hello(PLAYER, conn, { type: 'hello', version: PROTOCOL_VERSION, name: 'P', map: 'MP99' });
    expect(room.trainerTopUp(PLAYER, { firearms: false, pouch: true })).toBe(false);
  });
});

describe('the grenade drill', () => {
  it('stands its targets in groups a grenade can catch: each near another, none in another, in the band ahead', () => {
    const r = rig(settings({ targets: 4 }));
    r.tick(30);
    const ids = r.range.list().map((t) => t.id);
    expect(ids).toHaveLength(4);
    const at = ids.map((id) => r.feet(id));
    const me = r.feet(PLAYER);
    const [lo, hi] = RANGES.close.metres.map((m) => m * UNITS_PER_METRE);
    const cluster = DRILLS.grenades.cluster!;
    at.forEach((p, i) => {
      const d = Math.hypot(p[0] - me[0], p[2] - me[2]);
      expect(d).toBeGreaterThanOrEqual(lo! - 1);
      expect(d).toBeLessThanOrEqual(hi! + 1);
      const others = at.filter((_, j) => j !== i).map((q) => Math.hypot(q[0] - p[0], q[2] - p[2]));
      expect(Math.min(...others)).toBeGreaterThanOrEqual(MIN_TARGET_SEPARATION - 1e-6);
      expect(Math.min(...others)).toBeLessThanOrEqual(cluster + 1e-6);
    });
  });

  it('is a drill of its own: targets stand still and never fire', () => {
    expect(DRILLS.grenades.moves).toBe(false);
    expect(DRILLS.grenades.firesBack).toBe(false);
    expect(DRILLS.grenades.seconds).toBeNull();
    expect(DRILLS.grenades.cluster).toBeGreaterThan(MIN_TARGET_SEPARATION);
  });
});

describe('a blast read back from the room', () => {
  it('an M67 let go at a target\'s feet: the room\'s report names the target, the damage and the kill, as one detonation', () => {
    const r = rig(settings({ targets: 2 }));
    r.tick(30);
    const room = r.loop.room;
    const [kind] = pouchItem(r);
    const target = r.range.list()[0]!.id;
    const at = r.feet(target);
    const me = room.player(PLAYER)!;
    me.sim.walker.place(at[0] + 4, at[1] + 20, at[2] + 4);          // beside the target
    r.tick(60);                                                        // landed, and the throw's command has its frame
    const st = me.sim.walker.state;
    room.text(PLAYER, { type: 'throw', seq: me.sim.seq, kind, from: [st.x, st.y + 15.4, st.z], velocity: [0, 0, 0] });
    me.sim.walker.place(at[0] + 600, at[1] + 20, at[2]);             // walks off before the fuse
    r.heard.length = 0;
    r.tick(5 * TICK_HZ);
    const reports = r.heard.filter((e): e is CombatReport => e.type === 'combat');
    const outcomes = reports.map((c) => blastOutcomeOf(c, PLAYER, () => kind, isTargetSeat)).filter((o): o is BlastOutcome => o !== null);
    expect(outcomes.length).toBeGreaterThanOrEqual(1);
    const first = outcomes.find((o) => o.target === target)!;
    expect(first).toBeDefined();
    expect(first.weapon).toBe(kind);
    expect(first.damage).toBeGreaterThan(0);
    const tally = new GrenadeTally();
    for (const o of outcomes) tally.blast(o);
    expect(tally.summary().detonations).toBe(1);                       // every report of the one blast, one detonation
    expect(tally.summary().targetsHit).toBe(new Set(outcomes.map((o) => o.target)).size);
    expect(tally.summary().kills).toBe(outcomes.filter((o) => o.killed).length);
  });
});

describe('the grenade tally', () => {
  const o = (tick: number, target: number, damage: number, killed = false, weapon = 'M67'): BlastOutcome => ({ tick, weapon, target, damage, killed, metres: 2 });
  it('one detonation per tick and item: its targets, damage and kills; the most caught in one', () => {
    const t = new GrenadeTally();
    t.blast(o(100, 101, 40, true));
    t.blast(o(100, 102, 25));
    t.blast(o(400, 103, 60, true));
    expect(t.summary()).toEqual({ detonations: 2, targetsHit: 3, damage: 125, kills: 2, mostInOne: 2 });
    expect(t.last()).toEqual({ tick: 400, weapon: 'M67', targets: 1, damage: 60, kills: 1 });
    t.reset();
    expect(t.summary()).toEqual({ detonations: 0, targetsHit: 0, damage: 0, kills: 0, mostInOne: 0 });
    expect(t.last()).toBeNull();
  });
  it('reads only the player\'s blasts on targets that the room laid', () => {
    const base = {
      type: 'combat', eventId: 1, tick: 5, round: 1, map: 'MP99', status: 'applied', request: 'blast', reason: null, weapon: 121,
      attacker: { id: PLAYER, team: 'seal' }, target: { id: 101, team: 'terrorist' }, part: null, hitLocations: [], distance: 10,
      distanceMetres: 1, healthBefore: null, healthAfter: null, armourBefore: null, armourAfter: null, rawDamage: 30, damageApplied: 30,
      killed: false, selfDamage: false, friendlyFire: false, point: null, direction: null, hitLocation: null, hitLocationNames: [],
      struckPartHealthChange: null, totalBodyPartHealthChange: null,
    } as CombatReport;
    const name = (): string => 'M67';
    expect(blastOutcomeOf(base, PLAYER, name, isTargetSeat)).toEqual({ tick: 5, weapon: 'M67', target: 101, damage: 30, killed: false, metres: 1 });
    expect(blastOutcomeOf({ ...base, request: 'fire' }, PLAYER, name, isTargetSeat)).toBeNull();
    expect(blastOutcomeOf({ ...base, status: 'miss' }, PLAYER, name, isTargetSeat)).toBeNull();
    expect(blastOutcomeOf({ ...base, attacker: { id: 7, team: 'seal' } }, PLAYER, name, isTargetSeat)).toBeNull();
    expect(blastOutcomeOf({ ...base, target: { id: PLAYER, team: 'seal' } }, PLAYER, name, isTargetSeat)).toBeNull();
  });
});
