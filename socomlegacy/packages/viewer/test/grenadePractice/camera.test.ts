import { expect, it } from 'vitest';
import { buildGrid, type CollisionOwner, type Grid, type GridParams, type WorldPoly } from '@s2u/scene';
import {
  clampToHull, easeFactor, FollowCamera, OrbitCamera, orbitEye, orbitFrom, PRACTICE_CAMERA_ADAPTATION as CAM, type V3,
} from '../../src/grenadePractice/camera';

// TEST_ROOM_GRENADE_PRACTICE_ADAPTATION: the practice camera's own law (a browser adaptation with no original; its
// numbers are `PRACTICE_CAMERA_ADAPTATION`'s, a presentation choice, never the game's camera).

function wallZ(z: number, x0: number, x1: number, y0 = 0, y1 = 80): WorldPoly {
  return {
    modelName: 'worldmodel', path: 'wallz', region: 0, ditype: 2, material: 25, ptcount: 4, cameratype: 0,
    points: Float32Array.from([x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z]),
  };
}
function world(polys: WorldPoly[]): Grid {
  const params: GridParams = { atomCount: 8192, posts: 16, cellDim: 100, cellsX: 8, cellsZ: 8, originX: -400, originZ: -400 };
  const owners: CollisionOwner[] = polys.map((p, i) => ({ modelName: p.modelName, path: `${p.path}#${i}`, first: i, count: 1 }));
  return buildGrid(params, [], [], polys, owners);
}
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

it('eases by the frame\'s seconds, not by the frame count', () => {
  expect(easeFactor(5, 0)).toBe(0);
  expect(easeFactor(5, -1)).toBe(0);
  expect(easeFactor(5, 1e9)).toBeCloseTo(1, 12);
  // two half steps reach the same place as one whole step
  const one = easeFactor(5, 1 / 30), half = easeFactor(5, 1 / 60);
  expect(1 - (1 - half) * (1 - half)).toBeCloseTo(one, 12);
});

it('orbits a pivot the three.js way: yaw 0 looks down -z, a negative pitch looks down from above', () => {
  const pivot: V3 = [10, 5, -20];
  const level = orbitEye(pivot, 0, 0, 50);
  expect(level[0]).toBeCloseTo(10, 9); expect(level[1]).toBeCloseTo(5, 9); expect(level[2]).toBeCloseTo(30, 9);
  const turned = orbitEye(pivot, Math.PI / 2, 0, 50);   // yaw +90: looks down -x, so the eye is at +x
  expect(turned[0]).toBeCloseTo(60, 9); expect(turned[2]).toBeCloseTo(-20, 9);
  const above = orbitEye(pivot, 0, -Math.PI / 4, 50);
  expect(above[1]).toBeGreaterThan(pivot[1]);
  expect(dist(above, pivot)).toBeCloseTo(50, 9);
});

it('reads an eye back into its orbit, so the hand-off from the follow does not jump', () => {
  const pivot: V3 = [1, 2, 3];
  for (const [yaw, pitch, d] of [[0.3, -0.4, 40], [5.9, -1.2, 120], [Math.PI, 0.1, 25]] as const) {
    const o = orbitFrom(orbitEye(pivot, yaw, pitch, d), pivot);
    expect(o.yaw).toBeCloseTo(yaw, 9);
    expect(o.pitch).toBeCloseTo(pitch, 9);
    expect(o.distance).toBeCloseTo(d, 9);
  }
});

it('turns all the way round, keeps its pitch inside the limits and its distance inside the zoom', () => {
  const orbit = new OrbitCamera([0, 0, 0], { yaw: 0, pitch: -0.3, distance: 60 });
  let turned = 0;
  for (let i = 0; i < 100; i++) { orbit.turn(2 * Math.PI / 100, 0); turned += 2 * Math.PI / 100; }
  expect(turned).toBeCloseTo(2 * Math.PI, 9);
  expect(orbit.state().yaw).toBeGreaterThanOrEqual(0);
  expect(orbit.state().yaw).toBeLessThan(2 * Math.PI);
  expect(Math.min(orbit.state().yaw, 2 * Math.PI - orbit.state().yaw)).toBeCloseTo(0, 6);   // a full turn: back where it began
  orbit.turn(0, -10);
  expect(orbit.state().pitch).toBe(CAM.pitchMin);
  orbit.turn(0, 10);
  expect(orbit.state().pitch).toBe(CAM.pitchMax);
  for (let i = 0; i < 100; i++) orbit.zoom(1);
  expect(orbit.state().distance).toBe(CAM.orbitMax);
  for (let i = 0; i < 100; i++) orbit.zoom(-1);
  expect(orbit.state().distance).toBe(CAM.orbitMin);
});

