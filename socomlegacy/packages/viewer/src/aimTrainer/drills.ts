/**
 * The test room's aim trainer: its drills and ranges, where a target may stand, and how a moving target moves.
 *
 * A BROWSER ADDITION WITH NO ORIGINAL (`AIM_TRAINER_ADAPTATION`, product track, as the test room's zombies are,
 * `TEST_ROOM_ZOMBIES_ADAPTATION`): SOCOM II had no firing range. Every number in this file is the trainer's own
 * choice, tuned for practice, not read from the game; none of them reaches the game's own rules. What the trainer does
 * not invent: the targets are seats of the page's own offline room, wearing the map's own outfits, hit and killed by the
 * room's own damage model (`./range`). Pure: no room, no page.
 */

/** The label every part of the trainer names itself by. */
export const AIM_TRAINER_ADAPTATION = 'the test room\'s aim trainer: a browser addition with no original -- targets are seats of the page\'s own offline room, hit by the room\'s own damage' as const;

export type V3 = [number, number, number];
/** The drills the aim trainer's panel offers (`DRILL_ORDER`). */
export type TrainerDrillId = 'static' | 'moving' | 'reaction' | 'duel' | 'grenades';
/** Every drill a range runs: the panel's, and the target tracking mode's own (`../targetTracking/mode`). */
export type DrillId = TrainerDrillId | 'tracking';
export type RangeId = 'close' | 'medium' | 'long' | 'extreme' | 'mixed';
/** A stance as `../net/protocol` `STANCE_CODES` numbers it: 0 stand, 1 crouch, 2 prone. */
export type Stance = 0 | 1 | 2;

/** World units a metre (the weapon tables' metres, as `CombatReport.distanceMetres` divides by). */
export const UNITS_PER_METRE = 10;
/** How far above or below the player's floor a target may stand: 4 m, so none stands on a far roof or in a pit. */
export const FLOOR_DRIFT = 40;

export interface DrillSpec {
  id: DrillId;
  name: string;
  /** One line for the panel. */
  blurb: string;
  /** Targets up at once unless the player chooses another count (`targetCount`, 1 to `MAX_TARGETS`). */
  targets: number;
  /** Whether a target strafes, changes stance and peeks (`stepMotion`). */
  moves: boolean;
  /** Whether a target turns on the player and fires (the duel). */
  firesBack: boolean;
  /** A timed run's length, seconds; null runs until stopped. */
  seconds: number | null;
  /** Half the arc ahead of the lane a target may stand in, degrees. */
  arcDeg: number;
  /** The wait before a new target replaces a killed one, the least and the most, room ticks (60 a second). */
  respawnTicks: [number, number];
  /** How far a moving target may stray sideways from where it was placed, world units; 0 for one that stands. */
  tether: number;
  /** The least distance between two targets, world units. */
  separation: number;
  /**
   * AIM_TRAINER_GRENADES_ADAPTATION: a new target stands within this of a standing one (world units), so they stand in
   * groups one grenade's blast can catch; absent, targets are only kept apart. The first of a group stands anywhere.
   */
  cluster?: number;
}

export const DRILLS: Readonly<Record<DrillId, DrillSpec>> = {
  static: {
    id: 'static', name: 'Static range', blurb: 'Targets stand, crouch or lie still. Learn each gun\'s spread and recoil; go for the head.',
    targets: 5, moves: false, firesBack: false, seconds: null, arcDeg: 35, respawnTicks: [45, 75], tether: 0, separation: 35,
  },
  moving: {
    id: 'moving', name: 'Moving targets', blurb: 'Targets strafe, stop, crouch, go prone and peek. Track them.',
    targets: 3, moves: true, firesBack: false, seconds: null, arcDeg: 40, respawnTicks: [60, 90], tether: 40, separation: 60,
  },
  reaction: {
    id: 'reaction', name: 'Reaction pop-ups', blurb: 'Targets pop up anywhere ahead, one at a time unless you choose more. Kill as many as you can in 60 seconds.',
    targets: 1, moves: false, firesBack: false, seconds: 60, arcDeg: 75, respawnTicks: [20, 60], tether: 0, separation: 0,
  },
  duel: {
    id: 'duel', name: 'Duel', blurb: 'Targets move and shoot back. Win the fight.',
    targets: 2, moves: true, firesBack: true, seconds: null, arcDeg: 35, respawnTicks: [90, 150], tether: 30, separation: 60,
  },
  grenades: {
    id: 'grenades', name: 'Grenade targets',
    blurb: 'Targets stand still in groups, close enough for one grenade to catch several. Grenades at the range (Training, F4) keeps your pouch full and shows what each throw did.',
    targets: 4, moves: false, firesBack: false, seconds: null, arcDeg: 30, respawnTicks: [90, 150], tether: 0, separation: 20, cluster: 50,
  },
  // TARGET_TRACKING_ADAPTATION (`../targetTracking/mode`): one target moving as the moving drill's do, the next up at once.
  // It is that mode's drill, never the trainer panel's.
  tracking: {
    id: 'tracking', name: 'Target tracking', blurb: 'One person at a time strafes, stops, crouches, goes prone and peeks. Keep your crosshair on them.',
    targets: 1, moves: true, firesBack: false, seconds: null, arcDeg: 40, respawnTicks: [15, 15], tether: 40, separation: 0,
  },
};
/** The panel's drills, in its order. */
export const DRILL_ORDER: readonly TrainerDrillId[] = ['static', 'moving', 'reaction', 'duel', 'grenades'];

