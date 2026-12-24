/**
 * The stick lab's run (STICK_LAB_ADAPTATION, a browser addition with no original), without the page: each setting in turn
 * -- a game preset put on the look stick through `applyStick`, the player's own put back through `restore` at the end --
 * and on each a short intro, then the flicks or the tracking. A screen over the game, or no aim (not on foot, dead),
 * restarts the drill it interrupted from its intro, so no drill is measured across a gap.
 *
 * The lab's frame: azimuth right and elevation up, degrees, in whatever frame `frame`'s aim is given; each drill starts
 * where the player looks as its intro ends (the elevation levelled to within `HOME_EL_DEG`), and its rings stand off that.
 */
import type { StickConfig } from '../look';
import type { LabResult } from './advice';
import { flickTrials, TARGET_RADIUS_DEG, TRACK_SPEED_DEG, type FlickTrial, type TargetSize, type TrackSpeed, type Vec2 } from './drills';
import { FlickMeter, summarizeFlicks, TrackMeter, wrapDeg, type FlickResult } from './measure';
import { comparisonSettings, LAB_SETTINGS, resolveSetting, stickOfSetting, sweepSticks, type LabSettingId } from './settings';
import type { LabRun } from './store';

/** The intro before each drill, seconds: the setting named, the stick already on it. */
export const INTRO_S = 2.5;
/** A taken (or missed) ring shows so long before the next, seconds. */
export const GAP_S = 0.25;
/** A drill's start is levelled to within this of the horizon, degrees: its rings stay inside the prone pitch limits. */
export const HOME_EL_DEG = 10;

export type LabDrill = 'flick' | 'track';
/**
 * A drill on a setting. A sweep's step also carries the stick it runs on -- the setting's own with another of the DEAD ZONE
 * slider's dead zones (`./settings` `sweepSticks`) -- and the name it goes by.
 */
export interface LabStep { setting: LabSettingId; drill: LabDrill; stick?: StickConfig; label?: string }

const both = (setting: LabSettingId, extra: Omit<LabStep, 'setting' | 'drill'> = {}): LabStep[] =>
  [{ setting, drill: 'flick', ...extra }, { setting, drill: 'track', ...extra }];

/** The steps of a run; `floor` is the page's drift guard on the look stick, below which a sweep tries no dead zone. */
export function labPlan(run: LabRun, setting: LabSettingId, yours: StickConfig, floor = 0): LabStep[] {
  if (run === 'compare') return comparisonSettings(yours).flatMap((s) => both(s));
  const one = resolveSetting(setting, yours);
  if (run === 'check') return both(one);
  if (run === 'sweep') {
    return sweepSticks(stickOfSetting(one, yours), floor).flatMap((e) =>
      both(one, { stick: e.stick, label: `${LAB_SETTINGS[one].name} · dead zone ${Math.round(e.stick.deadZone * 100)}%` }));
  }
  return [{ setting: one, drill: run }];
}

/** A step's setting under test: the same key for its two drills, another for each of a sweep's dead zones. */
const keyOf = (step: LabStep): string => (step.stick ? `${step.setting}@${step.stick.deadZone}` : step.setting);

export interface LabStartOptions {
  run: LabRun;
  setting: LabSettingId;
  size: TargetSize;
  speed: TrackSpeed;
  /** The player's own look stick, as stored. */
  yours: StickConfig;
  /** The page's drift guard on the look stick (0..1): a sweep tries no dead zone under it. */
  floor?: number;
}

export interface LabTarget {
  /** Where it stands, in the aim's own frame. */
  at: Vec2;
  radius: number;
  state: 'live' | 'on' | 'hit' | 'miss';
}

export type LabPhase = 'idle' | 'intro' | 'flick' | 'gap' | 'track' | 'done';

