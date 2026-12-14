/**
 * What grenade practice draws over the world (TEST_ROOM_GRENADE_PRACTICE_ADAPTATION; product track, a browser adaptation
 * with no original -- the game draws no path behind a grenade and no blast reach). For each of the newest throws
 * (`PRACTICE_TRAILS`): its path as it was drawn frame by frame, a small mark where it went off, and for a blast a ring
 * at its record's `Explosion_Radius` -- the reach past which the core's own `explosionDamage` gives nothing
 * (`ExplosionInfo.radius`; the disc's record, no number of this tool's). Drawn over the world (no depth test), as the
 * core's own debug trail is, so a path round a corner stays in sight. The colours and the lift are this tool's.
 */
import { BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, LineLoop, type Scene } from 'three';
import type { PracticeThrow } from './session';

/** The marks and the reach ring above the point the grenade went off, so a flat floor does not hide them. */
export const PRACTICE_OVERLAY_LIFT = 0.5;
const PATH_COLOR = 0x5ad1ff;
const MARK_COLOR = 0xffffff;
const REACH_COLOR = 0xff8a3d;
const MARK_RADIUS = 2;
const RING_SEGMENTS = 96;
/** Under the core's debug trail (10003), over the world. */
const RENDER_ORDER = 10002;

export interface OverlaySource { readonly version: number; trails(): readonly PracticeThrow[] }

function material(color: number, opacity: number): LineBasicMaterial {
  return new LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
}

function ring(center: readonly number[], radius: number): Float32BufferAttribute {
  const out = new Float32Array(RING_SEGMENTS * 3);
  for (let i = 0; i < RING_SEGMENTS; i++) {
    const a = (i / RING_SEGMENTS) * Math.PI * 2;
    out[i * 3] = center[0]! + Math.cos(a) * radius;
    out[i * 3 + 1] = center[1]! + PRACTICE_OVERLAY_LIFT;
    out[i * 3 + 2] = center[2]! + Math.sin(a) * radius;
  }
  return new Float32BufferAttribute(out, 3);
}

export class PracticeOverlay {
  readonly group = new Group();
  private drawn = -1;

  constructor(private readonly scene: Scene) {
    this.group.name = 'grenade-practice';
    scene.add(this.group);
  }

  /** Redrawn when the session's `version` moved: a point, a blast, a throw, a clear. */
  frame(source: OverlaySource): void {
    if (source.version === this.drawn) return;
    this.drawn = source.version;
    this.clear();
    const trails = source.trails();
    trails.forEach((t, i) => {
      const age = trails.length - 1 - i;                     // 0: the newest
      const fade = Math.max(0.25, 1 - age * 0.25);
      if (t.path.length > 1) this.add(new Line(this.geometry(new Float32BufferAttribute(t.path.flat(), 3)), material(PATH_COLOR, 0.95 * fade)), 'practice-path');
      if (!t.blast) return;
      this.add(new LineLoop(this.geometry(ring(t.blast, MARK_RADIUS)), material(MARK_COLOR, 0.9 * fade)), 'practice-mark');
      if (t.detonation === 'blast' && t.radius !== null && t.radius > 0) {
        this.add(new LineLoop(this.geometry(ring(t.blast, t.radius)), material(REACH_COLOR, 0.8 * fade)), 'practice-reach');
      }
    });
  }

  clear(): void {
    for (const c of [...this.group.children] as Line[]) {
      c.geometry.dispose();
      (c.material as LineBasicMaterial).dispose();
      this.group.remove(c);
    }
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.group);
  }

  private geometry(position: Float32BufferAttribute): BufferGeometry {
    return new BufferGeometry().setAttribute('position', position);
  }

  private add(line: Line, name: string): void {
    line.name = name;
    line.frustumCulled = false;
    line.renderOrder = RENDER_ORDER;
    this.group.add(line);
  }
}
