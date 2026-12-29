import { afterEach, describe, expect, it } from 'vitest';
import type { Conn } from '../../../match/src/room';
import { LoopbackMatch, type LoopbackOptions } from '../../src/net/loopback';
import { PROTOCOL_VERSION, TICK_HZ, type ServerEvent } from '../../src/net/protocol';
import { DRILLS, MAX_TARGETS, MIN_TARGET_SEPARATION, RANGES, UNITS_PER_METRE, yawGap, yawToward, type V3 } from '../../src/aimTrainer/drills';
import { isTargetSeat, PLAYER_RESPAWN_TICKS, TARGET_SEAT_BASE, TargetRange, type RangeSettings } from '../../src/aimTrainer/range';
import { flat, flatGround, PLAYER, player, seeded } from './fixture';

/**
 * The aim trainer's targets in the page's own room (`AIM_TRAINER_ADAPTATION`): real seats of the room, seated where the
 * trainer asks (`Room.seatRuleRelease`, the Forge's release row), hit and killed by the room alone. A flat map; no disc.
 */

interface Rig {
  loop: LoopbackMatch;
  range: TargetRange;
  heard: ServerEvent[];
  hellos: { id: number; types: unknown }[];
  tick(n?: number): void;
  targets(): number[];
  feet(id: number): V3;
  kill(target: number): void;
  finished: number;
}

let open: Rig | null = null;
afterEach(() => { open?.range.stop(); open?.loop.stop(); open = null; });

function rig(settings: RangeSettings, rules: 'classic' | 'respawn' = 'classic', seed = 7, extra: Partial<LoopbackOptions> = {}): Rig {
  let loop!: LoopbackMatch;
  const out = { finished: 0 } as Rig;
  const range = new TargetRange({
    room: () => loop.room, random: seeded(seed), sight: () => true, ground: () => flatGround, outfits: () => 4,
    onFinished: () => { out.finished++; },
  });
  loop = new LoopbackMatch(flat(), null, {
    auto: false, launchCountdownS: 0, rules, respawnRules: rules === 'respawn',
    soloSide: (id) => range.sideOf(id) ?? (id === PLAYER ? 'seal' : undefined),
    beforeStep: () => range.step(), beforeRoundStart: () => range.beforeRound(), trainerKeepsRound: () => range.active, ...extra,
  });
  const room = loop.room;
  const hellos: Rig['hellos'] = [];
  const release = room.seatRuleRelease.bind(room);
  room.seatRuleRelease = (id, conn, ev, at, yaw, side, spawner) => { hellos.push({ id, types: ev.types }); return release(id, conn, ev, at, yaw, side, spawner); };
  const heard: ServerEvent[] = [];
  const conn: Conn = { send: (frame) => { if (typeof frame === 'string') heard.push(JSON.parse(frame) as ServerEvent); }, close: () => {} };
  expect(room.hello(PLAYER, conn, { type: 'hello', version: PROTOCOL_VERSION, name: 'TRAINEE', map: 'MP99' })).toBe(true);
  const { tick, feet, kill } = player(loop);
  const targets = (): number[] => room.lobby.players().filter((m) => m.id !== PLAYER).map((m) => m.id);
  Object.assign(out, { loop, range, heard, hellos, tick, targets, feet, kill });
  range.start(settings);
  open = out;
  return out;
}

const settings = (o: Partial<RangeSettings> = {}): RangeSettings => ({ drill: 'static', range: 'medium', outfit: 'random', unlimitedAmmo: false, ...o });

