import { expect, it } from 'vitest';
import { Line, LineBasicMaterial, Scene } from 'three';
import { PracticeOverlay, PRACTICE_OVERLAY_LIFT } from '../../src/grenadePractice/overlay';
import type { PracticeThrow } from '../../src/grenadePractice/session';

// TEST_ROOM_GRENADE_PRACTICE_ADAPTATION: what practice draws over the world -- each throw's path, a mark where it went
// off and, for a blast, the record's Explosion_Radius as a ring. Debug drawing, as the core's own trail: over the world.

const throwOf = (over: Partial<PracticeThrow>): PracticeThrow => ({
  item: 'M67', power: 0.6, from: [0, 10, 0], path: [[0, 10, 0], [5, 14, -10], [10, 12, -20], [12, 0, -30]], seconds: 2.5,
  bounces: 1, distance: 32, detonation: 'blast', radius: 150, blast: [12, 0, -30], done: true, take: null, missed: false, ...over,
});

function source(trails: PracticeThrow[]) {
  return { version: 1, trails: () => trails };
}
const named = (overlay: PracticeOverlay, name: string) => overlay.group.children.filter((c) => c.name === name) as Line[];

it('draws each throw\'s path, a mark where it went off, and a blast\'s reach at its record\'s radius', () => {
  const scene = new Scene(), overlay = new PracticeOverlay(scene);
  expect(scene.children).toContain(overlay.group);
  overlay.frame(source([throwOf({ item: 'AN-M8', detonation: 'smoke', radius: 0, blast: [0, 0, -40] }), throwOf({})]));
  expect(named(overlay, 'practice-path')).toHaveLength(2);
  expect(named(overlay, 'practice-mark')).toHaveLength(2);
  const reach = named(overlay, 'practice-reach');
  expect(reach).toHaveLength(1);                                   // the smoke has no blast reach
  const p = reach[0]!.geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    expect(Math.hypot(p.getX(i) - 12, p.getZ(i) + 30)).toBeCloseTo(150, 3);
    expect(p.getY(i)).toBeCloseTo(PRACTICE_OVERLAY_LIFT, 6);
  }
  const path = named(overlay, 'practice-path')[1]!.geometry.getAttribute('position');
  expect(path.count).toBe(4);
  expect([path.getX(3), path.getY(3), path.getZ(3)]).toEqual([12, 0, -30]);
});

it('draws the newest throw brightest, a throw in the air without a mark, and over the world', () => {
  const overlay = new PracticeOverlay(new Scene());
  overlay.frame(source([throwOf({}), throwOf({ done: false, blast: null, detonation: null, radius: null, seconds: null })]));
  const paths = named(overlay, 'practice-path');
  const [older, newer] = paths.map((l) => l.material as LineBasicMaterial);
  expect(newer!.opacity).toBeGreaterThan(older!.opacity);
  expect(named(overlay, 'practice-mark')).toHaveLength(1);
  for (const l of overlay.group.children as Line[]) {
    expect((l.material as LineBasicMaterial).depthTest).toBe(false);
    expect(l.frustumCulled).toBe(false);
  }
});

it('redraws only when the session changed, and clears and leaves the scene', () => {
  const scene = new Scene(), overlay = new PracticeOverlay(scene);
  const s = source([throwOf({})]);
  overlay.frame(s);
  const first = overlay.group.children[0];
  overlay.frame(s);
  expect(overlay.group.children[0]).toBe(first);                   // same version: nothing rebuilt
  s.version++;
  overlay.frame(s);
  expect(overlay.group.children[0]).not.toBe(first);
  overlay.clear();
  expect(overlay.group.children).toHaveLength(0);
  overlay.dispose();
  expect(scene.children).not.toContain(overlay.group);
});
