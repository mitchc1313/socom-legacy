/**
 * The aim trainer's numbers (`./drills` `AIM_TRAINER_ADAPTATION`, a browser addition with no original): each round the
 * player fires, as the room's combat report tells it (`../net/protocol` `CombatReport`, the playtest instrument the
 * trainer's room turns on), counted into a session -- accuracy, headshots, kills, how fast -- by gun, and the best of each
 * kept on the device through the page's settings (`../pageStore`). Read only: nothing here changes a match.
 */
import { PART } from '../net/damage';
import { TICK_HZ, type CombatReport } from '../net/protocol';
import { DRILLS, targetCount, type DrillId, type RangeId } from './drills';

/** One round the player fired at the range. */
export interface ShotOutcome {
  /** The gun's name. */
  weapon: string;
  hit: boolean;
  /** The part struck (`../net/damage` `PART`), null on a miss or a blast's many. */
  part: number | null;
  /** The health it took, summed over the parts (the report's `damageApplied`). */
  damage: number;
  metres: number | null;
  killed: boolean;
  /** The room's tick. */
  tick: number;
  /** The target's seat, null on a miss. */
  target: number | null;
}

/**
 * A combat report as a shot at the range, or null for anything else: another seat's round, a refused request (the
 * room's own, not the player's aim), a throw or a blast, a hit on someone who is not a target.
 */
export function outcomeOf(r: CombatReport, player: number, weaponName: (id: number) => string, isTarget: (id: number) => boolean): ShotOutcome | null {
  if (r.request !== 'fire' || r.attacker?.id !== player || r.status === 'rejected') return null;
  const hit = r.status === 'applied' && r.target !== null;
  if (hit && !isTarget(r.target!.id)) return null;
  return {
    weapon: r.weapon === null ? 'unknown' : weaponName(r.weapon), hit, part: hit ? r.part : null, damage: hit ? r.damageApplied : 0,
    metres: r.distanceMetres, killed: hit && r.killed, tick: r.tick, target: hit ? r.target!.id : null,
  };
}

export interface Summary {
  shots: number; hits: number; accuracy: number | null; headshots: number; headshotRate: number | null; kills: number;
  /** From a target appearing to the first hit on it, and to its kill, seconds. */
  avgFirstHitS: number | null; avgKillS: number | null;
  avgKillMetres: number | null;
}

export interface WeaponRow { weapon: string; shots: number; hits: number; accuracy: number | null; headshots: number; kills: number }

const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** A session's count. */
export class TrainerStats {
  private shots = 0;
  private hits = 0;
  private headshots = 0;
  private kills = 0;
  private firstHits: number[] = [];
  private killTimes: number[] = [];
  private killMetres: number[] = [];
  private readonly weapons = new Map<string, { shots: number; hits: number; headshots: number; kills: number }>();
  /** Each target's appearance and whether it has been hit since. */
  private readonly lives = new Map<number, { shown: number; hit: boolean }>();

  /** A target appeared on `seat` at `tick` (a new body on a seat starts its clock over). */
  targetShown(seat: number, tick: number): void {
    this.lives.set(seat, { shown: tick, hit: false });
  }

  shot(o: ShotOutcome): void {
    this.shots++;
    const w = this.weapons.get(o.weapon) ?? { shots: 0, hits: 0, headshots: 0, kills: 0 };
    this.weapons.set(o.weapon, w);
    w.shots++;
    if (!o.hit) return;
    this.hits++; w.hits++;
    if (o.part === PART.HEAD) { this.headshots++; w.headshots++; }
    const life = o.target === null ? undefined : this.lives.get(o.target);
    if (life && !life.hit) { life.hit = true; this.firstHits.push((o.tick - life.shown) / TICK_HZ); }
    if (o.killed) {
      this.kills++; w.kills++;
      if (o.metres !== null) this.killMetres.push(o.metres);
      if (life) { this.killTimes.push((o.tick - life.shown) / TICK_HZ); this.lives.delete(o.target!); }
    }
  }

