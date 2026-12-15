/**
 * The stick lab's measures (STICK_LAB_ADAPTATION, a browser addition with no original): what the view did on each flick
 * and along the tracking path, read from the reticle's aim each frame and, with a pad, the look stick's push. Read only:
 * nothing here moves the view or the stick. The thresholds are the lab's own choices.
 */
import {
  BAND_ORDER, DWELL_S, FLICK_TIMEOUT_S, TRACK_HOLD_S, TRACK_SECONDS, trackPoint, trackVelocity,
  type FlickBand, type FlickTrial, type Vec2,
} from './drills';

const RAD = Math.PI / 180;

export function wrapDeg(d: number): number {
  const w = ((((d + 180) % 360) + 360) % 360) - 180;
  return w === -180 && d > 0 ? 180 : w;
}

/** The world direction (three.js: x right, y up, -z ahead) of an azimuth right of -z and an elevation, degrees. */
export function dirOf(az: number, el: number): [number, number, number] {
  const a = az * RAD, e = el * RAD;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

/** A direction's azimuth (right of -z) and elevation, degrees; null for no direction. */
export function azElOf(d: readonly [number, number, number]): Vec2 | null {
  const n = Math.hypot(d[0], d[1], d[2]);
  if (!(n > 0)) return null;
  return [Math.atan2(d[0], -d[2]) / RAD, Math.asin(Math.max(-1, Math.min(1, d[1] / n))) / RAD];
}

/** The angle between two directions given as azimuth and elevation, degrees. */
export function angleBetween(a: Vec2, b: Vec2): number {
  if (a[0] === b[0] && a[1] === b[1]) return 0;
  const p = dirOf(a[0], a[1]), q = dirOf(b[0], b[1]);
  const dot = Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]));
  return Math.acos(dot) / RAD;
}

/** `a - b` in the lab's plane: the azimuth wrapped. */
const diff = (a: Vec2, b: Vec2): [number, number] => [wrapDeg(a[0] - b[0]), a[1] - b[1]];

/** The view moving faster than this, deg/s, counts as moving. */
export const MOVE_SPEED_DEG = 5;
/** Along-the-turn speed, deg/s, past which a change of direction counts as a correction. */
export const REVERSAL_SPEED_DEG = 3;
/** The look stick pushed this far (0..1) counts as moved; this far, as at the rim. */
export const STICK_MOVED = 0.08;
export const STICK_RIM = 0.95;

export interface FlickResult {
  index: number;
  distance: number;
  band: FlickBand;
  /** Held on the ring for the dwell before the timeout. */
  acquired: boolean;
  /** From the ring showing: first on it, on it to stay, and taken (on it to stay plus the dwell), seconds. */
  reachS: number | null;
  settleS: number | null;
  acquireS: number | null;
  /** How far the view went past the ring along the turn, degrees, and as a share of the turn. */
  overshootDeg: number;
  overshootPct: number;
  /** Changes of direction along the turn before the ring was taken. */
  reversals: number;
  /** From the ring showing to the view moving. */
  startDelayS: number | null;
  /** From the thumb moving the stick to the view moving (null: no pad, or the stick already pushed at the show). */
  stickLagS: number | null;
  /** The share of the flick the stick was at the rim (null: no pad). */
  fullPushShare: number | null;
  /** [seconds since the show, degrees along the turn]: the graph's line. */
  trace: readonly (readonly [number, number])[];
}

/** One flick, fed a frame at a time from the moment its ring shows. */
export class FlickMeter {
  private t = 0;
  private readonly unit: [number, number];
  private prevP: number | null = null;
  private prevAim: Vec2 | null = null;
  private dir = 0;
  private reversals = 0;
  private maxP = -Infinity;
  private reachT: number | null = null;
  private inSince: number | null = null;
  private acquiredAt: number | null = null;
  private moveT: number | null = null;
  private stickT: number | null = null;
  private stickAtShow: boolean | null = null;
  private pushTime = 0;
  private rimTime = 0;
  private readonly trace: [number, number][] = [];

  constructor(readonly trial: FlickTrial, readonly radius: number) {
    const [dx, dy] = diff(trial.to, trial.from), n = Math.hypot(dx, dy);
    this.unit = n > 0 ? [dx / n, dy / n] : [1, 0];
  }

  /** `dt` seconds on (0 for the first frame), the aim now, the stick's push (0..1, null with no pad). */
  step(dt: number, aim: Vec2, push: number | null): void {
    if (this.done()) return;
    this.t += Math.max(0, dt);
    const t = this.t;
    const [ax, ay] = diff(aim, this.trial.from);
    const p = ax * this.unit[0] + ay * this.unit[1];
    this.maxP = Math.max(this.maxP, p);
    this.trace.push([t, p]);
    if (this.prevP !== null && dt > 0) {
      const v = (p - this.prevP) / dt;
      if (v > REVERSAL_SPEED_DEG) { if (this.dir === -1) this.reversals++; this.dir = 1; }
      else if (v < -REVERSAL_SPEED_DEG) { if (this.dir === 1) this.reversals++; this.dir = -1; }
    }
    if (this.prevAim && dt > 0 && this.moveT === null && angleBetween(this.prevAim, aim) / dt > MOVE_SPEED_DEG) this.moveT = t;
    if (push !== null) {
      if (this.stickAtShow === null) this.stickAtShow = push >= STICK_MOVED;
      else if (this.stickT === null && !this.stickAtShow && push >= STICK_MOVED) this.stickT = t;
      this.pushTime += dt;
      if (push >= STICK_RIM) this.rimTime += dt;
    }
    this.prevP = p;
    this.prevAim = aim;
    if (angleBetween(aim, this.trial.to) <= this.radius) {
      this.reachT ??= t;
      this.inSince ??= t;
      if (t - this.inSince >= DWELL_S - 1e-9) this.acquiredAt = t;
    } else {
      this.inSince = null;
    }
  }

