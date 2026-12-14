/**
 * The aim trainer's spray board (SPRAY_BOARD_ADAPTATION): each round the player fires at the range, placed where it went
 * against the crosshair it was fired on, numbered in order, and read with the crosshair's own numbers at the round --
 * its size, the size it was heading for, and the stance's floor (`../accuracy`, `Accuracy.aimAtRound`). The room's
 * verdict on the round (hit or miss) is joined on, and the rounds are counted by stance, by still against moving and by
 * settled against early.
 *
 * Nothing here is the game's: the original draws no board. It only reads -- the round's own event and the crosshair's
 * state -- and changes nothing the round, the cone or the room does.
 */
import type { WeaponStanceName } from '@s2u/scene';
import type { V3 } from './drills';

export const SPRAY_BOARD_ADAPTATION =
  'A browser addition with no original: the aim trainer draws each round against the crosshair and its own practice ' +
  'tracers; it only reads the round and the crosshair, and leaves the game\'s own tracers (every fourth round) as they are.';

/** SPRAY_BOARD_ADAPTATION: a pause longer than this between two rounds (seconds) starts a new string (a choice, no original). */
export const SPRAY_GAP_S = 0.45;
/** SPRAY_BOARD_ADAPTATION: the most rounds a string keeps on the board; the count goes on. */
export const SPRAY_MAX_ROUNDS = 40;
/**
 * SPRAY_BOARD_ADAPTATION: how near the floor (pixels, the reticle's own unit) the crosshair counts as settled, and how far
 * over it the movement target must be for the body to count as moving or turning. Half a pixel: the reticle's size is
 * eased toward its target, so it reaches the floor only in the limit.
 */
export const SETTLE_TOLERANCE_PX = 0.5;
/** SPRAY_BOARD_ADAPTATION: rounds waiting on the room's verdict, at most; the oldest is let go. */
export const SPRAY_PENDING_MAX = 64;

/** The crosshair as the round reads it (`../accuracy` `Accuracy.aimAtRound`). */
export interface AimSample {
  /** The reticle's size at the round (the frame's sample the cone used), pixels. */
  size: number;
  /** The size it is heading for: over the floor only while the body moves or turns. */
  target: number;
  /** The stance's floor, `TargetMin`. */
  floor: number;
  stance: WeaponStanceName;
}

/** One round the page fired (`../fireCore` `FireEvent` 'round', its own numbers). */
export interface RoundSample {
  /** Seconds, any clock that runs forward. */
  time: number;
  weapon: string;
  /** The eye the round was aimed from and the bare look (the crosshair's centre); a round without the look is not placed. */
  eye?: V3; aim?: V3;
  from: V3; to: V3;
  seq?: number;
  aimState: AimSample | null;
}

export interface AimClass {
  settled: boolean | null; moving: boolean | null;
  /** The size over the floor (1 at the floor). */
  bloom: number | null;
  stance: WeaponStanceName | null;
}

export interface SprayDot extends AimClass {
  /** The round's number in its string, from 1. */
  n: number;
  /** Degrees right and up of the crosshair's centre. */
  x: number; y: number;
  /** The room's verdict: null while it is awaited (or never came). */
  hit: boolean | null;
}

export interface SprayString {
  weapon: string;
  /** Rounds in the string, all of them (the board keeps `SPRAY_MAX_ROUNDS`). */
  count: number;
  dots: SprayDot[];
  last: number;
}

export interface Tally { shots: number; hits: number }
export type BucketId = 'stand' | 'crouch' | 'prone' | 'still' | 'moving' | 'settled' | 'early';
export type Buckets = Record<BucketId, Tally>;

export const BUCKET_ORDER: readonly BucketId[] = ['stand', 'crouch', 'prone', 'still', 'moving', 'settled', 'early'];
export const BUCKET_NAMES: Readonly<Record<BucketId, string>> = {
  stand: 'Standing', crouch: 'Crouched', prone: 'Prone', still: 'Still', moving: 'Moving or turning',
  settled: 'Crosshair settled', early: 'Before it settled',
};

const RAD = 180 / Math.PI;
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

/**
 * A direction's place against a look: degrees right and up, on the look's own axes (right = look x world up, up =
 * right x look). A look straight up or down has no right; it is taken as world x.
 */
export function offsetDegrees(look: V3, dir: V3): [number, number] {
  const f = unit(look);
  let r = cross(f, [0, 1, 0]);
  r = Math.hypot(r[0], r[1], r[2]) < 1e-9 ? [1, 0, 0] : unit(r);
  const u = cross(r, f);
  const d = unit(dir), ahead = dot(d, f);
  return [Math.atan2(dot(d, r), ahead) * RAD, Math.atan2(dot(d, u), ahead) * RAD];
}

/** The crosshair at a round: settled on its floor or not yet, the body moving or still, and how far open it was. */
export function classifyAim(a: AimSample | null): AimClass {
  if (!a) return { settled: null, moving: null, bloom: null, stance: null };
  return {
    settled: a.size <= a.floor + SETTLE_TOLERANCE_PX,
    moving: a.target > a.floor + SETTLE_TOLERANCE_PX,
    bloom: a.floor > 0 ? a.size / a.floor : null,
    stance: a.stance,
  };
}

