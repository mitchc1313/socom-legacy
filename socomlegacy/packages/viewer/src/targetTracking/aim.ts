/**
 * Who the crosshair is on (`./session` TARGET_TRACKING_ADAPTATION, a browser addition with no original). The question is
 * the page's own crosshair pick (`../net/hostageOrder` `crosshairPick`) on the drawn reticle's ray (`../walk` `lookAim`):
 * the drawn bodies' bone boxes, which are the volumes the room judges a round by, and the hull's surfaces before them.
 * So the target counts as tracked exactly where a round down the crosshair would meet it. Pure.
 */
import { crosshairPick, type PickBody, type PickSurface } from '../net/hostageOrder';

type V3 = [number, number, number];
export interface Look { eye: readonly number[]; far: readonly number[] }

/** How far along the ray a body is looked for, world units (200 m, past the farthest band a target stands in). */
export const AIM_REACH = 2000;

/** The body under the crosshair, or null: `bodies` the drawn bodies the ray meets, `surfaces` the walls along it. */
export function bodyUnder(
  look: Look | null,
  bodies: (eye: V3, dir: V3, reach: number) => readonly PickBody[],
  surfaces: (eye: V3, far: V3) => readonly PickSurface[],
): number | null {
  if (!look) return null;
  const eye: V3 = [look.eye[0]!, look.eye[1]!, look.eye[2]!];
  const d: V3 = [look.far[0]! - eye[0], look.far[1]! - eye[1], look.far[2]! - eye[2]];
  const l = Math.hypot(...d);
  if (!(l > 0)) return null;
  const dir: V3 = [d[0] / l, d[1] / l, d[2] / l];
  const met = bodies(eye, dir, AIM_REACH);
  if (!met.length) return null;
  const near = Math.min(...met.map((b) => b.distance));        // the walls matter only as far as the nearest body
  return crosshairPick(met, surfaces(eye, [eye[0] + dir[0] * near, eye[1] + dir[1] * near, eye[2] + dir[2] * near])).picked;
}