describe('the static range', () => {
  it('seats the drill\'s targets on the other side, in the band, ahead, each facing the player', () => {
    const r = rig(settings());
    r.tick(30);
    const ids = r.targets();
    expect(ids).toHaveLength(DRILLS.static.targets);
    const room = r.loop.room;
    const me = r.feet(PLAYER);
    const lane = r.range.laneOf()!;
    expect(lane.feet).toEqual(me);                     // set up where the player stood
    const [lo, hi] = RANGES.medium.metres;
    for (const id of ids) {
      const p = room.player(id)!;
      expect(id).toBeGreaterThanOrEqual(TARGET_SEAT_BASE);
      expect(r.range.isTarget(id)).toBe(true);
      expect(isTargetSeat(id)).toBe(true);
      expect(p.team).toBe('terrorist');
      expect(p.alive).toBe(true);
      const at = r.feet(id);
      const metres = Math.hypot(at[0] - me[0], at[2] - me[2]) / UNITS_PER_METRE;
      expect(metres).toBeGreaterThanOrEqual(lo - 1);
      expect(metres).toBeLessThanOrEqual(hi + 1);
      expect(yawGap(yawToward(me, at), lane.yaw)).toBeLessThanOrEqual(DRILLS.static.arcDeg + 2);
      expect(yawGap(p.sim.walker.state.yaw, yawToward(at, me))).toBeLessThan(5);
    }
    expect(r.range.sideOf(ids[0]!)).toBe('terrorist');
    expect(r.range.sideOf(PLAYER)).toBeUndefined();
    expect(isTargetSeat(PLAYER)).toBe(false);
  });

  it('asks the room for the outfit chosen, or a random one of the side\'s', () => {
    const fixed = rig(settings({ outfit: 2 }));
    fixed.tick(10);
    expect(fixed.hellos.length).toBeGreaterThan(0);
    for (const h of fixed.hellos) expect(h.types).toEqual({ seal: 2, terrorist: 2 });
    fixed.range.stop(); fixed.loop.stop(); open = null;
    const random = rig(settings({ drill: 'static', outfit: 'random' }), 'classic', 99);
    random.tick(10);
    const picked = new Set(random.hellos.map((h) => (h.types as { terrorist: number }).terrorist));
    for (const t of picked) { expect(t).toBeGreaterThanOrEqual(0); expect(t).toBeLessThan(4); }
  });

  it('a kill frees the seat at once and the round plays on; a new target takes its place', () => {
    const r = rig(settings());
    r.tick(30);
    const room = r.loop.room;
    const victim = r.targets()[0]!;
    r.kill(victim);
    expect(room.lobby.member(victim), 'the corpse leaves its seat inside the kill').toBeUndefined();
    expect(r.heard.some((e) => e.type === 'eliminated')).toBe(false);
    expect(room.stats().round).toBe(1);
    r.tick(DRILLS.static.respawnTicks[1] + 10);
    expect(r.targets()).toHaveLength(DRILLS.static.targets);
    expect(room.stats().round).toBe(1);
  });

  it('stops: every target leaves and none comes back', () => {
    const r = rig(settings());
    r.tick(30);
    r.range.stop();
    r.tick(120);
    expect(r.targets()).toEqual([]);
    expect(r.range.active).toBe(false);
  });
});

describe('a new round', () => {
  it('a round that ends on its clock: the range is set up again in the next one', () => {
    const r = rig(settings(), 'classic', 7, { roundSeconds: 3 });
    r.tick(30);
    const room = r.loop.room;
    expect(r.targets()).toHaveLength(DRILLS.static.targets);
    const hellos = r.hellos.length;
    for (let i = 0; i < TICK_HZ * 40 && room.stats().round < 2; i++) r.tick();
    expect(room.stats().round).toBe(2);
    r.tick(60);
    expect(r.targets().filter((id) => room.player(id)?.alive)).toHaveLength(DRILLS.static.targets);
    expect(r.hellos.length, 'seated afresh, not carried over').toBeGreaterThan(hellos);
    expect(r.hellos.every((h) => h.id >= TARGET_SEAT_BASE)).toBe(true);
  });
});

describe('respawn rules', () => {
  it('a kill leaves the body down a moment, then the seat is freed and filled', () => {
    const r = rig(settings(), 'respawn');
    r.tick(30);
    const room = r.loop.room;
    const victim = r.targets()[0]!;
    r.kill(victim);
    expect(room.lobby.member(victim), 'the body stays down at first').toBeDefined();
    expect(room.player(victim)?.alive).toBe(false);
    r.tick(TICK_HZ * 3);
    expect(r.targets().filter((id) => room.player(id)?.alive)).toHaveLength(DRILLS.static.targets);
  });
});

describe('moving targets', () => {
  it('move side to side but stay near their posts', () => {
    const r = rig(settings({ drill: 'moving', range: 'close' }), 'classic', 3);
    r.tick(30);
    const ids = r.targets();
    expect(ids).toHaveLength(DRILLS.moving.targets);
    const start = new Map(ids.map((id) => [id, r.feet(id)]));
    let moved = 0;
    for (let s = 0; s < 8; s++) {
      r.tick(TICK_HZ);
      for (const id of ids) {
        const a = start.get(id)!, b = r.feet(id);
        const d = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (d > 5) moved++;
        expect(d, `target ${id} after ${s + 1} s`).toBeLessThan(DRILLS.moving.tether + 30);
      }
    }
    expect(moved).toBeGreaterThan(0);
  });
});