/** The board's half-width in degrees: the farthest round, rounded up to a half degree, never under one. */
export function boardScale(dots: readonly { x: number; y: number }[]): number {
  let m = 0;
  for (const d of dots) m = Math.max(m, Math.abs(d.x), Math.abs(d.y));
  return Math.max(1, Math.ceil(m * 2) / 2);
}

const emptyBuckets = (): Buckets => ({
  stand: { shots: 0, hits: 0 }, crouch: { shots: 0, hits: 0 }, prone: { shots: 0, hits: 0 },
  still: { shots: 0, hits: 0 }, moving: { shots: 0, hits: 0 }, settled: { shots: 0, hits: 0 }, early: { shots: 0, hits: 0 },
});

interface Waiting { dot: SprayDot; seq: number | undefined }

/** A session's spray: the string being fired, the one before it, and the rounds counted by how they were fired. */
export class SprayBoard {
  private cur: SprayString | null = null;
  private prev: SprayString | null = null;
  private pending: Waiting[] = [];
  /** Rounds with a verdict, newest last: a second report on the same round (one that went through two bodies) finds it. */
  private judged: Waiting[] = [];
  private counts: Buckets = emptyBuckets();

  round(r: RoundSample): SprayDot | null {
    if (!r.aim) return null;
    const dir = sub(r.to, r.eye ?? r.from);
    if (!(Math.hypot(dir[0], dir[1], dir[2]) > 0)) return null;
    if (!this.cur || this.cur.weapon !== r.weapon || r.time - this.cur.last > SPRAY_GAP_S) {
      if (this.cur) this.prev = this.cur;
      this.cur = { weapon: r.weapon, count: 0, dots: [], last: r.time };
    }
    const s = this.cur;
    s.count += 1;
    s.last = r.time;
    const [x, y] = offsetDegrees(r.aim, dir);
    const d: SprayDot = { n: s.count, x, y, hit: null, ...classifyAim(r.aimState) };
    if (s.dots.length < SPRAY_MAX_ROUNDS) s.dots.push(d);
    this.pending.push({ dot: d, seq: r.seq });
    if (this.pending.length > SPRAY_PENDING_MAX) this.pending.shift();
    return d;
  }

  /**
   * The room's verdict on one of the player's rounds: the round waiting with the same command, else (no command named)
   * the oldest waiting. A verdict on a round already judged (its second body) can only turn a miss into a hit.
   */
  verdict(v: { seq?: number; hit: boolean }): void {
    let i = v.seq === undefined ? -1 : this.pending.findIndex((w) => w.seq === v.seq);
    if (i < 0 && v.seq !== undefined) {
      const done = [...this.judged].reverse().find((w) => w.seq === v.seq);
      if (done) {
        if (v.hit && done.dot.hit === false) { done.dot.hit = true; this.count(done.dot, 0, 1); }
        return;
      }
    }
    if (i < 0) i = this.pending.length ? 0 : -1;
    if (i < 0) return;
    const [w] = this.pending.splice(i, 1);
    w!.dot.hit = v.hit;
    this.count(w!.dot, 1, v.hit ? 1 : 0);
    this.judged.push(w!);
    if (this.judged.length > SPRAY_PENDING_MAX) this.judged.shift();
  }

  /** A round the room refused: no longer awaited and never counted (its dot stays, unjudged). */
  drop(seq?: number): void {
    let i = seq === undefined ? -1 : this.pending.findIndex((w) => w.seq === seq);
    if (i < 0) i = this.pending.length ? 0 : -1;
    if (i >= 0) this.pending.splice(i, 1);
  }

  private count(d: SprayDot, shots: number, hits: number): void {
    const add = (k: BucketId): void => { this.counts[k].shots += shots; this.counts[k].hits += hits; };
    if (d.stance) add(d.stance);
    if (d.moving !== null) add(d.moving ? 'moving' : 'still');
    if (d.settled !== null) add(d.settled ? 'settled' : 'early');
  }

  current(): SprayString | null { return this.cur; }
  previous(): SprayString | null { return this.prev; }
  buckets(): Buckets {
    const out = emptyBuckets();
    for (const k of BUCKET_ORDER) out[k] = { ...this.counts[k] };
    return out;
  }

  /** The last string in a line. */
  line(): string {
    const s = this.cur;
    if (!s) return '';
    const early = s.dots.filter((d) => d.settled === false).length, moving = s.dots.filter((d) => d.moving === true).length;
    return `Last spray: ${s.count} round${s.count === 1 ? '' : 's'} · ${early} before the crosshair settled · ${moving} while moving or turning`;
  }

  reset(): void {
    this.cur = this.prev = null;
    this.pending = [];
    this.judged = [];
    this.counts = emptyBuckets();
  }
}
