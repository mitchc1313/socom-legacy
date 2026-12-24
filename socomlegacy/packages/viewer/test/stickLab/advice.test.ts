import { describe, expect, it } from 'vitest';
import { RIGHT_STICK } from '../../src/look';
import { ADVICE, adviceOf, recommend, recommendDeadZone, type LabResult } from '../../src/stickLab/advice';
import type { FlickSummary, TrackResult } from '../../src/stickLab/measure';

/** What the stick lab says about a setting's numbers, and which setting it suggests (the lab's own reading, STICK_LAB_ADAPTATION). */

const band = (o: Partial<FlickSummary['bands']['small']> = {}): FlickSummary['bands']['small'] => ({
  n: 5, meanAcquireS: 0.6, meanOvershootPct: 0.05, meanReversals: 0.2, fullPushShare: 0.1, ...o,
});
const flick = (o: Partial<FlickSummary> = {}, bands: Partial<FlickSummary['bands']> = {}): FlickSummary => ({
  trials: 16, acquired: 16, meanAcquireS: 0.8, meanStartDelayS: 0.2, meanStickLagS: 0.05,
  bands: { small: band(), medium: band(), large: band({ meanAcquireS: 1.0, fullPushShare: 0.3 }), ...bands }, ...o,
});
const track = (o: Partial<TrackResult> = {}): TrackResult => ({ seconds: 11.2, onTargetShare: 0.7, meanErrorDeg: 1, leadDeg: -0.2, ...o });
const kinds = (f: FlickSummary | null, t: TrackResult | null) => adviceOf(f, t, 1.5).map((a) => a.kind);

describe('the advice on one setting', () => {
  it('nothing stands out: says so', () => {
    expect(kinds(flick(), track())).toEqual(['fine']);
  });

  it('the thumb at the rim through slow big turns: too slow', () => {
    const f = flick({}, { large: band({ meanAcquireS: ADVICE.slowLargeAcquireS + 0.1, fullPushShare: ADVICE.slowFullPushShare + 0.1 }) });
    expect(kinds(f, track())).toEqual(['too-slow']);
    expect(adviceOf(f, track(), 1.5)[0]!.text).toMatch(/rim/);
    // at the rim but quick enough: nothing
    expect(kinds(flick({}, { large: band({ meanAcquireS: 0.9, fullPushShare: 0.9 }) }), track())).toEqual(['fine']);
  });

  it('past small rings and back: too fast', () => {
    expect(kinds(flick({}, { small: band({ meanOvershootPct: ADVICE.overshootPct + 0.05 }) }), track())).toEqual(['too-fast']);
    expect(kinds(flick({}, { small: band({ meanReversals: ADVICE.reversals + 0.5 }) }), track())).toEqual(['too-fast']);
  });

  it('a late view after the thumb moved: the dead zone and the wind-up', () => {
    expect(kinds(flick({ meanStickLagS: ADVICE.stickLagS + 0.05 }), track())).toEqual(['slow-start']);
    expect(kinds(flick({ meanStickLagS: null }), track())).toEqual(['fine']);
  });

  it('tracking: behind the ring, or around it without staying on', () => {
    expect(kinds(flick(), track({ onTargetShare: 0.2, leadDeg: -3, meanErrorDeg: 3.5 }))).toEqual(['trailing']);
    expect(kinds(flick(), track({ onTargetShare: 0.2, leadDeg: 0.1, meanErrorDeg: 3.5 }))).toEqual(['wobble']);
  });

  it('only what was run is read', () => {
    expect(kinds(null, track())).toEqual(['fine']);
    expect(kinds(flick(), null)).toEqual(['fine']);
    expect(kinds(null, null)).toEqual([]);
  });
});

