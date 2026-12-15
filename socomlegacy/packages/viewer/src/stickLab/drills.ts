/**
 * The stick lab's drills (STICK_LAB_ADAPTATION, a browser addition with no original): fixed, so every run and every
 * setting meets the same turns. Angles are the lab's frame, degrees: azimuth right of where the drill started, elevation
 * up from it (`./session` sets that start). Every number here is the lab's own choice for practice; none reaches the game.
 */

/** [azimuth right, elevation up], degrees. */
export type Vec2 = readonly [number, number];

/**
 * The sixteen rings of the flick drill, in order, each turned to from the one before (the first from the start): turns
 * of 8 to 90 degrees, both ways, some up and down -- five small, five medium, six large.
 */
export const FLICK_TARGETS: readonly Vec2[] = [
  [10, 0], [-20, 0], [40, 0], [-50, 0], [-40, 0], [-10, 0], [-70, 0], [20, 0],
  [20, 8], [10, -4], [-20, -4], [40, 6], [-50, 6], [-50, -6], [-20, 0], [0, 0],
];

export type FlickBand = 'small' | 'medium' | 'large';
export const BAND_ORDER: readonly FlickBand[] = ['small', 'medium', 'large'];
export const BAND_NAMES: Readonly<Record<FlickBand, string>> = { small: 'Small (under 20°)', medium: 'Medium (20-45°)', large: 'Large (45° and up)' };

export function bandOf(distanceDeg: number): FlickBand {
  return distanceDeg < 20 ? 'small' : distanceDeg < 45 ? 'medium' : 'large';
}

export interface FlickTrial {
  index: number;
  from: Vec2;
  to: Vec2;
  /** The turn, degrees. */
  distance: number;
  band: FlickBand;
}

export function flickTrials(): FlickTrial[] {
  let from: Vec2 = [0, 0];
  return FLICK_TARGETS.map((to, index) => {
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const t: FlickTrial = { index, from, to, distance, band: bandOf(distance) };
    from = to;
    return t;
  });
}

/** A ring's size as an angle, degrees of radius: large about a torso at 10 m, medium at 20 m, small at 40 m. */
export type TargetSize = 'large' | 'medium' | 'small';
export const TARGET_SIZE_ORDER: readonly TargetSize[] = ['large', 'medium', 'small'];
export const TARGET_RADIUS_DEG: Readonly<Record<TargetSize, number>> = { large: 3, medium: 1.5, small: 0.75 };

/** How long the reticle must stay on a ring for it to count, seconds. */
export const DWELL_S = 0.3;
/** A ring not taken by then is a miss, seconds. */
export const FLICK_TIMEOUT_S = 4;

/** The tracking ring's speed across the view, deg/s: slow about a walker at 10 m, fast a runner at 7 m. */
export type TrackSpeed = 'slow' | 'medium' | 'fast';
export const TRACK_SPEED_ORDER: readonly TrackSpeed[] = ['slow', 'medium', 'fast'];
export const TRACK_SPEED_DEG: Readonly<Record<TrackSpeed, number>> = { slow: 15, medium: 25, fast: 40 };

/** The tracking ring holds still this long first, seconds (not measured). */
export const TRACK_HOLD_S = 1;
/** Its moves after the hold, seconds each, right first and then turning back each time: it ends where it began. */
export const TRACK_SEGMENTS_S: readonly number[] = [1.2, 2.0, 1.6, 1.0, 0.8, 1.4, 2.0, 1.2];
export const TRACK_SECONDS = TRACK_HOLD_S + TRACK_SEGMENTS_S.reduce((a, b) => a + b, 0);
/** Its bob up and down while it moves: degrees, and seconds a cycle. */
const BOB_DEG = 3;
const BOB_PERIOD_S = 5;

/** Where the tracking ring is `t` seconds into the drill, at `speed` deg/s. */
export function trackPoint(t: number, speed: number): Vec2 {
  if (t < TRACK_HOLD_S) return [0, 0];
  let left = t - TRACK_HOLD_S, az = 0, dir = 1;
  for (const d of TRACK_SEGMENTS_S) {
    const step = Math.min(left, d);
    az += dir * speed * step;
    left -= step;
    if (left <= 0) break;
    dir = -dir;
  }
  return [az, BOB_DEG * Math.sin((2 * Math.PI * (t - TRACK_HOLD_S)) / BOB_PERIOD_S)];
}

/** Its velocity then, deg/s ([0, 0] while it holds and after the end). */
export function trackVelocity(t: number, speed: number): Vec2 {
  if (t < TRACK_HOLD_S || t >= TRACK_SECONDS) return [0, 0];
  let left = t - TRACK_HOLD_S, dir = 1;
  for (const d of TRACK_SEGMENTS_S) {
    if (left < d) break;
    left -= d;
    dir = -dir;
  }
  return [dir * speed, BOB_DEG * ((2 * Math.PI) / BOB_PERIOD_S) * Math.cos((2 * Math.PI * (t - TRACK_HOLD_S)) / BOB_PERIOD_S)];
}
