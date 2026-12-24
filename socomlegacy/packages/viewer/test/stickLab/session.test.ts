import { describe, expect, it, vi } from 'vitest';
import { lookStickOf, RIGHT_STICK, type StickConfig } from '../../src/look';
import { FLICK_TARGETS, TARGET_RADIUS_DEG, type Vec2 } from '../../src/stickLab/drills';
import { INTRO_S, LabSession, labPlan, type LabStartOptions } from '../../src/stickLab/session';

/**
 * The stick lab's run (STICK_LAB_ADAPTATION): each setting in turn, the game's own preset put on the look stick while it
 * runs and the player's own put back at the end; a short intro, the flicks, the tracking; a screen over the game restarts
 * the drill it interrupted.
 */

const DT = 1 / 60;
const custom: StickConfig = { deadZone: 0.1, gain: 0.9, exponent: 3, ramp: 0.4 };

function rig() {
  const applyStick = vi.fn((_s: StickConfig) => {});
  const restore = vi.fn(() => {});
  const s = new LabSession({ applyStick, restore });
  let aim: Vec2 = [100, 3];
  /** One frame: the aimer moves toward the first target at `speed` deg/s, then the session reads it. */
  const frame = (speed = 150, paused = false, push: number | null = null): void => {
    const t = s.view().targets[0]?.at;
    if (t) {
      const dx = t[0] - aim[0], dy = t[1] - aim[1], d = Math.hypot(dx, dy), step = speed * DT;
      aim = d <= step ? [t[0], t[1]] : [aim[0] + (dx / d) * step, aim[1] + (dy / d) * step];
    }
    s.frame(DT, aim, push, paused);
  };
  const until = (done: () => boolean, cap = 60 * 600): void => { for (let i = 0; i < cap && !done(); i++) frame(); };
  const start = (o: Partial<LabStartOptions> = {}): void => s.start({ run: 'compare', setting: 'yours', size: 'medium', speed: 'medium', yours: RIGHT_STICK, ...o });
  return { s, applyStick, restore, frame, until, start, aim: () => aim, setAim: (a: Vec2) => { aim = a; } };
}

describe('the plan', () => {
  it('a comparison: flicks then tracking on each preset, and on the player\'s own only when it is no preset', () => {
    expect(labPlan('compare', 'yours', RIGHT_STICK)).toEqual([
      { setting: 'recruit', drill: 'flick' }, { setting: 'recruit', drill: 'track' },
      { setting: 'sailor', drill: 'flick' }, { setting: 'sailor', drill: 'track' },
      { setting: 'seal', drill: 'flick' }, { setting: 'seal', drill: 'track' },
    ]);
    expect(labPlan('compare', 'seal', custom).map((p) => p.setting)).toEqual(['recruit', 'recruit', 'sailor', 'sailor', 'seal', 'seal', 'yours', 'yours']);
  });

  it('one drill on one setting; "yours" counted as the preset it is', () => {
    expect(labPlan('flick', 'seal', custom)).toEqual([{ setting: 'seal', drill: 'flick' }]);
    expect(labPlan('track', 'yours', lookStickOf(1, null))).toEqual([{ setting: 'sailor', drill: 'track' }]);
    expect(labPlan('track', 'yours', custom)).toEqual([{ setting: 'yours', drill: 'track' }]);
  });
});

describe('the one-setting check and the dead-zone sweep', () => {
  it('a check: flicks then tracking on one setting, "yours" counted as the preset it is', () => {
    expect(labPlan('check', 'seal', custom)).toEqual([{ setting: 'seal', drill: 'flick' }, { setting: 'seal', drill: 'track' }]);
    expect(labPlan('check', 'yours', lookStickOf(1, null)).map((p) => p.setting)).toEqual(['sailor', 'sailor']);
  });

  it('a sweep: flicks then tracking at each dead zone, on the setting\'s own speed and wind-up', () => {
    const plan = labPlan('sweep', 'seal', custom, 0.05);
    expect(plan.map((p) => p.drill)).toEqual(['flick', 'track', 'flick', 'track', 'flick', 'track', 'flick', 'track']);
    expect(plan.map((p) => Math.round(p.stick!.deadZone * 100))).toEqual([16, 16, 12, 12, 8, 8, 5, 5]);
    expect(plan.every((p) => p.setting === 'seal' && p.stick!.gain === lookStickOf(2, null).gain)).toBe(true);
    expect(plan[2]!.label).toMatch(/SEAL.*dead zone 12%/);
  });

  it('a sweep puts each dead zone on the stick in turn and keeps each one\'s numbers with the stick it ran on', () => {
    const r = rig();
    r.start({ run: 'sweep', setting: 'seal', floor: 0.05 });
    r.until(() => !r.s.active());
    expect(r.applyStick.mock.calls.map((c) => Math.round(c[0].deadZone * 100))).toEqual([16, 12, 8, 5]);
    const res = r.s.results();
    expect(res.map((x) => Math.round(x.stick.deadZone * 100))).toEqual([16, 12, 8, 5]);
    expect(res.every((x) => x.setting === 'seal' && x.flick !== null && x.track !== null)).toBe(true);
    expect(r.restore).toHaveBeenCalledTimes(1);
  });

  it('the view names the dead zone under test, has its stick, and counts the settings rather than the drills', () => {
    const r = rig();
    r.start({ run: 'sweep', setting: 'seal', floor: 0.05 });
    r.frame();
    expect(r.s.view()).toMatchObject({ entry: 0, entries: 4 });
    expect(r.s.view().label).toMatch(/dead zone 16%/);
    expect(r.s.view().stick).toEqual(lookStickOf(2, null));
    expect(r.s.expectedStick()).toEqual(lookStickOf(2, null));
    r.until(() => r.s.view().entry === 1);
    expect(r.s.view().label).toMatch(/dead zone 12%/);
    expect(Math.round(r.s.expectedStick()!.deadZone * 100)).toBe(12);
    r.start({ run: 'check', setting: 'sailor' });
    r.frame();
    expect(r.s.view()).toMatchObject({ entry: 0, entries: 1, label: 'SAILOR', drill: 'flick' });
  });
});

