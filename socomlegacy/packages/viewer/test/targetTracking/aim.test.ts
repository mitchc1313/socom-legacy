import { describe, expect, it, vi } from 'vitest';
import type { SurfaceMaterial } from '@s2u/scene';
import { AIM_REACH, bodyUnder } from '../../src/targetTracking/aim';

/** The body under the crosshair (TARGET_TRACKING_ADAPTATION): the drawn bodies on the reticle's ray, and the walls before them. */

const look = { eye: [0, 10, 0], far: [0, 10, -50] } as const;
const wall = (distance: number, kept = true) => ({ distance, material: 'CONCRETE' as unknown as SurfaceMaterial, kept });

describe('the body under the crosshair', () => {
  it('is the nearest the ray meets, asked along its unit direction', () => {
    const bodies = vi.fn(() => [{ id: 9, distance: 300 }, { id: 4, distance: 200 }]);
    expect(bodyUnder(look, bodies, () => [])).toBe(4);
    const [eye, dir, reach] = bodies.mock.calls[0] as unknown as [number[], number[], number];
    expect(eye).toEqual([0, 10, 0]);
    expect(dir[2]).toBeCloseTo(-1, 9);
    expect(reach).toBe(AIM_REACH);
  });
  it('is none with no ray, no body, or a ray of no length', () => {
    expect(bodyUnder(null, () => [{ id: 4, distance: 1 }], () => [])).toBeNull();
    expect(bodyUnder(look, () => [], () => [])).toBeNull();
    expect(bodyUnder({ eye: [1, 1, 1], far: [1, 1, 1] }, () => [{ id: 4, distance: 1 }], () => [])).toBeNull();
  });
  it('is none behind a wall, and is seen past what the shot looks through', () => {
    const bodies = () => [{ id: 4, distance: 200 }];
    expect(bodyUnder(look, bodies, () => [wall(150)])).toBeNull();
    expect(bodyUnder(look, bodies, () => [wall(150, false)])).toBe(4);
    expect(bodyUnder(look, bodies, () => [wall(250)])).toBe(4);
  });
  it('asks the walls only as far as the body, and not at all with none on the ray', () => {
    const surfaces = vi.fn(() => []);
    bodyUnder(look, () => [], surfaces);
    expect(surfaces).not.toHaveBeenCalled();
    bodyUnder(look, () => [{ id: 4, distance: 200 }], surfaces);
    const [, far] = surfaces.mock.calls[0] as unknown as [number[], number[]];
    expect(far[2]).toBeCloseTo(-200, 6);
  });
});
