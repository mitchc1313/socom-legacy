/**
 * Where a range's targets may stand and what the player would see, read off the page's own hull (`./range` `RangeDeps`;
 * AIM_TRAINER_ADAPTATION, a browser addition with no original): the flood of ground reachable from the lane
 * (`../zombies/spawns` `ZombieSpawnMap`) and a line of sight. The aim trainer and the target tracking mode each hold one.
 */
import { segmentHit, type Grid } from '@s2u/scene';
import { ZombieSpawnMap } from '../zombies/spawns';
import type { V3 } from './drills';

export class RangeGround {
  private flood: { map: ZombieSpawnMap; origin: V3; grid: Grid } | null = null;

  constructor(private readonly grid: () => Grid | null) {}

  /** The standing points found so far around `origin`; a new origin or hull floods afresh. */
  points(origin: V3): readonly V3[] {
    const grid = this.grid();
    if (!grid) return [];
    const f = this.flood;
    if (!f || f.grid !== grid || Math.hypot(f.origin[0] - origin[0], f.origin[1] - origin[1], f.origin[2] - origin[2]) > 1) {
      this.flood = { map: new ZombieSpawnMap(grid, origin), origin: [...origin], grid };
      this.flood.map.advance(30);                               // a first reach of ground at once; the rest a little each frame
    }
    return this.flood!.map.points();
  }

  /** Whether nothing of the map stands between two points; with no hull, nothing does. */
  sight(a: V3, b: V3): boolean {
    const grid = this.grid();
    return !grid || segmentHit(grid, a, b) === null;
  }

  /** A frame's share of the flood. */
  advance(): void {
    if (this.flood && !this.flood.map.stats().complete) this.flood.map.advance(3);
  }

  /** A map load: the flood goes with its hull. */
  reset(): void { this.flood = null; }
}