describe('a run', () => {
  it('puts the first setting on the stick at once, then an intro with no ring', () => {
    const r = rig();
    r.start();
    expect(r.s.active()).toBe(true);
    expect(r.applyStick).toHaveBeenCalledTimes(1);
    expect(r.applyStick.mock.calls[0]![0]).toEqual(RIGHT_STICK);
    expect(r.s.expectedStick()).toEqual(RIGHT_STICK);
    r.frame();
    expect(r.s.view()).toMatchObject({ phase: 'intro', setting: 'recruit', drill: 'flick', step: 0, steps: 6, targets: [] });
  });

  it('after the intro, the first ring stands off where the player looks; a steep look is levelled toward the horizon', () => {
    const r = rig();
    r.setAim([100, 30]);
    r.start();
    for (let t = 0; t < INTRO_S + DT; t += DT) r.frame(0);
    const v = r.s.view();
    expect(v.phase).toBe('flick');
    expect(v.trial).toBe(0);
    expect(v.trials).toBe(16);
    expect(v.targets).toHaveLength(1);
    expect(v.targets[0]!.at[0]).toBeCloseTo(100 + FLICK_TARGETS[0]![0], 6);
    expect(v.targets[0]!.at[1]).toBeCloseTo(10 + FLICK_TARGETS[0]![1], 6);
    expect(v.targets[0]!.radius).toBe(TARGET_RADIUS_DEG.medium);
    expect(v.targets[0]!.state).toBe('live');
  });

  it('runs every step to the end: each preset on the stick in turn, the player\'s own back once, a result for each setting', () => {
    const r = rig();
    r.start();
    r.until(() => r.s.view().phase === 'done');
    expect(r.s.view().phase).toBe('done');
    expect(r.s.active()).toBe(false);
    expect(r.applyStick.mock.calls.map((c) => c[0])).toEqual([RIGHT_STICK, lookStickOf(1, null), lookStickOf(2, null)]);
    expect(r.restore).toHaveBeenCalledTimes(1);
    const res = r.s.results();
    expect(res.map((x) => x.setting)).toEqual(['recruit', 'sailor', 'seal']);
    for (const x of res) {
      expect(x.flick?.acquired).toBe(16);
      expect(x.track!.onTargetShare).toBeGreaterThan(0.9);
      expect(x.stick).toEqual(x.setting === 'recruit' ? RIGHT_STICK : lookStickOf(x.setting === 'sailor' ? 1 : 2, null));
    }
  });

  it('a ring held shows as hit for a moment, then the next ring', () => {
    const r = rig();
    r.start({ run: 'flick', setting: 'recruit' });
    r.until(() => r.s.view().phase === 'gap');
    expect(r.s.view().targets[0]!.state).toBe('hit');
    expect(r.s.view().lastFlick?.acquired).toBe(true);
    r.until(() => r.s.view().phase === 'flick');
    expect(r.s.view().trial).toBe(1);
  });

  it('a screen over the game, or no aim, restarts the drill from its intro', () => {
    const r = rig();
    r.start({ run: 'flick', setting: 'recruit' });
    r.until(() => r.s.view().phase === 'flick' && r.s.view().trial === 3);
    r.frame(150, true);
    expect(r.s.view()).toMatchObject({ phase: 'intro', trial: 0, paused: true, targets: [] });
    r.frame(150, true);
    expect(r.s.view().paused).toBe(true);
    r.frame();
    expect(r.s.view()).toMatchObject({ phase: 'intro', paused: false });
    r.until(() => r.s.view().phase === 'flick');
    expect(r.s.view().trial).toBe(0);
    r.s.frame(DT, null, null, false);
    expect(r.s.view().phase).toBe('intro');
    expect(r.applyStick).toHaveBeenCalledTimes(1);           // the same setting: not put on again
  });

  it('stopped: the player\'s own stick back, nothing running, the finished settings kept', () => {
    const r = rig();
    r.start();
    r.until(() => r.s.view().setting === 'sailor');
    r.s.stop();
    expect(r.restore).toHaveBeenCalledTimes(1);
    expect(r.s.active()).toBe(false);
    expect(r.s.view().phase).toBe('idle');
    expect(r.s.results().map((x) => x.setting)).toEqual(['recruit']);
    r.s.stop();
    expect(r.restore).toHaveBeenCalledTimes(1);
  });

  it('tracking: the ring moves, and shows on while the reticle is on it', () => {
    const r = rig();
    r.start({ run: 'track', setting: 'seal' });
    r.until(() => r.s.view().phase === 'track');
    const first = r.s.view().targets[0]!.at;
    for (let i = 0; i < 120; i++) r.frame(400);
    const v = r.s.view();
    expect(v.targets[0]!.at[0]).not.toBeCloseTo(first[0], 1);
    expect(v.targets[0]!.state).toBe('on');
    expect(v.track!.elapsed).toBeGreaterThan(1.9);
    expect(v.track!.onTargetShare).toBeGreaterThan(0.8);
  });
});