  /** The aim on the ring now. */
  on(): boolean { return this.inSince !== null; }
  done(): boolean { return this.acquiredAt !== null || this.t >= FLICK_TIMEOUT_S - 1e-9; }
  elapsed(): number { return this.t; }

  result(): FlickResult {
    const { trial } = this, acquired = this.acquiredAt !== null;
    const overshootDeg = this.maxP === -Infinity ? 0 : Math.max(0, this.maxP - trial.distance);
    return {
      index: trial.index, distance: trial.distance, band: trial.band, acquired,
      reachS: this.reachT, settleS: acquired ? this.inSince : null, acquireS: this.acquiredAt,
      overshootDeg, overshootPct: trial.distance > 0 ? overshootDeg / trial.distance : 0, reversals: this.reversals,
      startDelayS: this.moveT,
      stickLagS: this.stickT !== null && this.moveT !== null && this.moveT >= this.stickT ? this.moveT - this.stickT : null,
      fullPushShare: this.stickAtShow !== null && this.pushTime > 0 ? this.rimTime / this.pushTime : null,
      trace: this.trace,
    };
  }
}

export interface BandSummary {
  n: number;
  /** A miss counted at the timeout. */
  meanAcquireS: number | null;
  meanOvershootPct: number | null;
  meanReversals: number | null;
  fullPushShare: number | null;
}

export interface FlickSummary {
  trials: number;
  acquired: number;
  /** Over every flick, a miss counted at the timeout. */
  meanAcquireS: number | null;
  meanStartDelayS: number | null;
  meanStickLagS: number | null;
  bands: Record<FlickBand, BandSummary>;
}

const mean = (xs: readonly (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const timeOf = (r: FlickResult): number => (r.acquired && r.acquireS !== null ? r.acquireS : FLICK_TIMEOUT_S);

export function summarizeFlicks(results: readonly FlickResult[]): FlickSummary {
  const bandOfResult = (b: FlickBand): BandSummary => {
    const rs = results.filter((r) => r.band === b);
    return {
      n: rs.length, meanAcquireS: mean(rs.map(timeOf)), meanOvershootPct: mean(rs.map((r) => r.overshootPct)),
      meanReversals: mean(rs.map((r) => r.reversals)), fullPushShare: mean(rs.map((r) => r.fullPushShare)),
    };
  };
  return {
    trials: results.length, acquired: results.filter((r) => r.acquired).length, meanAcquireS: mean(results.map(timeOf)),
    meanStartDelayS: mean(results.map((r) => r.startDelayS)), meanStickLagS: mean(results.map((r) => r.stickLagS)),
    bands: Object.fromEntries(BAND_ORDER.map((b) => [b, bandOfResult(b)])) as Record<FlickBand, BandSummary>,
  };
}

export interface TrackResult {
  /** The seconds measured: the path's moving part. */
  seconds: number;
  /** The share of them the reticle was on the ring. */
  onTargetShare: number;
  meanErrorDeg: number;
  /** Ahead of the ring along its motion, degrees, on average (negative: behind it). */
  leadDeg: number;
}

/** The tracking drill, fed a frame at a time from its start; the ring is where `target()` says. */
export class TrackMeter {
  private t = 0;
  private measured = 0;
  private onTime = 0;
  private errorSum = 0;
  private leadSum = 0;
  private on_ = false;

  constructor(readonly speed: number, readonly radius: number) {}

  target(): Vec2 { return trackPoint(this.t, this.speed); }
  elapsed(): number { return this.t; }
  done(): boolean { return this.t >= TRACK_SECONDS - 1e-9; }
  on(): boolean { return this.on_; }

  step(dt: number, aim: Vec2, _push: number | null): void {
    if (this.done()) return;
    const h = Math.min(Math.max(0, dt), TRACK_SECONDS - this.t);
    this.t += h;
    const target = this.target();
    const err = angleBetween(aim, target);
    this.on_ = err <= this.radius;
    if (this.t <= TRACK_HOLD_S || h <= 0) return;
    const v = trackVelocity(this.t - h / 2, this.speed), n = Math.hypot(v[0], v[1]);
    const [ex, ey] = diff(aim, target);
    this.measured += h;
    if (this.on_) this.onTime += h;
    this.errorSum += err * h;
    if (n > 0) this.leadSum += ((ex * v[0] + ey * v[1]) / n) * h;
  }

  /** So far: the share on the ring. */
  onTargetShare(): number { return this.measured > 0 ? this.onTime / this.measured : 0; }

  result(): TrackResult {
    const s = this.measured;
    return { seconds: s, onTargetShare: s > 0 ? this.onTime / s : 0, meanErrorDeg: s > 0 ? this.errorSum / s : 0, leadDeg: s > 0 ? this.leadSum / s : 0 };
  }
}
