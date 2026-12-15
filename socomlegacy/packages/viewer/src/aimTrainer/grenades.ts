/**
 * Grenades at the range: what each blast did to the trainer's targets (AIM_TRAINER_GRENADES_ADAPTATION, a browser
 * addition with no original). Read only, from the room's combat report (`../net/protocol` `CombatReport`, the playtest
 * instrument the trainer's room turns on): the room alone decides who a blast hurts, how much and who dies
 * (`../net/blast`), and nothing here changes it. Pure: no room, no page.
 */
import type { CombatReport } from '../net/protocol';

export const AIM_TRAINER_GRENADES_ADAPTATION = 'grenades at the range: the room keeps the pouch full and its blast reports are read back per throw, test room only' as const;

/** One target a blast of the player's hurt, as the room reported it. */
export interface BlastOutcome {
  /** The room's tick: every report of one detonation carries the same. */
  tick: number;
  /** The throwable's or charge's name. */
  weapon: string;
  target: number;
  /** The health it took, summed over the parts (the report's `damageApplied`). */
  damage: number;
  killed: boolean;
  metres: number | null;
}

/**
 * A combat report as a blast of `player`'s on a target, or null for anything else: a round, a throw's request, a blast
 * that harmed no one (`miss`) or was refused, another's blast, a blast on someone who is not a target (the thrower too).
 */
export function blastOutcomeOf(r: CombatReport, player: number, weaponName: (id: number) => string, isTarget: (id: number) => boolean): BlastOutcome | null {
  if (r.request !== 'blast' || r.status !== 'applied' || r.attacker?.id !== player || r.target === null || !isTarget(r.target.id)) return null;
  return {
    tick: r.tick, weapon: r.weapon === null ? 'unknown' : weaponName(r.weapon), target: r.target.id,
    damage: r.damageApplied, killed: r.killed, metres: r.distanceMetres,
  };
}

/** One detonation's take: the targets it caught, their health taken, its kills. */
export interface DetonationTake { tick: number; weapon: string; targets: number; damage: number; kills: number }

export interface GrenadeSummary {
  /** Detonations that caught at least one target. */
  detonations: number;
  targetsHit: number;
  damage: number;
  kills: number;
  /** The most targets one detonation caught. */
  mostInOne: number;
}

/** A run's grenades: each detonation's reports, grouped by the room's tick and the item (one blast, one group). */
export class GrenadeTally {
  private readonly takes: (DetonationTake & { seen: Set<number> })[] = [];

  blast(o: BlastOutcome): DetonationTake {
    let t = this.takes.at(-1);
    if (!t || t.tick !== o.tick || t.weapon !== o.weapon) {
      t = { tick: o.tick, weapon: o.weapon, targets: 0, damage: 0, kills: 0, seen: new Set() };
      this.takes.push(t);
    }
    if (!t.seen.has(o.target)) { t.seen.add(o.target); t.targets++; }
    t.damage += o.damage;
    if (o.killed) t.kills++;
    return this.view(t);
  }

  /** The newest detonation's take, or null. */
  last(): DetonationTake | null {
    const t = this.takes.at(-1);
    return t ? this.view(t) : null;
  }

  summary(): GrenadeSummary {
    let targetsHit = 0, damage = 0, kills = 0, mostInOne = 0;
    for (const t of this.takes) { targetsHit += t.targets; damage += t.damage; kills += t.kills; mostInOne = Math.max(mostInOne, t.targets); }
    return { detonations: this.takes.length, targetsHit, damage, kills, mostInOne };
  }

  reset(): void { this.takes.length = 0; }

  private view(t: DetonationTake): DetonationTake {
    return { tick: t.tick, weapon: t.weapon, targets: t.targets, damage: t.damage, kills: t.kills };
  }
}

/** One line for a detonation's take: "2 hit · 87 dmg · 1 kill". */
export function takeLine(t: Pick<DetonationTake, 'targets' | 'damage' | 'kills'>): string {
  const bits = [`${t.targets} hit`, `${Math.round(t.damage)} dmg`];
  if (t.kills) bits.push(`${t.kills} ${t.kills === 1 ? 'kill' : 'kills'}`);
  return bits.join(' · ');
}
