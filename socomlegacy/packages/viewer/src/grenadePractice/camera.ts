/**
 * The grenade practice camera's law (TEST_ROOM_GRENADE_PRACTICE_ADAPTATION; product track, a browser adaptation with no
 * original). The original has no camera that follows a grenade or orbits a blast: every number here is a presentation
 * choice of this tool, `PRACTICE_CAMERA_ADAPTATION`, and none of it reaches the game's camera (`../playerCamera`), the
 * flight or the room. Pure: no DOM, no three.js.
 *
 * Units are the map's game units (the standing SEAL's eye is about 17 above its feet) and seconds; angles are radians in
 * three.js's convention (yaw 0 looks down -z, a positive pitch looks up).
 */
import { isCameraSurface, segmentHit, type Grid } from '@s2u/scene';
import { wrapYawRad } from '../yaw';

export type V3 = [number, number, number];

export const PRACTICE_CAMERA_ADAPTATION = {
  /** The follow's place: this far behind the grenade along its travel over the ground, and this far above it. */
  followBack: 36,
  followUp: 12,
  /** Per second: how fast the follow's eye closes on its place, and its heading turns to the travel. */
  followRate: 6,
  turnRate: 4,
  /** Below this ground speed (units a second) the travel is not read for a heading: a drop, a roll to a stop. */
  turnMinSpeed: 6,
  /** The orbit's zoom: its nearest, furthest and the least it opens at; each wheel notch, a factor; its ease a second. */
  orbitMin: 12,
  orbitMax: 400,
  orbitDefault: 70,
  zoomStep: 1.15,
  zoomRate: 5,
  /** The orbit's pitch: from nearly straight down to a little above level. */
  pitchMin: -1.45,
  pitchMax: 0.2,
  /** The orbit's centre above the blast point. */
  pivotLift: 4,
  /** How far short of a wall the eye stops (`clampToHull`). */
  wallMargin: 2,
  /** The orbit's turn: a locked mouse's pixel, a held arrow key's second, a full right stick's second. */
  mouseRadPerPx: 0.0035,
  keyRadPerS: 1.8,
  padRadPerS: 2.6,
} as const;

const CAM = PRACTICE_CAMERA_ADAPTATION;

/** The share of the way an ease at `rate` a second closes in `dt` seconds: the same at any frame rate. */
export function easeFactor(rate: number, dt: number): number {
  return dt > 0 ? 1 - Math.exp(-rate * dt) : 0;
}

/** A turn of `a` to its shortest equal in (-pi, pi]. */
function shortest(a: number): number {
  const t = ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return t === -Math.PI ? Math.PI : t;
}

/** The eye at `distance` from `pivot`, looking at it with `yaw` and `pitch`. */
export function orbitEye(pivot: readonly number[], yaw: number, pitch: number, distance: number): V3 {
  const c = Math.cos(pitch);
  return [
    pivot[0]! + Math.sin(yaw) * c * distance,
    pivot[1]! - Math.sin(pitch) * distance,
    pivot[2]! + Math.cos(yaw) * c * distance,
  ];
}

/** `orbitEye` read back: the yaw, pitch and distance that put an eye at `eye` looking at `pivot`. */
export function orbitFrom(eye: readonly number[], pivot: readonly number[]): { yaw: number; pitch: number; distance: number } {
  const dx = pivot[0]! - eye[0]!, dy = pivot[1]! - eye[1]!, dz = pivot[2]! - eye[2]!;
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 1e-9) return { yaw: 0, pitch: 0, distance: 0 };
  return { yaw: wrapYawRad(Math.atan2(-dx, -dz)), pitch: Math.asin(Math.max(-1, Math.min(1, dy / distance))), distance };
}

/**
 * The eye kept on `from`'s side of the map's camera walls: the segment `from` -> `to` cast on the hull with the camera's
 * own surface test (`isCameraSurface`, the game camera's), and the eye stopped `margin` short of the first wall it
 * meets. No hull read: `to` as asked.
 */
export function clampToHull(grid: Grid | null | undefined, from: readonly number[], to: readonly number[], margin: number): V3 {
  const out: V3 = [to[0]!, to[1]!, to[2]!];
  if (!grid) return out;
  const len = Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!, to[2]! - from[2]!);
  if (len < 1e-9) return out;
  const hit = segmentHit(grid, [from[0]!, from[1]!, from[2]!], out, isCameraSurface);
  if (!hit) return out;
  const t = Math.max(0, hit.t - margin / len);
  return [from[0]! + (to[0]! - from[0]!) * t, from[1]! + (to[1]! - from[1]!) * t, from[2]! + (to[2]! - from[2]!) * t];
}

