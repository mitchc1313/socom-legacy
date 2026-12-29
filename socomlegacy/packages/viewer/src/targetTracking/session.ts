/**
 * A target tracking session (TARGET_TRACKING_ADAPTATION, a browser addition with no original; product track): its clock,
 * the targets cleared, the rounds that hit and whether each target cleared would have been killed. Pure: no room, no page.
 *
 * The clock is the page's drawn time: 90 seconds from the end of a 3 second get-ready, held while the game is (`Frame.live`
 * false). A target is cleared once the crosshair has been on it for 5 seconds in all: a slip holds the time kept, it does
 * not start it over.
 *
 * The rounds are the room's own word on each (`../net/protocol` `CombatReport`), as the aim trainer's numbers are. A round
 * that met two parts, or a shotgun pull, has several rows and counts once (`seq`). The room holds the target deathless, so
 * it lays each hit on a copy and keeps none of it; this session lays the same hits on a health of the target's own with the
 * game's damage model (`../net/damage`), and that health says whether the target would have died. Rounds only: a grenade's
 * blast is no round, so it neither counts nor hurts here.
 */
import { applyHit, freshHealth, isDead, overall, quantiseHit, type Health } from '../net/damage';
import type { CombatReport } from '../net/protocol';

/** The label every part of the mode names itself by. */
export const TARGET_TRACKING_ADAPTATION =
  'A browser addition with no original: the test room\'s target tracking. Targets are seats of the page\'s own offline room that ' +
  'never die, glow under the crosshair, and give a point for 5 seconds on them.';

export const SESSION_SECONDS = 90;
/** The time on a target that clears it, seconds in all. */
export const CLEAR_SECONDS = 5;
export const READY_SECONDS = 3;
/** The most one frame may add, seconds: a page stalled or hidden loses no session to it. */
const MAX_FRAME_S = 0.25;
const EPSILON = 1e-6;

export type TrackingPhase = 'off' | 'ready' | 'live' | 'done';

export interface TargetScore {
  /** The target's place in the session, from 1. */
  n: number;
  cleared: boolean;
  /** Seconds the crosshair was on it, and seconds it was up. */
  onS: number; upS: number;
  shots: number; hits: number;
  /** Whether the rounds that hit it would have killed it, and the health they left (0..1, the HUD's bar). */
  killed: boolean; health: number;
}

export interface TrackingTotals {
  cleared: number;
  /** The targets cleared that would have been killed. */
  kills: number;
  shots: number; hits: number; accuracy: number | null;
}

export interface TrackingView extends TrackingTotals {
  phase: TrackingPhase;
  /** The get-ready's seconds left, and the session's. */
  readyLeft: number; left: number;
  paused: boolean;
  onTarget: boolean;
  /** The target up now, or null between two. */
  current: TargetScore | null;
}

export interface TrackingResults extends TrackingTotals {
  /** The share of the time a target was up that the crosshair was on it. */
  onShare: number | null;
  targets: TargetScore[];
}

export interface Frame {
  /** The crosshair is on the target. */
  on: boolean;
  /** The game runs and a target can stand; false holds the clock. */
  live: boolean;
  /** The room's tick now. */
  tick: number;
}

interface Tracked { seat: number; from: number; to: number; score: TargetScore; health: Health }

export class TrackingSession {
  private phase: TrackingPhase = 'off';
  private readyLeft = 0;
  private left = 0;
  private paused = false;
  private onTarget = false;
  /** The room's ticks the clock ran between: a round outside them is no round of the session. */
  private liveFrom = Infinity;
  private liveTo = Infinity;
  private targets: Tracked[] = [];
  private current: Tracked | null = null;
  /** Each round heard, by its room round and command: the target it was fired at, and whether it hit. */
  private readonly rounds = new Map<string, { at: Tracked; hit: boolean }>();
  private loose = 0;

  /** `player`: the seat whose rounds count. */
  constructor(private readonly player: number) {}

  start(): void {
    this.phase = 'ready';
    this.readyLeft = READY_SECONDS;
    this.left = SESSION_SECONDS;
    this.paused = false;
    this.onTarget = false;
    this.liveFrom = this.liveTo = Infinity;
    this.targets = [];
    this.current = null;
    this.rounds.clear();
    this.loose = 0;
  }

  /** End it early: no results. */
  stop(): void { if (this.active()) { this.phase = 'off'; this.current = null; } }

  active(): boolean { return this.phase === 'ready' || this.phase === 'live'; }