export interface LabView {
  phase: LabPhase;
  step: number;
  steps: number;
  setting: LabSettingId | null;
  /** The setting under test by name (a sweep's: with its dead zone), and the stick it runs on; null when none runs. */
  label: string | null;
  stick: StickConfig | null;
  /** The setting under test (0-based) and how many the run has: a check has one, a comparison three or four. */
  entry: number;
  entries: number;
  drill: LabDrill | null;
  /** The flick under way (0-based), and of how many. */
  trial: number;
  trials: number;
  targets: LabTarget[];
  /** Seconds of the intro left. */
  introLeft: number;
  /** Held by a screen over the game or no aim. */
  paused: boolean;
  lastFlick: FlickResult | null;
  track: { elapsed: number; onTargetShare: number } | null;
  /** Where the drill started, in the aim's frame (null before its intro ends). */
  home: Vec2 | null;
}

export interface LabSessionOptions {
  applyStick(stick: StickConfig): void;
  restore(): void;
}

export class LabSession {
  private phase: LabPhase = 'idle';
  private plan: LabStep[] = [];
  private stepAt = 0;
  private size: TargetSize = 'medium';
  private speed: TrackSpeed = 'medium';
  private yours: StickConfig | null = null;
  private applied: string | null = null;
  private appliedStick: StickConfig | null = null;
  private introT = 0;
  private paused = false;
  private home: Vec2 | null = null;
  private trials: FlickTrial[] = flickTrials();
  private trialAt = 0;
  private flick: FlickMeter | null = null;
  private flicks: FlickResult[] = [];
  private lastFlick: FlickResult | null = null;
  private gap = 0;
  private gapHit = false;
  private track: TrackMeter | null = null;
  private done_: LabResult[] = [];
  private partial = new Map<string, LabResult>();

  constructor(private readonly opts: LabSessionOptions) {}

  start(o: LabStartOptions): void {
    if (this.active()) this.stop();
    this.plan = labPlan(o.run, o.setting, o.yours, o.floor ?? 0);
    this.size = o.size;
    this.speed = o.speed;
    this.yours = o.yours;
    this.applied = null;
    this.appliedStick = null;
    this.done_ = [];
    this.partial.clear();
    this.lastFlick = null;
    this.stepAt = 0;
    this.beginStep();
  }

  stop(): void {
    if (!this.active()) return;
    this.phase = 'idle';
    this.clearDrill();
    this.opts.restore();
  }

  active(): boolean {
    return this.phase !== 'idle' && this.phase !== 'done';
  }

  /** The stick the run has on now (null when none runs). */
  expectedStick(): StickConfig | null {
    return this.active() ? this.appliedStick : null;
  }

  /** The settings finished, each with the drills run on it. */
  results(): LabResult[] {
    return [...this.done_];
  }

  options(): { size: TargetSize; speed: TrackSpeed } {
    return { size: this.size, speed: this.speed };
  }

  private radius(): number { return TARGET_RADIUS_DEG[this.size]; }

  private stickOf(step: LabStep): StickConfig { return step.stick ?? stickOfSetting(step.setting, this.yours!); }

  private beginStep(): void {
    const step = this.plan[this.stepAt]!;
    if (keyOf(step) !== this.applied) {
      this.applied = keyOf(step);
      this.appliedStick = this.stickOf(step);
      this.opts.applyStick(this.appliedStick);
    }
    this.restartStep();
  }

  /** The step from its intro: a drill interrupted is measured again whole. */
  private restartStep(): void {
    this.phase = 'intro';
    this.introT = 0;
    this.clearDrill();
  }

  private clearDrill(): void {
    this.home = null;
    this.trialAt = 0;
    this.flick = null;
    this.flicks = [];
    this.gap = 0;
    this.track = null;
  }

  private rel(aim: Vec2): Vec2 {
    const h = this.home!;
    return [wrapDeg(aim[0] - h[0]), aim[1] - h[1]];
  }

  private abs(p: Vec2): Vec2 {
    const h = this.home!;
    return [wrapDeg(h[0] + p[0]), h[1] + p[1]];
  }