export interface CameraPose { eye: V3; target: V3 }

/**
 * The chase: behind the grenade along its travel over the ground and above it, the eye eased toward that place and the
 * heading turned to the travel the shortest way round (a grenade straight back off a wall turns it all the way), looking
 * at the grenade. It starts where the thrower's view is, so the throw does not cut.
 */
export class FollowCamera {
  private eye: V3 = [0, 0, 0];
  private heading = 0;
  private last: V3 | null = null;

  start(eye: readonly number[], grenade: readonly number[], launch: readonly [number, number] | null): void {
    this.eye = [eye[0]!, eye[1]!, eye[2]!];
    const [lx, lz] = launch ?? [0, 0];
    const ox = grenade[0]! - eye[0]!, oz = grenade[2]! - eye[2]!;
    this.heading = Math.hypot(lx, lz) > 1e-6 ? Math.atan2(lx, lz) : Math.hypot(ox, oz) > 1e-6 ? Math.atan2(ox, oz) : 0;
    this.last = null;
  }

  step(grenade: readonly number[], dt: number, grid?: Grid | null): CameraPose {
    const g: V3 = [grenade[0]!, grenade[1]!, grenade[2]!];
    if (this.last && dt > 0) {
      const mx = g[0] - this.last[0], mz = g[2] - this.last[2];
      if (Math.hypot(mx, mz) / dt >= CAM.turnMinSpeed) {
        this.heading += shortest(Math.atan2(mx, mz) - this.heading) * easeFactor(CAM.turnRate, dt);
      }
    }
    this.last = g;
    const want: V3 = [g[0] - Math.sin(this.heading) * CAM.followBack, g[1] + CAM.followUp, g[2] - Math.cos(this.heading) * CAM.followBack];
    const k = easeFactor(CAM.followRate, dt);
    this.eye = [this.eye[0] + (want[0] - this.eye[0]) * k, this.eye[1] + (want[1] - this.eye[1]) * k, this.eye[2] + (want[2] - this.eye[2]) * k];
    return { eye: clampToHull(grid, g, this.eye, CAM.wallMargin), target: g };
  }

  /** Where the eye is now (unclamped), for the orbit's hand-off. */
  at(): V3 { return [...this.eye]; }
}

/**
 * The orbit: fixed on `pivot`, turned by the visitor all the way round, zoomed between `orbitMin` and `orbitMax`. It
 * opens where the follow's eye was (`from`, no jump) and eases out to at least `orbitDefault` to show the blast.
 */
export class OrbitCamera {
  private yaw: number;
  private pitch: number;
  private distance: number;
  private shown: number;

  constructor(readonly pivot: V3, from: { yaw: number; pitch: number; distance: number }) {
    this.yaw = wrapYawRad(from.yaw);
    this.pitch = Math.max(CAM.pitchMin, Math.min(CAM.pitchMax, from.pitch));
    this.shown = Math.max(CAM.orbitMin, Math.min(CAM.orbitMax, from.distance));
    this.distance = Math.max(this.shown, CAM.orbitDefault);
  }

  /** Turns by `dYaw` (positive: the view turns left, as the walk's) and `dPitch` (positive: looks up), held to the limits. */
  turn(dYaw: number, dPitch: number): void {
    if (Number.isFinite(dYaw)) this.yaw = wrapYawRad(this.yaw + dYaw);
    if (Number.isFinite(dPitch)) this.pitch = Math.max(CAM.pitchMin, Math.min(CAM.pitchMax, this.pitch + dPitch));
  }

  /** `steps` wheel notches: positive moves out, negative in. */
  zoom(steps: number): void {
    if (!Number.isFinite(steps)) return;
    this.distance = Math.max(CAM.orbitMin, Math.min(CAM.orbitMax, this.distance * CAM.zoomStep ** steps));
  }

  state(): { yaw: number; pitch: number; distance: number } {
    return { yaw: this.yaw, pitch: this.pitch, distance: this.distance };
  }

  pose(dt: number, grid: Grid | null): CameraPose {
    this.shown += (this.distance - this.shown) * easeFactor(CAM.zoomRate, dt);
    const eye = orbitEye(this.pivot, this.yaw, this.pitch, this.shown);
    return { eye: clampToHull(grid, this.pivot, eye, CAM.wallMargin), target: [...this.pivot] };
  }
}