describe('the suggestion across settings', () => {
  const result = (setting: LabResult['setting'], f: FlickSummary | null, t: TrackResult | null): LabResult =>
    ({ setting, stick: RIGHT_STICK, flick: f, track: t, at: 0 });

  it('needs two settings to compare', () => {
    expect(recommend([])).toBeNull();
    expect(recommend([result('recruit', flick(), track())])).toBeNull();
  });

  it('the best of the ranks over the flicks\' time and the tracking', () => {
    const r = recommend([
      result('recruit', flick({ meanAcquireS: 1.4 }), track({ onTargetShare: 0.5 })),
      result('sailor', flick({ meanAcquireS: 0.9 }), track({ onTargetShare: 0.7 })),
      result('seal', flick({ meanAcquireS: 0.8 }), track({ onTargetShare: 0.4 })),
    ]);
    expect(r?.best).toBe('sailor');
    expect(r?.fastestFlicks).toBe('seal');
    expect(r?.bestTracking).toBe('sailor');
  });

  it('a tie goes first to the setting the advice warns about less', () => {
    const r = recommend([
      result('sailor', flick({ meanAcquireS: 0.98 }), track({ onTargetShare: 0.58 })),
      result('seal', flick({ meanAcquireS: 0.91 }, { small: band({ meanOvershootPct: 0.46, meanReversals: 1.8 }) }), track({ onTargetShare: 0.44 })),
    ], 1.5);
    expect(r?.best).toBe('sailor');
    expect(r?.why).toMatch(/fewer warnings|nothing stood out/i);
  });

  it('a tie goes to the faster flicks; a setting missing a drill ranks last on it', () => {
    const r = recommend([
      result('recruit', flick({ meanAcquireS: 1.0 }), track({ onTargetShare: 0.8 })),
      result('seal', flick({ meanAcquireS: 0.9 }), track({ onTargetShare: 0.6 })),
    ]);
    expect(r?.best).toBe('seal');
    const s = recommend([result('recruit', flick({ meanAcquireS: 1.0 }), null), result('seal', null, track())]);
    expect(s?.fastestFlicks).toBe('recruit');
    expect(s?.bestTracking).toBe('seal');
  });
});

describe('the dead-zone sweep\'s suggestion', () => {
  const row = (deadZone: number, acquire: number, onTarget: number): LabResult =>
    ({ setting: 'seal', stick: { ...RIGHT_STICK, deadZone }, at: 1, flick: flick({ meanAcquireS: acquire }), track: track({ onTargetShare: onTarget }) });

  it('none with fewer than two dead zones', () => {
    expect(recommendDeadZone([row(0.16, 0.9, 0.5)])).toBeNull();
  });

  it('the dead zone with the best ranks, by the game\'s slider too; smaller ones did no better', () => {
    const r = recommendDeadZone([row(0.16, 0.95, 0.5), row(0.12, 0.85, 0.6), row(0.08, 0.8, 0.65), row(0.05, 0.82, 0.55)]);
    expect(r?.index).toBe(2);
    expect(r?.why).toMatch(/^dead zone 8%: the fastest flicks and the best tracking/);
    expect(r?.why).toMatch(/smaller than 8% did no better/i);
    expect(r?.smallest).toBe(false);
  });

  it('says when the smallest dead zone tried did best', () => {
    const r = recommendDeadZone([row(0.16, 0.95, 0.5), row(0.08, 0.85, 0.6), row(0.05, 0.8, 0.65)]);
    expect(r?.index).toBe(2);
    expect(r?.smallest).toBe(true);
    expect(r?.why).toMatch(/smallest dead zone tried/i);
  });

  it('a split result: the best balance, naming which did each best', () => {
    const r = recommendDeadZone([row(0.16, 0.8, 0.3), row(0.12, 1.1, 0.7), row(0.08, 0.85, 0.6), row(0.05, 0.9, 0.5)]);
    expect(r?.index).toBe(2);
    expect(r?.why).toMatch(/^dead zone 8%: the best balance/);
    expect(r?.why).toMatch(/fastest flicks: dead zone 16%/);
    expect(r?.why).toMatch(/best tracking: dead zone 12%/);
  });
});