it('eases its drawn distance toward the asked one, and starts at least at the default distance', () => {
  const orbit = new OrbitCamera([0, 0, 0], { yaw: 0, pitch: -0.3, distance: 20 });
  expect(orbit.state().distance).toBe(CAM.orbitDefault);   // the follow's close eye pulls back to show the blast
  const first = orbit.pose(0, null);
  expect(dist(first.eye, first.target)).toBeCloseTo(20, 6);
  let last = first;
  for (let i = 0; i < 120; i++) last = orbit.pose(1 / 60, null);
  expect(dist(last.eye, last.target)).toBeCloseTo(CAM.orbitDefault, 1);
});

it('keeps the eye on the pivot\'s side of a wall', () => {
  const grid = world([wallZ(30, -100, 100)]);
  const from: V3 = [0, 20, 0], to: V3 = [0, 20, 60];
  const kept = clampToHull(grid, from, to, CAM.wallMargin);
  expect(kept[2]).toBeLessThan(30);
  expect(kept[2]).toBeCloseTo(30 - CAM.wallMargin, 6);
  expect(clampToHull(grid, from, [0, 20, 20], CAM.wallMargin)).toEqual([0, 20, 20]);   // clear: as asked
  expect(clampToHull(null, from, to, CAM.wallMargin)).toEqual(to);                     // no hull read: as asked
});

it('follows a grenade from behind and above its travel, and catches up when it stops', () => {
  const follow = new FollowCamera();
  let g: V3 = [0, 30, 0];
  follow.start([0, 40, 50], g, [1, 0]);                     // thrown along +x from a camera behind the thrower
  let pose = follow.step(g, 0);
  expect(pose.eye).toEqual([0, 40, 50]);                     // the first frame is the thrower's own view: no cut
  for (let i = 0; i < 60; i++) { g = [g[0] + 3, 30, 0]; pose = follow.step(g, 1 / 60); }
  expect(pose.target).toEqual(g);
  expect(pose.eye[0]).toBeLessThan(g[0]);                    // behind it
  expect(pose.eye[1]).toBeGreaterThan(g[1]);                 // above it
  for (let i = 0; i < 600; i++) pose = follow.step(g, 1 / 60);   // at rest: settles at its place behind
  expect(pose.eye[0]).toBeCloseTo(g[0] - CAM.followBack, 3);
  expect(pose.eye[1]).toBeCloseTo(g[1] + CAM.followUp, 3);
  expect(pose.eye[2]).toBeCloseTo(0, 3);
});

it('turns behind a grenade that bounces back, and keeps out of the wall it bounced off', () => {
  const grid = world([wallZ(-40, -200, 200)]);
  const follow = new FollowCamera();
  let g: V3 = [0, 20, 0];
  follow.start([0, 30, 30], g, [0, -1]);                    // thrown toward -z, at the wall
  let pose = follow.step(g, 0, grid), nearest = Infinity;
  for (let i = 0; i < 12; i++) { g = [0, 20, g[2] - 3]; pose = follow.step(g, 1 / 60, grid); nearest = Math.min(nearest, pose.eye[2]); }
  // straight back off the wall: a reversal a blend of directions could never turn through
  for (let i = 0; i < 200; i++) { g = [0, 20, Math.min(-36 + i * 0.5, 40)]; pose = follow.step(g, 1 / 60, grid); nearest = Math.min(nearest, pose.eye[2]); }
  expect(pose.eye[2]).toBeLessThan(g[2]);                    // now behind it on its way back (+z)
  expect(nearest).toBeGreaterThan(-40);                      // never through the wall, on any frame
});

it('is the same at any frame rate', () => {
  const run = (fps: number) => {
    const follow = new FollowCamera();
    follow.start([0, 50, 50], [0, 0, 0], [1, 0]);
    let pose = follow.step([0, 0, 0], 0);
    for (let i = 0; i < fps; i++) pose = follow.step([0, 0, 0], 1 / fps);
    return pose.eye;
  };
  const a = run(30), b = run(144);
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i]!, 6);
});