/**
 * The most targets a player may choose: a side's seats, the room's 8 a side (`../../../match/src/room` `teamSize`, the
 * `Lobby`'s `TEAM_SIZE`), every one on the side the player is not on.
 */
export const MAX_TARGETS = 8;
/**
 * The least distance between two targets, world units (1.5 m): when the band ahead is too small for the drill's own
 * spacing at the count chosen, the spacing is eased down to this, so bodies never stand in one another.
 */
export const MIN_TARGET_SEPARATION = 15;

/** How many targets a drill keeps up: the count asked for, rounded and held to 1..`MAX_TARGETS`; none, the drill's own. */
export function targetCount(drill: DrillId, asked?: number): number {
  if (asked === undefined || !Number.isFinite(asked)) return DRILLS[drill].targets;
  return Math.max(1, Math.min(MAX_TARGETS, Math.round(asked)));
}

export const RANGES: Readonly<Record<RangeId, { name: string; metres: [number, number] }>> = {
  close: { name: 'Close (5-15 m)', metres: [5, 15] },
  medium: { name: 'Medium (15-35 m)', metres: [15, 35] },
  long: { name: 'Long (35-70 m)', metres: [35, 70] },
  extreme: { name: 'Extreme (70-120 m)', metres: [70, 120] },
  mixed: { name: 'Mixed (5-70 m)', metres: [5, 70] },
};
export const RANGE_ORDER: readonly RangeId[] = ['close', 'medium', 'long', 'extreme', 'mixed'];

const wrap = (deg: number): number => ((deg % 360) + 360) % 360;

/** The look's yaw from `from` toward `to`, degrees: the room's convention (`../net/shotCone` `faceToward`), 0 down -z. */
export function yawToward(from: readonly number[], to: readonly number[]): number {
  return wrap((Math.atan2(-(to[0]! - from[0]!), -(to[2]! - from[2]!)) * 180) / Math.PI);
}

/** The angle between two yaws the short way round, degrees (0..180). */
export function yawGap(a: number, b: number): number {
  const d = Math.abs(wrap(a) - wrap(b));
  return d > 180 ? 360 - d : d;
}

/** A body's right, in the world, for a look of `yaw` degrees: the stick's `right` moves the body along it. */
export function rightOf(yaw: number): [number, number] {
  const r = (yaw * Math.PI) / 180;
  return [Math.cos(r), -Math.sin(r)];
}

export interface PlaceAsk {
  /** Standing points: the flood of reachable ground around the lane (`../zombies/spawns` `ZombieSpawnMap.points`). */
  candidates: readonly V3[];
  /** Where the range was set up: the player's feet and look then. */
  lane: { feet: V3; yaw: number };
  metres: readonly [number, number];
  arcDeg: number;
  /** Where the other targets stand. */
  occupied: readonly V3[];
  separation: number;
  /** Whether the player would see a body at the point. */
  visible: (point: V3) => boolean;
  /** AIM_TRAINER_GRENADES_ADAPTATION: with `within`, a point must stand within it of one of these (a group's members). */
  near?: readonly V3[];
  within?: number;
  random: () => number;
  /** How many points to try before giving up. */
  tries?: number;
}

