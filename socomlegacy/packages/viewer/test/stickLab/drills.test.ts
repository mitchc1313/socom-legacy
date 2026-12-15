import { describe, expect, it } from 'vitest';
import {
  bandOf, FLICK_TARGETS, flickTrials, TARGET_RADIUS_DEG, TRACK_HOLD_S, TRACK_SECONDS, TRACK_SPEED_DEG, trackPoint, trackVelocity,
} from '../../src/stickLab/drills';

/** The stick lab's fixed drills (STICK_LAB_ADAPTATION): the same flicks and the same path on every run, so settings compare fairly. */

describe('the flicks', () => {
  const trials = flickTrials();

  it('are sixteen, from where the drill starts, each from the ring before', () => {
    expect(trials).toHaveLength(16);
    expect(FLICK_TARGETS).toHaveLength(16);
    expect(trials[0]!.from).toEqual([0, 0]);
    for (let i = 1; i < trials.length; i++) expect(trials[i]!.from).toEqual(trials[i - 1]!.to);
    expect(trials.map((t) => t.index)).toEqual([...Array(16).keys()]);
  });

  it('cover small, medium and large turns, both ways, with some up and down', () => {
    const count = (band: string) => trials.filter((t) => t.band === band).length;
    expect(count('small')).toBe(5);
    expect(count('medium')).toBe(5);
    expect(count('large')).toBe(6);
    for (const band of ['small', 'medium', 'large']) {
      const dx = trials.filter((t) => t.band === band).map((t) => t.to[0] - t.from[0]);
      expect(dx.some((d) => d > 0), band).toBe(true);
      expect(dx.some((d) => d < 0), band).toBe(true);
    }
    expect(trials.some((t) => t.to[1] !== t.from[1])).toBe(true);
    expect(Math.max(...trials.map((t) => t.distance))).toBeCloseTo(90, 6);
    expect(Math.min(...trials.map((t) => t.distance))).toBeCloseTo(8, 6);
    for (const t of trials) expect(t.distance).toBeCloseTo(Math.hypot(t.to[0] - t.from[0], t.to[1] - t.from[1]), 9);
  });

  it('stay inside the prone pitch limits from a level start', () => {
    for (const [, el] of FLICK_TARGETS) expect(Math.abs(el)).toBeLessThanOrEqual(8);
  });

  it('bands: under 20 deg small, under 45 medium, the rest large', () => {
    expect(bandOf(19.9)).toBe('small');
    expect(bandOf(20)).toBe('medium');
    expect(bandOf(44.9)).toBe('medium');
    expect(bandOf(45)).toBe('large');
  });

  it('target sizes are angles: large 3, medium 1.5, small 0.75 deg', () => {
    expect(TARGET_RADIUS_DEG).toEqual({ large: 3, medium: 1.5, small: 0.75 });
  });
});

describe('the tracking path', () => {
  it('holds still first, then moves at the chosen speed, turning back on a fixed schedule', () => {
    const v = TRACK_SPEED_DEG.medium;
    expect(TRACK_SPEED_DEG).toEqual({ slow: 15, medium: 25, fast: 40 });
    expect(trackPoint(0, v)).toEqual([0, 0]);
    expect(trackPoint(TRACK_HOLD_S - 0.01, v)).toEqual([0, 0]);
    expect(trackVelocity(0.5, v)).toEqual([0, 0]);
    const a = trackPoint(TRACK_HOLD_S + 0.5, v), b = trackPoint(TRACK_HOLD_S + 0.6, v);
    expect((b[0] - a[0]) / 0.1).toBeCloseTo(v, 6);
    expect(trackVelocity(TRACK_HOLD_S + 0.55, v)[0]).toBe(v);
    let turns = 0, last = 0;
    for (let t = TRACK_HOLD_S + 0.005; t < TRACK_SECONDS; t += 0.01) {
      const s = Math.sign(trackVelocity(t, v)[0]);
      if (last !== 0 && s !== last) turns++;
      last = s;
    }
    expect(turns).toBe(7);
  });

  it('stays within 1.2 s of travel either side and ends where it began, the same on every run', () => {
    const v = TRACK_SPEED_DEG.fast;
    let most = 0;
    for (let t = 0; t <= TRACK_SECONDS; t += 0.01) most = Math.max(most, Math.abs(trackPoint(t, v)[0]));
    expect(most).toBeLessThanOrEqual(1.2 * v + 1e-9);
    expect(trackPoint(TRACK_SECONDS, v)[0]).toBeCloseTo(0, 6);
    expect(TRACK_SECONDS).toBeCloseTo(TRACK_HOLD_S + 11.2, 9);
    expect(trackPoint(5.3, v)).toEqual(trackPoint(5.3, v));
  });

  it('bobs up and down a little while it moves', () => {
    const els: number[] = [];
    for (let t = TRACK_HOLD_S; t <= TRACK_SECONDS; t += 0.05) els.push(trackPoint(t, 25)[1]);
    expect(Math.max(...els)).toBeCloseTo(3, 1);
    expect(Math.min(...els)).toBeCloseTo(-3, 1);
  });
});
