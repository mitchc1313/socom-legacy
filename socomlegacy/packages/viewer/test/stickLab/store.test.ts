import { describe, expect, it } from 'vitest';
import { lookStickOf, RIGHT_STICK } from '../../src/look';
import type { LabResult } from '../../src/stickLab/advice';
import {
  clearResults, DEFAULT_LAB_CHOICES, keepResults, keepSweep, LAB_RUN_ORDER, readLabChoices, readResults, readSweep, resultsKey,
  STICK_LAB_RESULTS_KEY, STICK_LAB_SETTINGS_KEY, STICK_LAB_SWEEPS_KEY, writeLabChoices, type SweepRecord,
} from '../../src/stickLab/store';

/** What the stick lab keeps on the device (the page's settings): its choices and each setting's latest numbers. */

const memory = () => {
  const m = new Map<string, string>();
  return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, m };
};

describe('the kept choices', () => {
  it('read none or junk as the defaults, field by field', () => {
    const s = memory();
    expect(readLabChoices(s)).toEqual(DEFAULT_LAB_CHOICES);
    expect(DEFAULT_LAB_CHOICES).toEqual({ run: 'compare', setting: 'yours', size: 'medium', speed: 'medium' });
    s.set(STICK_LAB_SETTINGS_KEY, '{oops');
    expect(readLabChoices(s)).toEqual(DEFAULT_LAB_CHOICES);
    s.set(STICK_LAB_SETTINGS_KEY, JSON.stringify({ run: 'track', setting: 'seal', size: 'huge', speed: 'fast' }));
    expect(readLabChoices(s)).toEqual({ run: 'track', setting: 'seal', size: 'medium', speed: 'fast' });
  });

  it('round-trip', () => {
    const s = memory();
    writeLabChoices(s, { run: 'flick', setting: 'sailor', size: 'small', speed: 'slow' });
    expect(readLabChoices(s)).toEqual({ run: 'flick', setting: 'sailor', size: 'small', speed: 'slow' });
  });
});

describe('the kept results', () => {
  const res = (setting: LabResult['setting'], o: Partial<LabResult> = {}): LabResult => ({
    setting, stick: RIGHT_STICK, at: 1,
    flick: { trials: 16, acquired: 16, meanAcquireS: 0.9, meanStartDelayS: 0.2, meanStickLagS: 0.1, bands: {
      small: { n: 5, meanAcquireS: 0.5, meanOvershootPct: 0.1, meanReversals: 0.4, fullPushShare: 0 },
      medium: { n: 5, meanAcquireS: 0.8, meanOvershootPct: 0.1, meanReversals: 0.4, fullPushShare: 0.2 },
      large: { n: 6, meanAcquireS: 1.2, meanOvershootPct: 0.1, meanReversals: 0.4, fullPushShare: 0.5 } } },
    track: null, ...o,
  });

  it('are kept per target size and tracking speed, the latest of each setting', () => {
    const s = memory();
    expect(resultsKey('medium', 'fast')).toBe('medium/fast');
    expect(readResults(s, 'medium', 'medium')).toEqual([]);
    keepResults(s, 'medium', 'medium', [res('recruit'), res('seal')]);
    expect(readResults(s, 'medium', 'medium').map((r) => r.setting)).toEqual(['recruit', 'seal']);
    expect(readResults(s, 'small', 'medium')).toEqual([]);
    keepResults(s, 'medium', 'medium', [res('seal', { at: 2 })]);
    expect(readResults(s, 'medium', 'medium').find((r) => r.setting === 'seal')!.at).toBe(2);
  });

  it('a run of one drill keeps the setting\'s other drill', () => {
    const s = memory();
    const track = { seconds: 11.2, onTargetShare: 0.6, meanErrorDeg: 1.2, leadDeg: -0.4 };
    keepResults(s, 'medium', 'medium', [res('sailor')]);
    keepResults(s, 'medium', 'medium', [res('sailor', { flick: null, track, at: 3 })]);
    const r = readResults(s, 'medium', 'medium')[0]!;
    expect(r.flick?.meanAcquireS).toBe(0.9);
    expect(r.track).toEqual(track);
    expect(r.at).toBe(3);
  });

  it('come back in the settings\' order; junk and unknown settings are dropped', () => {
    const s = memory();
    keepResults(s, 'medium', 'medium', [res('yours'), res('recruit')]);
    expect(readResults(s, 'medium', 'medium').map((r) => r.setting)).toEqual(['recruit', 'yours']);
    s.set(STICK_LAB_RESULTS_KEY, JSON.stringify({ 'medium/medium': { bogus: res('recruit'), seal: { setting: 'seal' }, recruit: res('recruit') } }));
    expect(readResults(s, 'medium', 'medium').map((r) => r.setting)).toEqual(['recruit']);
    s.set(STICK_LAB_RESULTS_KEY, '[1,2]');
    expect(readResults(s, 'medium', 'medium')).toEqual([]);
  });
});

describe('the runs', () => {
  it('a one-setting check and a dead-zone sweep beside the comparison and the single drills', () => {
    expect(LAB_RUN_ORDER).toEqual(['compare', 'check', 'sweep', 'flick', 'track']);
    const s = memory();
    for (const run of ['check', 'sweep'] as const) {
      s.set(STICK_LAB_SETTINGS_KEY, JSON.stringify({ run }));
      expect(readLabChoices(s).run).toBe(run);
    }
  });
});

describe('the kept sweep', () => {
  const seal = lookStickOf(2, null);
  const row = (deadZone: number): LabResult => ({
    setting: 'seal', stick: { ...seal, deadZone }, at: 5, flick: null,
    track: { seconds: 11.2, onTargetShare: 0.5, meanErrorDeg: 1, leadDeg: -0.2 },
  });
  const record = (): SweepRecord => ({ base: 'seal', baseStick: seal, floor: 0.05, results: [row(0.16), row(0.12)], at: 9 });

  it('round-trips, per ring size and tracking speed', () => {
    const s = memory();
    expect(readSweep(s, 'medium', 'medium')).toBeNull();
    keepSweep(s, 'medium', 'medium', record());
    expect(readSweep(s, 'medium', 'medium')).toEqual(record());
    expect(readSweep(s, 'small', 'medium')).toBeNull();
  });

  it('a row that is junk is dropped; a record without its base is none', () => {
    const s = memory();
    s.set(STICK_LAB_SWEEPS_KEY, JSON.stringify({ [resultsKey('medium', 'medium')]: { ...record(), results: [row(0.16), { setting: 'seal' }, 7] } }));
    expect(readSweep(s, 'medium', 'medium')!.results).toEqual([row(0.16)]);
    s.set(STICK_LAB_SWEEPS_KEY, JSON.stringify({ [resultsKey('medium', 'medium')]: { ...record(), base: 'nobody' } }));
    expect(readSweep(s, 'medium', 'medium')).toBeNull();
    s.set(STICK_LAB_SWEEPS_KEY, '{oops');
    expect(readSweep(s, 'medium', 'medium')).toBeNull();
  });

  it('Clear results forgets the sweep of that ring size and speed too', () => {
    const s = memory();
    keepSweep(s, 'medium', 'medium', record());
    keepSweep(s, 'small', 'fast', record());
    clearResults(s, 'medium', 'medium');
    expect(readSweep(s, 'medium', 'medium')).toBeNull();
    expect(readSweep(s, 'small', 'fast')).not.toBeNull();
  });
});