describe('reaction pop-ups', () => {
  it('shows one target at a time, the next after each kill, and ends the run on the clock', () => {
    const r = rig(settings({ drill: 'reaction', range: 'medium' }));
    r.tick(TICK_HZ * 2);
    const room = r.loop.room;
    const alive = (): number[] => r.targets().filter((id) => room.player(id)?.alive);
    expect(alive()).toHaveLength(1);
    const first = alive()[0]!;
    const firstAt = r.feet(first);
    r.kill(first);
    expect(alive()).toHaveLength(0);
    r.tick(DRILLS.reaction.respawnTicks[1] + 5);
    expect(alive()).toHaveLength(1);
    expect(r.feet(alive()[0]!)).not.toEqual(firstAt);
    expect(r.range.timeLeft()).toBeGreaterThan(0);
    r.tick(TICK_HZ * (DRILLS.reaction.seconds! + 1));
    expect(r.finished).toBe(1);
    expect(r.range.active).toBe(false);
    expect(r.targets()).toEqual([]);
  });
});

describe('the duel', () => {
  it('its targets turn on the player and fire, and the room hurts the player', () => {
    const r = rig(settings({ drill: 'duel', range: 'close' }), 'classic', 5);
    const room = r.loop.room;
    const fired: number[] = [];
    const text = room.text.bind(room);
    room.text = (id, ev) => { if (ev.type === 'fire' && id !== PLAYER) fired.push(id); text(id, ev); };
    const before = room.player(PLAYER)!.health.hp.reduce((a, b) => a + b, 0);
    for (let s = 0; s < 20 && room.player(PLAYER)?.alive && room.player(PLAYER)!.health.hp.reduce((a, b) => a + b, 0) === before; s++) r.tick(TICK_HZ);
    expect(fired.length).toBeGreaterThan(0);
    expect(fired.every((id) => r.range.isTarget(id))).toBe(true);
    const after = room.player(PLAYER)?.alive ? room.player(PLAYER)!.health.hp.reduce((a, b) => a + b, 0) : 0;
    expect(after).toBeLessThan(before);
  });

  it('the other drills never fire', () => {
    const r = rig(settings({ drill: 'moving', range: 'close' }));
    const room = r.loop.room;
    const fired: number[] = [];
    const text = room.text.bind(room);
    room.text = (id, ev) => { if (ev.type === 'fire' && id !== PLAYER) fired.push(id); text(id, ev); };
    r.tick(TICK_HZ * 10);
    expect(fired).toEqual([]);
  });
});

describe('unlimited ammo', () => {
  it('on: the magazine in the weapon is topped up and the page told by the room\'s own kit event', () => {
    const r = rig(settings({ unlimitedAmmo: true }));
    r.tick(30);
    const me = r.loop.room.player(PLAYER)!;
    const ring = me.mags[0];
    const slots = ring.state().slots;
    slots[ring.state().current] = 3;
    ring.restore({ slots, current: ring.state().current });
    r.heard.length = 0;
    r.tick(12);
    expect(ring.rounds()).toBe(ring.capacity);
    const kit = r.heard.find((e): e is Extract<ServerEvent, { type: 'kit' }> => e.type === 'kit');
    expect(kit).toBeDefined();
    expect(kit!.filled?.[0]).toEqual([ring.state().current]);
    expect(kit!.added?.[0]).toEqual([ring.capacity - 3]);
  });

  it('off: the magazine is left as the game leaves it', () => {
    const r = rig(settings({ unlimitedAmmo: false }));
    r.tick(30);
    const ring = r.loop.room.player(PLAYER)!.mags[0];
    const slots = ring.state().slots;
    slots[ring.state().current] = 3;
    ring.restore({ slots, current: ring.state().current });
    r.heard.length = 0;
    r.tick(30);
    expect(ring.rounds()).toBe(3);
    expect(r.heard.some((e) => e.type === 'kit')).toBe(false);
  });
});