  summary(): Summary {
    return {
      shots: this.shots, hits: this.hits, accuracy: this.shots ? this.hits / this.shots : null,
      headshots: this.headshots, headshotRate: this.hits ? this.headshots / this.hits : null, kills: this.kills,
      avgFirstHitS: mean(this.firstHits), avgKillS: mean(this.killTimes), avgKillMetres: mean(this.killMetres),
    };
  }

  byWeapon(): WeaponRow[] {
    return [...this.weapons].map(([weapon, w]) => ({ weapon, ...w, accuracy: w.shots ? w.hits / w.shots : null }));
  }

  reset(): void {
    this.shots = this.hits = this.headshots = this.kills = 0;
    this.firstHits = []; this.killTimes = []; this.killMetres = [];
    this.weapons.clear(); this.lives.clear();
  }
}

/** Where the bests are kept (the page's settings, `../pageStore` `pageSettings`). */
export const BESTS_KEY = 's2u.aimTrainer.bests';
/** The fewest rounds a run must fire for its accuracy and headshot rate to count as a best. */
export const MIN_SHOTS_FOR_BEST = 20;

export interface BestRecord {
  accuracy: number | null; headshotRate: number | null; kills: number; avgFirstHitS: number | null; avgKillS: number | null;
}

export type Bests = Record<string, BestRecord>;

/** A drill as its bests are kept: its id, or with a count other than its own, `<id>-<count>` (`static-2`). */
export function drillKey(drill: DrillId, targets?: number): string {
  const n = targetCount(drill, targets);
  return n === DRILLS[drill].targets ? drill : `${drill}-${n}`;
}

/** Where a best is kept: the drill (and its count, when not the drill's own), the distance and the gun. */
export const bestKey = (drill: DrillId, range: RangeId, weapon: string, targets?: number): string => `${drillKey(drill, targets)}/${range}/${weapon}`;

/** The better of `old` and a run, each number on its own; `improved` names the ones the run bettered. */
export function mergeBest(old: BestRecord | undefined, run: Summary): { best: BestRecord; improved: string[] } {
  const improved: string[] = [];
  const counted = run.shots >= MIN_SHOTS_FOR_BEST;
  const higher = (name: string, was: number | null | undefined, now: number | null): number | null => {
    if (now === null || (was !== null && was !== undefined && now <= was)) return was ?? null;
    improved.push(name); return now;
  };
  const lower = (name: string, was: number | null | undefined, now: number | null): number | null => {
    if (now === null || (was !== null && was !== undefined && now >= was)) return was ?? null;
    improved.push(name); return now;
  };
  const best: BestRecord = {
    accuracy: higher('accuracy', old?.accuracy, counted ? run.accuracy : null),
    headshotRate: higher('headshots', old?.headshotRate, counted ? run.headshotRate : null),
    kills: higher('kills', old?.kills, run.kills) ?? 0,
    avgFirstHitS: lower('firstHit', old?.avgFirstHitS, run.avgFirstHitS),
    avgKillS: lower('kill', old?.avgKillS, run.avgKillS),
  };
  return { best, improved };
}

interface Store { get(key: string): string | null; set(key: string, value: string): unknown }

const isNumOrNull = (v: unknown): boolean => v === null || (typeof v === 'number' && Number.isFinite(v));

/** The kept bests; anything unreadable is none. */
export function readBests(store: Pick<Store, 'get'>): Bests {
  let raw: unknown;
  try { raw = JSON.parse(store.get(BESTS_KEY) ?? '{}'); } catch { return {}; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Bests = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const b = v as Partial<BestRecord> | null;
    if (!b || typeof b !== 'object' || typeof b.kills !== 'number') continue;
    if (![b.accuracy, b.headshotRate, b.avgFirstHitS, b.avgKillS].every(isNumOrNull)) continue;
    out[k] = { accuracy: b.accuracy ?? null, headshotRate: b.headshotRate ?? null, kills: b.kills, avgFirstHitS: b.avgFirstHitS ?? null, avgKillS: b.avgKillS ?? null };
  }
  return out;
}

export function writeBests(store: Pick<Store, 'set'>, bests: Bests): void {
  store.set(BESTS_KEY, JSON.stringify(bests));
}