  /** One frame: `dt` seconds, the reticle's aim (null: none), the look stick's push (0..1, null: no pad), a screen over the game. */
  frame(dt: number, aim: Vec2 | null, push: number | null, paused: boolean): void {
    if (!this.active()) return;
    if (paused || aim === null) {
      if (this.phase !== 'intro' || this.introT > 0 || this.home !== null) this.restartStep();
      this.paused = true;
      return;
    }
    this.paused = false;
    const step = this.plan[this.stepAt]!;
    if (this.phase === 'intro') {
      this.introT += dt;
      if (this.introT < INTRO_S - 1e-9) return;
      this.home = [aim[0], Math.max(-HOME_EL_DEG, Math.min(HOME_EL_DEG, aim[1]))];
      if (step.drill === 'flick') {
        this.phase = 'flick';
        this.trialAt = 0;
        this.flick = new FlickMeter(this.trials[0]!, this.radius());
        this.flick.step(0, this.rel(aim), push);
      } else {
        this.phase = 'track';
        this.track = new TrackMeter(TRACK_SPEED_DEG[this.speed], this.radius());
      }
      return;
    }
    if (this.phase === 'gap') {
      this.gap -= dt;
      if (this.gap > 0) return;
      this.trialAt++;
      if (this.trialAt >= this.trials.length) { this.finishStep(); return; }
      this.phase = 'flick';
      this.flick = new FlickMeter(this.trials[this.trialAt]!, this.radius());
      this.flick.step(0, this.rel(aim), push);
      return;
    }
    if (this.phase === 'flick' && this.flick) {
      this.flick.step(dt, this.rel(aim), push);
      if (!this.flick.done()) return;
      const r = this.flick.result();
      this.flicks.push(r);
      this.lastFlick = r;
      this.gapHit = r.acquired;
      this.gap = GAP_S;
      this.phase = 'gap';
      return;
    }
    if (this.phase === 'track' && this.track) {
      this.track.step(dt, this.rel(aim), push);
      if (this.track.done()) this.finishStep();
    }
  }

  private finishStep(): void {
    const step = this.plan[this.stepAt]!, key = keyOf(step);
    const prev = this.partial.get(key);
    const r: LabResult = {
      setting: step.setting, stick: this.stickOf(step), at: Date.now(),
      flick: step.drill === 'flick' ? summarizeFlicks(this.flicks) : prev?.flick ?? null,
      track: step.drill === 'track' && this.track ? this.track.result() : prev?.track ?? null,
    };
    this.partial.set(key, r);
    const next = this.plan[this.stepAt + 1];
    if (!next || keyOf(next) !== key) {
      this.done_.push(r);
      this.partial.delete(key);
    }
    this.stepAt++;
    if (this.stepAt >= this.plan.length) {
      this.phase = 'done';
      this.clearDrill();
      this.opts.restore();
      return;
    }
    this.beginStep();
  }

  view(): LabView {
    const step = this.plan[this.stepAt] ?? null;
    const radius = this.radius();
    const targets: LabTarget[] = [];
    if (this.home && this.phase === 'flick' && this.flick) {
      targets.push({ at: this.abs(this.trials[this.trialAt]!.to), radius, state: this.flick.on() ? 'on' : 'live' });
    } else if (this.home && this.phase === 'gap') {
      targets.push({ at: this.abs(this.trials[this.trialAt]!.to), radius, state: this.gapHit ? 'hit' : 'miss' });
    } else if (this.home && this.phase === 'track' && this.track) {
      targets.push({ at: this.abs(this.track.target()), radius, state: this.track.on() ? 'on' : 'live' });
    }
    const running = this.active();
    const keys = [...new Set(this.plan.map(keyOf))];
    const on = running && step ? step : null;
    return {
      phase: this.phase, step: this.stepAt, steps: this.plan.length,
      setting: on?.setting ?? null, label: on ? on.label ?? LAB_SETTINGS[on.setting].name : null,
      stick: on ? this.stickOf(on) : null,
      entry: on ? keys.indexOf(keyOf(on)) : 0, entries: keys.length,
      drill: on?.drill ?? null,
      trial: this.phase === 'flick' || this.phase === 'gap' ? this.trialAt : 0, trials: this.trials.length, targets,
      introLeft: this.phase === 'intro' ? Math.max(0, INTRO_S - this.introT) : 0, paused: running && this.paused,
      lastFlick: this.lastFlick,
      track: this.track ? { elapsed: this.track.elapsed(), onTargetShare: this.track.onTargetShare() } : null,
      home: this.home,
    };
  }

  /** The setting's name for the screen. */
  static settingName(id: LabSettingId): string { return LAB_SETTINGS[id].name; }
}