describe('the lane', () => {
  it('waits for the player to be in the room and alive before placing anything', () => {
    let loop!: LoopbackMatch;
    const range = new TargetRange({ room: () => loop.room, stem: () => 'MP99', random: seeded(1), sight: () => true, ground: () => flatGround, outfits: () => 4 });
    loop = new LoopbackMatch(flat(), null, {
      auto: false, launchCountdownS: 0, soloSide: (id) => range.sideOf(id) ?? (id === PLAYER ? 'seal' : undefined), beforeStep: () => range.step(),
    });
    range.start(settings());
    for (let i = 0; i < 30; i++) loop.room.step();
    expect(loop.room.lobby.players()).toEqual([]);
    expect(range.status()).toMatch(/spawn/i);
    range.stop(); loop.stop();
  });

  it('says so when there is no open ground in the band ahead', () => {
    let loop!: LoopbackMatch;
    const range = new TargetRange({ room: () => loop.room, stem: () => 'MP99', random: seeded(1), sight: () => false, ground: () => flatGround, outfits: () => 4 });
    loop = new LoopbackMatch(flat(), null, {
      auto: false, launchCountdownS: 0, soloSide: (id) => range.sideOf(id) ?? (id === PLAYER ? 'seal' : undefined), beforeStep: () => range.step(),
    });
    const conn: Conn = { send() {}, close() {} };
    loop.room.hello(PLAYER, conn, { type: 'hello', version: PROTOCOL_VERSION, name: 'TRAINEE', map: 'MP99' });
    range.start(settings());
    for (let i = 0; i < 30; i++) loop.room.step();
    expect(loop.room.lobby.players().map((m) => m.id)).toEqual([PLAYER]);
    expect(range.status()).toMatch(/open ground/i);
    range.stop(); loop.stop();
  });
});

describe('the player killed in a run', () => {
  /** The round's first 16 s played with the range stopped (past every mode's elimination watch), then the drill started. */
  const pastTheWatch = (r: Rig, o: Partial<RangeSettings>): void => {
    r.range.stop();
    r.tick(TICK_HZ * 16);
    r.range.start(settings(o));
    r.tick(TICK_HZ / 2);
  };
  /** One point left in every part (a test's shortcut: the trainer never writes health), so a duel target's hit kills. */
  const weaken = (r: Rig): void => { r.loop.room.player(PLAYER)!.health.hp.fill(1); };
  const untilDead = (r: Rig): void => {
    for (let i = 0; i < TICK_HZ * 40 && r.loop.room.player(PLAYER)!.alive; i++) r.tick();
    expect(r.loop.room.player(PLAYER)!.alive).toBe(false);
  };

  it('classic: the round plays on; after the pause the player is back where the range was set up, whole, and the range is set up again', () => {
    const r = rig(settings({ drill: 'duel', range: 'close' }), 'classic', 5);
    const room = r.loop.room;
    pastTheWatch(r, { drill: 'duel', range: 'close' });
    const lane = r.range.laneOf()!;
    expect(r.targets()).toHaveLength(DRILLS.duel.targets);
    weaken(r);
    untilDead(r);
    const heardAtDeath = r.heard.length, round = room.round;
    expect(r.range.deaths()).toBe(1);
    expect(r.range.status()).toMatch(/killed/i);
    r.tick(PLAYER_RESPAWN_TICKS - 2);
    expect(room.player(PLAYER)!.alive).toBe(false);          // the pause
    expect(r.range.status()).toMatch(/killed/i);
    r.tick(4);
    const me = room.player(PLAYER)!;
    expect(me.alive).toBe(true);
    expect(room.round).toBe(round);
    expect(room.roundRunning).toBe(true);
    expect(r.heard.some((e) => e.type === 'eliminated')).toBe(false);
    expect(r.heard.slice(heardAtDeath).some((e) => e.type === 'spawn' && e.id === PLAYER)).toBe(true);
    const at = r.feet(PLAYER);
    expect(Math.hypot(at[0] - lane.feet[0], at[2] - lane.feet[2])).toBeLessThan(2);
    expect(yawGap(me.sim.walker.state.yaw, lane.yaw)).toBeLessThan(1);
    expect(Math.min(...me.health.hp)).toBeGreaterThan(1);    // a new body's health
    r.tick(TICK_HZ);
    expect(r.range.status()).toBeNull();
    expect(r.targets()).toHaveLength(DRILLS.duel.targets);   // the range set up again
    expect(r.range.deaths()).toBe(1);
  });

  it('stopping the run while the player is down hands the round back to the game: that side is eliminated as the game would', () => {
    const r = rig(settings({ drill: 'duel', range: 'close' }), 'classic', 5);
    pastTheWatch(r, { drill: 'duel', range: 'close' });
    weaken(r);
    untilDead(r);
    r.range.stop();
    r.tick(TICK_HZ);
    expect(r.heard.some((e) => e.type === 'eliminated')).toBe(true);
    expect(r.loop.room.player(PLAYER)!.alive).toBe(false);
  });

  it('respawn rules: the trainer brings the player back at the range too, before the game\'s own respawn press', () => {
    const r = rig(settings({ drill: 'duel', range: 'close' }), 'respawn', 5);
    const room = r.loop.room;
    r.tick(TICK_HZ);
    const lane = r.range.laneOf()!;
    weaken(r);
    untilDead(r);
    r.tick(PLAYER_RESPAWN_TICKS + 2);
    expect(room.player(PLAYER)!.alive).toBe(true);
    const at = r.feet(PLAYER);
    expect(Math.hypot(at[0] - lane.feet[0], at[2] - lane.feet[2])).toBeLessThan(2);
  });

  it('a new run counts its own deaths', () => {
    const r = rig(settings({ drill: 'duel', range: 'close' }), 'classic', 5);
    pastTheWatch(r, { drill: 'duel', range: 'close' });
    weaken(r);
    untilDead(r);
    expect(r.range.deaths()).toBe(1);
    r.range.start(settings({ drill: 'duel', range: 'close' }));
    expect(r.range.deaths()).toBe(0);
  });
});

