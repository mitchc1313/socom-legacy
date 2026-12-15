import { describe, expect, it } from 'vitest';
import { DWELL_S, FLICK_TIMEOUT_S, flickTrials, TRACK_HOLD_S, TRACK_SECONDS, trackPoint, trackVelocity, type FlickTrial, type Vec2 } from '../../src/stickLab/drills';
import { angleBetween, FlickMeter, summarizeFlicks, TrackMeter, wrapDeg, type FlickResult } from '../../src/stickLab/measure';

/** The stick lab's measures (STICK_LAB_ADAPTATION): what the view did on each flick and through the tracking path. */

const DT = 1 / 60;
const trial = (to: Vec2, from: Vec2 = [0, 0]): FlickTrial => ({ index: 0, from, to, distance: Math.hypot(to[0] - from[0], to[1] - from[1]), band: 'large' });

/** Drives a meter with an aim along az given as a function of time, and a push likewise, until it is done. */
function drive(m: FlickMeter, az: (t: number) => number, push: (t: number) => number | null = () => null): FlickResult {
  let t = 0;
  m.step(0, [az(0), 0], push(0));
  while (!m.done()) { t += DT; m.step(DT, [az(t), 0], push(t)); }
  return m.result();
}

describe('angles', () => {
  it('wraps to -180..180 and measures the angle between two directions', () => {
    expect(wrapDeg(190)).toBeCloseTo(-170, 9);
    expect(wrapDeg(-190)).toBeCloseTo(170, 9);
    expect(angleBetween([0, 0], [30, 0])).toBeCloseTo(30, 6);
    expect(angleBetween([170, 0], [-170, 0])).toBeCloseTo(20, 6);
    expect(angleBetween([0, 0], [0, -12])).toBeCloseTo(12, 6);
    expect(angleBetween([10, 5], [10, 5])).toBe(0);
  });
});

describe('a flick', () => {
  it('straight onto the ring and held: acquired after the dwell, no overshoot, no correction', () => {
    const r = drive(new FlickMeter(trial([60, 0]), 1.5), (t) => Math.min(60, 100 * t));
    expect(r.acquired).toBe(true);
    expect(r.reachS!).toBeCloseTo(58.5 / 100, 1);
    expect(r.settleS).toBe(r.reachS);
    expect(r.acquireS!).toBeCloseTo(r.settleS! + DWELL_S, 1);
    expect(r.overshootDeg).toBe(0);
    expect(r.overshootPct).toBe(0);
    expect(r.reversals).toBe(0);
    expect(r.distance).toBe(60);
    expect(r.trace.length).toBeGreaterThan(10);
    expect(r.trace[r.trace.length - 1]![1]).toBeCloseTo(60, 6);
  });

  it('past the ring and back: the overshoot in degrees and as a share of the turn, and one correction', () => {
    // out to 68 at 100 deg/s, then back to 60 at 40 deg/s
    const az = (t: number): number => (t < 0.68 ? 100 * t : Math.max(60, 68 - 40 * (t - 0.68)));
    const r = drive(new FlickMeter(trial([60, 0]), 1.5), az);
    expect(r.acquired).toBe(true);
    expect(r.overshootDeg).toBeCloseTo(8, 0);
    expect(r.overshootPct).toBeCloseTo(8 / 60, 2);
    expect(r.reversals).toBe(1);
    expect(r.settleS!).toBeGreaterThan(r.reachS!);         // through the ring first, settled on the way back
  });

  it('leaving the ring before the dwell is over starts the dwell again', () => {
    // onto the ring at 0.6 s, off it 0.1 s later for 0.2 s, back on to stay
    const az = (t: number): number => (t < 0.6 ? 100 * t : t < 0.7 ? 60 : t < 0.9 ? 63 : 60);
    const r = drive(new FlickMeter(trial([60, 0]), 1.5), az);
    expect(r.reachS!).toBeLessThan(0.62);
    expect(r.settleS!).toBeGreaterThanOrEqual(0.9 - 1e-9);
    expect(r.acquireS!).toBeCloseTo(r.settleS! + DWELL_S, 1);
  });

  it('never reached: a miss at the timeout', () => {
    const r = drive(new FlickMeter(trial([60, 0]), 1.5), (t) => Math.min(30, 100 * t));
    expect(r.acquired).toBe(false);
    expect(r.acquireS).toBeNull();
    expect(r.reachS).toBeNull();
    expect(r.trace[r.trace.length - 1]![0]).toBeCloseTo(FLICK_TIMEOUT_S, 1);
  });

  it('the start: when the view moved, and how long after the thumb did', () => {
    // the thumb moves at 0.1 s; the view starts at 0.25 s
    const r = drive(new FlickMeter(trial([30, 0]), 1.5), (t) => (t < 0.25 ? 0 : Math.min(30, 80 * (t - 0.25))), (t) => (t < 0.1 ? 0 : 1));
    expect(r.startDelayS!).toBeCloseTo(0.25, 1);
    expect(r.stickLagS!).toBeCloseTo(0.15, 1);
  });

  it('a stick already pushed when the ring shows has no lag to read, nor does a mouse', () => {
    const pushed = drive(new FlickMeter(trial([30, 0]), 1.5), (t) => Math.min(30, 80 * t), () => 1);
    expect(pushed.stickLagS).toBeNull();
    expect(pushed.startDelayS!).toBeLessThan(0.05);
    const mouse = drive(new FlickMeter(trial([30, 0]), 1.5), (t) => Math.min(30, 80 * t));
    expect(mouse.stickLagS).toBeNull();
    expect(mouse.fullPushShare).toBeNull();
  });

  it('the share of the flick the thumb spent at the rim', () => {
    // 0.5 s at the rim, then 0.5 s a light push, then held still on the ring
    const az = (t: number): number => Math.min(60, t < 0.5 ? 100 * t : 50 + 20 * (t - 0.5));
    const r = drive(new FlickMeter(trial([60, 0]), 1.5), az, (t) => (t < 0.5 ? 1 : t < 1 ? 0.4 : 0));
    expect(r.acquired).toBe(true);
    expect(r.fullPushShare!).toBeCloseTo(0.5 / r.acquireS!, 1);
  });

  it('progress is along the flick: a left flick or a diagonal one reads the same way', () => {
    const left = drive(new FlickMeter(trial([-30, 0]), 1.5), (t) => -Math.min(30, 80 * t));
    expect(left.acquired).toBe(true);
    expect(left.overshootDeg).toBe(0);
    const m = new FlickMeter(trial([30, 40], [0, 0]), 1.5);
    let t = 0;
    m.step(0, [0, 0], null);
    while (!m.done()) { t += DT; const k = Math.min(1, t / 0.5); m.step(DT, [30 * k, 40 * k], null); }
    expect(m.result().acquired).toBe(true);
    expect(m.result().trace[m.result().trace.length - 1]![1]).toBeCloseTo(50, 6);
  });
});

