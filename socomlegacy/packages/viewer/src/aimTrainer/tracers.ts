/**
 * The aim trainer's practice tracers (SPRAY_BOARD_ADAPTATION, `./spray`): a line for every round the player fires at the
 * range, from where it left to where it ended, coloured by its place in the string and fading out. A browser addition
 * with no original: the game's own tracers (`../fire` `drawTracer`, every fourth round of the guns that carry them;
 * research 89 section 4) are drawn as they always are, this only draws beside them while the range runs with its spray
 * option on.
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';
import type { V3 } from './drills';

/** SPRAY_BOARD_ADAPTATION: how long a practice tracer stays lit, seconds (a choice: long enough to read a string). */
export const TRACER_LIFE_S = 2;
/** SPRAY_BOARD_ADAPTATION: the most practice tracers lit at once; the oldest goes first. */
export const TRACER_MAX = 64;
/** The round number at which the colour stops changing. */
const TRACER_RAMP = 20;

/** A round's colour by its number in the string: pale gold for the first, deepening to red by the twentieth. */
export function tracerColour(n: number): [number, number, number] {
  const t = Math.min(Math.max((n - 1) / (TRACER_RAMP - 1), 0), 1);
  return [1, 0.95 - 0.7 * t, 0.7 - 0.6 * t];
}

interface Lit { from: V3; to: V3; colour: [number, number, number]; age: number }

export class PracticeTracers {
  readonly object: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly lit: Lit[] = [];
  private readonly pos: BufferAttribute;
  private readonly col: BufferAttribute;

  constructor(private readonly max = TRACER_MAX) {
    const g = new BufferGeometry();
    this.pos = new BufferAttribute(new Float32Array(max * 6), 3);
    this.col = new BufferAttribute(new Float32Array(max * 6), 3);
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.col);
    g.setDrawRange(0, 0);
    // Additive: a line darkened toward black fades out over whatever is behind it.
    const m = new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    this.object = new LineSegments(g, m);
    this.object.name = 'aim-trainer-tracers';
    this.object.frustumCulled = false;
    this.object.renderOrder = 10;
  }

  add(from: V3, to: V3, n: number): void {
    this.lit.push({ from: [...from], to: [...to], colour: tracerColour(n), age: 0 });
    while (this.lit.length > this.max) this.lit.shift();
    this.write();
  }

  frame(dt: number): void {
    if (!this.lit.length) return;
    for (const l of this.lit) l.age += dt;
    // Oldest first, so the expired are at the front.
    while (this.lit.length && this.lit[0]!.age > TRACER_LIFE_S) this.lit.shift();
    this.write();
  }

  live(): number { return this.lit.length; }

  clear(): void {
    this.lit.length = 0;
    this.write();
  }

  dispose(): void {
    this.clear();
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }

  private write(): void {
    const p = this.pos.array as Float32Array, c = this.col.array as Float32Array;
    this.lit.forEach((l, i) => {
      const k = i * 6, fade = Math.max(0, 1 - l.age / TRACER_LIFE_S);
      p.set(l.from, k); p.set(l.to, k + 3);
      const [r, g, b] = l.colour;
      // The far end a little dimmer: the line reads as leaving the muzzle.
      c[k] = r * fade; c[k + 1] = g * fade; c[k + 2] = b * fade;
      c[k + 3] = r * fade * 0.55; c[k + 4] = g * fade * 0.55; c[k + 5] = b * fade * 0.55;
    });
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
    this.object.geometry.setDrawRange(0, this.lit.length * 2);
  }
}
