import { describe, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, SkinnedMesh, type Material } from 'three';
import type { LoadedBody } from '../../src/body';
import { buildBody } from '../../src/bodyView';
import { DEFAULT_LIGHTING } from '../../src/lighting';
import { TargetGlow } from '../../src/targetTracking/glow';

/**
 * The target's glow (TARGET_TRACKING_ADAPTATION): shells of the body's own meshes, drawn while the crosshair is on it,
 * nothing of the body's own touched, all of it gone when the target is.
 */

/** The smallest body `buildBody` takes: a skinned sub-mesh and a fitting (a helmet) hung on its bone. */
function body() {
  const identity = Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const tri = { positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]), uvs: new Float32Array(6), indices: Uint32Array.from([0, 1, 2]) };
  const loaded = {
    character: null, model: 'tiny', dressedBy: 'test', parts: [{ name: 'root', parent: -1, bindLocal: identity, bindWorld: identity }],
    subMeshes: [{ ...tri, textureName: null, fog: false, skinIndex: new Uint16Array(12), skinWeight: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]) }],
    fittings: [{ name: 'Helmet', part: 0, offset: identity, meshes: [{ ...tri, textureName: null, fog: false, cull: 0, colors: null }] }],
    missing: [], at: null, height: 1, eye: null,
    stats: { vertices: 3, triangles: 1, parts: 1, subMeshes: 1, batches: 1, maxInfluences: 1, droppedWeight: 0, fittings: 1 },
  } as unknown as LoadedBody;
  return buildBody(loaded, { textures: {}, textureFlags: {} } as never, DEFAULT_LIGHTING);
}

const camera = new PerspectiveCamera(60, 16 / 9, 1, 1000);
camera.position.set(0, 0, 200);
camera.updateMatrixWorld();
const shells = (o: Object3D): Mesh[] => { const out: Mesh[] = []; o.traverse((c) => { if (c.name === 'target-glow') out.push(c as Mesh); }); return out; };

describe('the glow', () => {
  it('hangs shells on every mesh the body built, unseen until the crosshair is on it', () => {
    const view = body(), glow = new TargetGlow();
    const mine = view.meshes.length;
    expect(mine).toBe(2);
    glow.frame(1 / 60, { group: view.group, meshes: view.meshes }, false, camera, 720);
    const s = shells(view.group);
    expect(s.length).toBeGreaterThanOrEqual(mine);
    expect(s.length % mine).toBe(0);
    expect(s.some((m) => m instanceof SkinnedMesh)).toBe(true);
    expect(s.every((m) => !m.visible)).toBe(true);
    for (let i = 0; i < 30; i++) glow.frame(1 / 60, { group: view.group, meshes: view.meshes }, true, camera, 720);
    expect(s.every((m) => m.visible)).toBe(true);
    expect(glow.level()).toBe(1);
    for (let i = 0; i < 60; i++) glow.frame(1 / 60, { group: view.group, meshes: view.meshes }, false, camera, 720);
    expect(glow.level()).toBe(0);
    expect(s.every((m) => !m.visible)).toBe(true);
    glow.dispose();
    view.dispose();
  });

  it('leaves a held weapon, a hung prop and the world\'s marks and lights alone', () => {
    const view = body(), glow = new TargetGlow();
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    const weapon = new Mesh(geometry, new MeshBasicMaterial());
    view.group.add(weapon);
    glow.frame(1 / 60, { group: view.group, meshes: view.meshes }, true, camera, 720);
    expect(shells(weapon)).toHaveLength(0);
    // a second draw of a surface, never a surface: no light's overlay, no shadow, no mark is laid on it
    for (const m of shells(view.group)) {
      expect(m.userData['effectLightPass']).toBe(true);
      expect((m.material as Material).depthWrite).toBe(false);
      expect((m.material as Material).depthTest).toBe(true);      // a wall hides the glow as it hides the target
      expect((m.material as Material).transparent).toBe(true);
    }
    glow.dispose();
    view.dispose();
  });

  it('follows the target: a new body takes it, no target drops it, and the body\'s own geometry is never freed', () => {
    const a = body(), b = body(), glow = new TargetGlow();
    let freed = 0;
    for (const m of [...a.meshes, ...b.meshes]) m.geometry.addEventListener('dispose', () => { freed++; });
    glow.frame(1 / 60, { group: a.group, meshes: a.meshes }, true, camera, 720);
    expect(shells(a.group).length).toBeGreaterThan(0);
    glow.frame(1 / 60, { group: b.group, meshes: b.meshes }, true, camera, 720);
    expect(shells(a.group)).toHaveLength(0);
    expect(shells(b.group).length).toBeGreaterThan(0);
    expect(glow.level()).toBeLessThan(1);                         // the new one lights from dark
    glow.frame(1 / 60, null, true, camera, 720);
    expect(shells(b.group)).toHaveLength(0);
    glow.dispose();
    expect(freed).toBe(0);
    a.dispose(); b.dispose();
  });

  it('keeps its width on the screen: thicker in the world the farther the target, thinner zoomed in', () => {
    const view = body(), glow = new TargetGlow(), at = { group: new Group(), meshes: view.meshes };
    glow.frame(1 / 60, at, true, camera, 720);
    const near = glow.thickness();
    at.group.position.set(0, 0, -200);
    glow.frame(1 / 60, at, true, camera, 720);
    expect(glow.thickness()).toBeCloseTo(near * 2, 5);
    const zoomed = new PerspectiveCamera(20, 16 / 9, 1, 1000);
    zoomed.position.copy(camera.position);
    glow.frame(1 / 60, at, true, zoomed, 720);
    expect(glow.thickness()).toBeLessThan(near * 2);
    glow.dispose();
    view.dispose();
  });
});