describe('a run of flicks', () => {
  it('averages the time to each ring, a miss counted at the timeout, by band too', () => {
    const results: FlickResult[] = flickTrials().map((tr, i) => ({
      index: i, distance: tr.distance, band: tr.band, acquired: i !== 0, reachS: i === 0 ? null : 0.5, settleS: i === 0 ? null : 0.5,
      acquireS: i === 0 ? null : 0.8, overshootDeg: tr.band === 'small' ? 4 : 0, overshootPct: tr.band === 'small' ? 0.4 : 0,
      reversals: tr.band === 'small' ? 2 : 0, startDelayS: 0.2, stickLagS: i % 2 ? 0.1 : null, fullPushShare: tr.band === 'large' ? 0.6 : 0.1, trace: [],
    }));
    const s = summarizeFlicks(results);
    expect(s.trials).toBe(16);
    expect(s.acquired).toBe(15);
    expect(s.meanAcquireS).toBeCloseTo((15 * 0.8 + FLICK_TIMEOUT_S) / 16, 9);
    expect(s.bands.small.n).toBe(5);
    expect(s.bands.small.meanOvershootPct).toBeCloseTo(0.4, 9);
    expect(s.bands.small.meanReversals).toBeCloseTo(2, 9);
    expect(s.bands.large.fullPushShare!).toBeCloseTo(0.6, 9);
    expect(s.bands.medium.meanOvershootPct).toBe(0);
    expect(s.meanStartDelayS!).toBeCloseTo(0.2, 9);
    expect(s.meanStickLagS!).toBeCloseTo(0.1, 9);
  });

  it('with no stick read, the stick\'s numbers are none', () => {
    const s = summarizeFlicks([{
      index: 0, distance: 10, band: 'small', acquired: true, reachS: 0.2, settleS: 0.2, acquireS: 0.5, overshootDeg: 0, overshootPct: 0,
      reversals: 0, startDelayS: 0.1, stickLagS: null, fullPushShare: null, trace: [],
    }]);
    expect(s.meanStickLagS).toBeNull();
    expect(s.bands.small.fullPushShare).toBeNull();
    expect(s.bands.large.n).toBe(0);
    expect(s.bands.large.meanAcquireS).toBeNull();
  });
});

describe('tracking', () => {
  const run = (aimAt: (t: number) => Vec2): ReturnType<TrackMeter['result']> => {
    const m = new TrackMeter(25, 1.5);
    let t = 0;
    m.step(0, aimAt(0), null);
    while (!m.done()) { t += DT; m.step(DT, aimAt(t), null); }
    return m.result();
  };

  it('the ring moves on the drill\'s path, and the run lasts the path', () => {
    const m = new TrackMeter(25, 1.5);
    expect(m.target()).toEqual([0, 0]);
    let t = 0;
    while (t < 3) { t += DT; m.step(DT, [0, 0], null); }
    expect(m.target()[0]).toBeCloseTo(trackPoint(t, 25)[0], 6);
    expect(m.elapsed()).toBeCloseTo(t, 9);
    const r = run((t) => trackPoint(t, 25));
    expect(r.seconds).toBeCloseTo(TRACK_SECONDS - TRACK_HOLD_S, 1);
  });

  it('on the ring the whole way: all on target, no error, no lead', () => {
    const r = run((t) => trackPoint(t, 25));
    expect(r.onTargetShare).toBeCloseTo(1, 6);
    expect(r.meanErrorDeg).toBeCloseTo(0, 6);
    expect(r.leadDeg).toBeCloseTo(0, 6);
  });

  it('trailing the ring by 4 deg: never on a 1.5 deg ring, 4 deg behind', () => {
    const r = run((t) => { const p = trackPoint(t, 25); return [p[0] - Math.sign(trackVelocity(t, 25)[0]) * 4, p[1]]; });
    expect(r.onTargetShare).toBeLessThan(0.01);               // the last frame: the path has stopped, the aimer on it
    expect(r.leadDeg).toBeCloseTo(-4, 0);
    expect(r.meanErrorDeg).toBeGreaterThan(3);
  });
});