describe('the number of targets', () => {
  const apart = (r: Rig, ids: number[]): number => {
    let least = Infinity;
    for (const a of ids) for (const b of ids) if (a < b) { const p = r.feet(a), q = r.feet(b); least = Math.min(least, Math.hypot(p[0] - q[0], p[2] - q[2])); }
    return least;
  };

  it('the count chosen stands at once: a side\'s full eight at close range, apart, in the band and the arc', () => {
    const r = rig(settings({ drill: 'static', range: 'close', targets: MAX_TARGETS }));
    r.tick(30);
    const ids = r.targets();
    expect(ids).toHaveLength(MAX_TARGETS);
    expect(r.range.status()).toBeNull();
    expect(apart(r, ids)).toBeGreaterThanOrEqual(MIN_TARGET_SEPARATION - 1);
    const me = r.feet(PLAYER), lane = r.range.laneOf()!, [lo, hi] = RANGES.close.metres;
    for (const id of ids) {
      const at = r.feet(id), metres = Math.hypot(at[0] - me[0], at[2] - me[2]) / UNITS_PER_METRE;
      expect(metres).toBeGreaterThanOrEqual(lo - 1);
      expect(metres).toBeLessThanOrEqual(hi + 1);
      expect(yawGap(yawToward(me, at), lane.yaw)).toBeLessThanOrEqual(DRILLS.static.arcDeg + 2);
    }
  });

  it('one; and the reaction drill with three up at once, each kill bringing the next', () => {
    const one = rig(settings({ targets: 1 }));
    one.tick(30);
    expect(one.targets()).toHaveLength(1);
    one.range.stop(); one.loop.stop(); open = null;
    const r = rig(settings({ drill: 'reaction', range: 'close', targets: 3 }));
    r.tick(30);
    const first = r.targets();
    expect(first).toHaveLength(3);
    r.kill(first[0]!);
    expect(r.targets()).toHaveLength(2);
    r.tick(DRILLS.reaction.respawnTicks[1] + 2);
    expect(r.targets()).toHaveLength(3);
  });

  it('without a choice, the drill\'s own; never more than a side\'s eight seats, never fewer than one', () => {
    const counts: number[] = [];
    for (const targets of [undefined, 20, 0]) {
      const r = rig(settings({ drill: 'moving', range: 'medium', ...(targets === undefined ? {} : { targets }) }));
      r.tick(30);
      counts.push(r.targets().length);
      r.range.stop(); r.loop.stop(); open = null;
    }
    expect(counts).toEqual([DRILLS.moving.targets, MAX_TARGETS, 1]);
  });
});

describe('a target taken away (TARGET_TRACKING_ADAPTATION)', () => {
  it('leaves the room alive, and the next one comes after the drill\'s own wait; no other seat can be', () => {
    const r = rig(settings({ drill: 'tracking' }));
    r.tick(30);
    const [first] = r.targets();
    expect(r.targets()).toHaveLength(1);
    expect(r.range.replace(PLAYER)).toBe(false);
    expect(r.range.replace(first!)).toBe(true);
    expect(r.targets()).toHaveLength(0);
    expect(r.range.replace(first!)).toBe(false);
    expect(r.heard.some((e) => e.type === 'kill')).toBe(false);
    r.tick(DRILLS.tracking.respawnTicks[1] + 2);
    expect(r.targets()).toHaveLength(1);
    expect(r.loop.room.player(PLAYER)!.alive).toBe(true);
  });

  it('its targets are called what the range is told, TARGET otherwise', () => {
    const r = rig(settings());
    r.tick(5);
    expect(r.loop.room.lobby.member(r.targets()[0]!)!.name).toBe('TARGET');
  });
});