  /** A target appeared on `seat` at the room's `tick`; one still up is left as it stands, not cleared. */
  shown(seat: number, tick: number): void {
    if (!this.active()) return;
    if (this.current) this.current.to = tick;
    this.current = {
      seat, from: tick, to: Infinity, health: freshHealth(),
      score: { n: this.targets.length + 1, cleared: false, onS: 0, upS: 0, shots: 0, hits: 0, killed: false, health: 1 },
    };
    this.targets.push(this.current);
  }

  /** One drawn frame of `dt` seconds; the seat of the target it cleared, or null. */
  frame(dt: number, f: Frame): number | null {
    if (!this.active()) return null;
    this.paused = !f.live;
    this.onTarget = f.on && f.live;
    if (!f.live) return null;
    let step = Math.min(MAX_FRAME_S, Math.max(0, dt));
    if (this.phase === 'ready') {
      this.readyLeft -= step;
      if (this.readyLeft > EPSILON) return null;
      this.readyLeft = 0;
      this.phase = 'live';
      this.liveFrom = f.tick;
      return null;
    }
    step = Math.min(step, this.left);
    this.left -= step;
    let cleared: number | null = null;
    const t = this.current;
    if (t) {
      t.score.upS += step;
      if (f.on) t.score.onS += step;
      if (t.score.onS >= CLEAR_SECONDS - EPSILON) {
        t.score.onS = CLEAR_SECONDS;
        t.score.cleared = true;
        t.to = f.tick;
        this.current = null;
        cleared = t.seat;
      }
    }
    if (this.left <= EPSILON) {
      this.left = 0;
      this.phase = 'done';
      this.liveTo = f.tick;
      this.onTarget = false;
      this.current = null;
    }
    return cleared;
  }

  /** The room's word on a round; `piercing` the gun's own (its record's, unquantised). Anything but a round of the player's is passed over. */
  report(r: CombatReport, piercing: number): void {
    if (this.phase !== 'live' && this.phase !== 'done') return;
    if (r.request !== 'fire' || r.attacker?.id !== this.player || r.status === 'rejected') return;
    if (r.tick < this.liveFrom || r.tick > this.liveTo) return;
    const key = r.seq === undefined ? `loose ${this.loose++}` : `${r.round} ${r.seq}`;
    let round = this.rounds.get(key);
    if (!round) {
      const at = this.upAt(r.tick);
      if (!at) return;                                           // fired between two targets
      round = { at, hit: false };
      this.rounds.set(key, round);
      at.score.shots++;
    }
    const { at } = round;
    if (r.status !== 'applied' || r.target?.id !== at.seat) return;
    if (!round.hit) { round.hit = true; at.score.hits++; }
    // As the room lays it: a bullet at the hit packet's piercing, a shotgun's pellets each at the ammo's own (`Room.volleyHit`).
    if (r.hitLocations) for (const h of r.hitLocations) applyHit(at.health, h.part, h.rawDamage, piercing);
    else if (r.part !== null && r.rawDamage !== null) applyHit(at.health, r.part, r.rawDamage, quantiseHit(r.rawDamage, piercing).piercing);
    at.score.killed = isDead(at.health);
    at.score.health = overall(at.health);
  }

  view(): TrackingView {
    return {
      ...this.totals(), phase: this.phase, readyLeft: this.readyLeft, left: this.left, paused: this.active() && this.paused,
      onTarget: this.onTarget, current: this.current ? { ...this.current.score } : null,
    };
  }

  /** The health the current target would have, or null with none up. */
  targetHealth(): Health | null { return this.current?.health ?? null; }

  /** The finished session's numbers; null before its end. */
  results(): TrackingResults | null {
    if (this.phase !== 'done') return null;
    const seen = this.targets.map((t) => t.score).filter((s) => s.upS > 0);
    const up = seen.reduce((a, s) => a + s.upS, 0), on = seen.reduce((a, s) => a + s.onS, 0);
    return { ...this.totals(), onShare: up > 0 ? on / up : null, targets: seen.map((s) => ({ ...s })) };
  }

  /** The last target up at the room's `tick`. */
  private upAt(tick: number): Tracked | null {
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i]!;
      if (t.from <= tick) return tick <= t.to ? t : null;
    }
    return null;
  }

  private totals(): TrackingTotals {
    let cleared = 0, kills = 0, shots = 0, hits = 0;
    for (const { score: s } of this.targets) {
      shots += s.shots; hits += s.hits;
      if (s.cleared) { cleared++; if (s.killed) kills++; }
    }
    return { cleared, kills, shots, hits, accuracy: shots ? hits / shots : null };
  }
}