/** A point a target may stand at: in the band, inside the arc ahead, near the lane's floor, apart from the others, in sight. Null: none. */
export function chooseTargetPoint(ask: PlaceAsk): V3 | null {
  const { lane } = ask;
  const lo = ask.metres[0] * UNITS_PER_METRE, hi = ask.metres[1] * UNITS_PER_METRE;
  const pool: number[] = [];
  for (let i = 0; i < ask.candidates.length; i++) {
    const p = ask.candidates[i]!;
    const d = Math.hypot(p[0] - lane.feet[0], p[2] - lane.feet[2]);
    if (d < lo || d > hi || Math.abs(p[1] - lane.feet[1]) > FLOOR_DRIFT) continue;
    if (yawGap(yawToward(lane.feet, p), lane.yaw) > ask.arcDeg) continue;
    pool.push(i);
  }
  const tries = Math.min(pool.length, ask.tries ?? 240);
  for (let k = 0; k < tries; k++) {
    const j = k + Math.min(pool.length - k - 1, Math.floor(ask.random() * (pool.length - k)));
    const swap = pool[j]!; pool[j] = pool[k]!; pool[k] = swap;
    const p = ask.candidates[swap]!;
    if (ask.occupied.some((o) => Math.hypot(o[0] - p[0], o[2] - p[2]) < ask.separation)) continue;
    if (ask.near?.length && ask.within !== undefined && !ask.near.some((o) => Math.hypot(o[0] - p[0], o[2] - p[2]) <= ask.within!)) continue;
    if (!ask.visible(p)) continue;
    return [p[0], p[1], p[2]];
  }
  return null;
}

/**
 * The stance a new target takes: a static one stands, crouches or lies prone (to practise each height); a grenade target
 * too, more often low (a grenade is for the target a round cannot reach); the others stand.
 */
export function openingStance(drill: DrillId, random: () => number): Stance {
  if (drill !== 'static' && drill !== 'grenades') return 0;
  const r = random();
  if (drill === 'grenades') return r < 0.5 ? 0 : r < 0.85 ? 1 : 2;
  return r < 0.6 ? 0 : r < 0.9 ? 1 : 2;
}

/** A moving target's plan: which way it strafes, its stance and its peek, each until a tick. */
export interface Motion {
  strafe: -1 | 0 | 1; strafeUntil: number;
  stance: Stance; stanceUntil: number;
  lean: -1 | 0 | 1; leanUntil: number;
}

export function newMotion(): Motion {
  return { strafe: 0, strafeUntil: 0, stance: 0, stanceUntil: 0, lean: 0, leanUntil: 0 };
}

const TICKS = 60;
const span = (random: () => number, lo: number, hi: number): number => Math.round((lo + random() * (hi - lo)) * TICKS);

/**
 * One tick of a moving target's plan. `lateral`: how far it stands to the right (+) or left (-) of where it was placed,
 * world units; past `tether` a strafe away from its post turns back. Prone, it neither strafes nor peeks.
 */
export function stepMotion(m: Motion, tick: number, lateral: number, tether: number, random: () => number): Motion {
  const n: Motion = { ...m };
  if (tick >= n.stanceUntil) {
    if (n.stance !== 0) { n.stance = 0; n.stanceUntil = tick + span(random, 1.5, 3.5); }
    else {
      const r = random();
      if (r < 0.22) { n.stance = 1; n.stanceUntil = tick + span(random, 0.8, 2); }
      else if (r < 0.28) { n.stance = 2; n.stanceUntil = tick + span(random, 1.5, 3); }
      else n.stanceUntil = tick + span(random, 1, 3);
    }
  }
  if (n.stance === 2) { n.strafe = 0; n.lean = 0; return n; }
  if (tick >= n.strafeUntil) {
    const r = random();
    n.strafe = r < 0.2 ? 0 : r < 0.6 ? -1 : 1;
    n.strafeUntil = tick + span(random, 0.35, 1.4);
  }
  if (tether > 0 && lateral > tether && n.strafe === 1) { n.strafe = -1; n.strafeUntil = tick + span(random, 0.5, 1.2); }
  if (tether > 0 && lateral < -tether && n.strafe === -1) { n.strafe = 1; n.strafeUntil = tick + span(random, 0.5, 1.2); }
  if (n.strafe !== 0) n.lean = 0;
  else if (tick >= n.leanUntil) {
    if (n.lean === 0 && random() < 0.35) { n.lean = random() < 0.5 ? -1 : 1; n.leanUntil = tick + span(random, 0.4, 1); }
    else { n.lean = 0; n.leanUntil = tick + span(random, 0.3, 0.8); }
  }
  return n;
}
