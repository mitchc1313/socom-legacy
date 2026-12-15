/**
 * The aim trainer's hit feedback (`./drills` `AIM_TRAINER_ADAPTATION`, a browser addition with no original): one line
 * after each round at the range -- the part struck, the health it took, the distance, a kill. Shown only while the
 * trainer runs, in its own overlay; the game's HUD is not touched.
 */
import { HIT_LOCATION_NAMES } from '../net/combatHealth';
import type { ShotOutcome } from './stats';

/** How long a line stays up, seconds. */
export const FEEDBACK_SECONDS = 1.6;

export function hitLine(o: ShotOutcome): string {
  if (!o.hit) return 'MISS';
  const part = o.part === null ? 'HIT' : (HIT_LOCATION_NAMES[o.part] ?? 'hit').toUpperCase();
  const bits = [part, `${Math.round(o.damage)} dmg`];
  if (o.metres !== null) bits.push(`${Math.round(o.metres)} m`);
  if (o.killed) bits.push('KILL');
  return bits.join(' · ');
}
