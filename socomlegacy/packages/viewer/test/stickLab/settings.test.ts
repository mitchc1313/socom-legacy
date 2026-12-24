import { describe, expect, it } from 'vitest';
import { lookStickOf, RIGHT_STICK, type StickConfig } from '../../src/look';
import {
  comparisonSettings, deadZoneOfSlider, LAB_SETTING_ORDER, LAB_SETTINGS, presetOfStick, resolveSetting, sameStick, sliderOfDeadZone,
  stickFacts, stickOfSetting, SWEEP_SLIDERS, sweepSticks,
} from '../../src/stickLab/settings';

/**
 * The stick lab's settings under test (STICK_LAB_ADAPTATION, a browser addition): only the game's own three stick presets
 * (CONTROLLER OPTIONS, `lookStickOf`) and the player's own stick as stored -- the lab invents no curve, speed or zone.
 */

const custom: StickConfig = { deadZone: 0.1, gain: 0.9, exponent: 3, ramp: 0.4 };

describe('the settings under test', () => {
  it('are the three presets as CONTROLLER OPTIONS applies them, and the player\'s own', () => {
    expect(LAB_SETTING_ORDER).toEqual(['recruit', 'sailor', 'seal', 'yours']);
    expect(LAB_SETTINGS.recruit.preset).toBe(0);
    expect(LAB_SETTINGS.sailor.preset).toBe(1);
    expect(LAB_SETTINGS.seal.preset).toBe(2);
    expect(LAB_SETTINGS.yours.preset).toBeNull();
    expect(stickOfSetting('recruit', custom)).toEqual(lookStickOf(0, null));
    expect(stickOfSetting('recruit', custom)).toEqual(RIGHT_STICK);
    expect(stickOfSetting('sailor', custom)).toEqual(lookStickOf(1, null));
    expect(stickOfSetting('seal', custom)).toEqual(lookStickOf(2, null));
    expect(stickOfSetting('yours', custom)).toEqual(custom);
  });

  it('names the preset a stick is, or none (CUSTOM)', () => {
    expect(presetOfStick(RIGHT_STICK)).toBe('recruit');
    expect(presetOfStick(lookStickOf(1, null))).toBe('sailor');
    expect(presetOfStick(lookStickOf(2, null))).toBe('seal');
    expect(presetOfStick(custom)).toBeNull();
    expect(sameStick(RIGHT_STICK, { ...RIGHT_STICK })).toBe(true);
    expect(sameStick(RIGHT_STICK, { ...RIGHT_STICK, ramp: 0.5 })).toBe(false);
  });

  it('a run on "yours" is counted as the preset it is, so a preset never has two rows', () => {
    expect(resolveSetting('yours', lookStickOf(1, null))).toBe('sailor');
    expect(resolveSetting('yours', custom)).toBe('yours');
    expect(resolveSetting('seal', custom)).toBe('seal');
  });

  it('a comparison runs the three presets, and the player\'s own only when it is none of them', () => {
    expect(comparisonSettings(RIGHT_STICK)).toEqual(['recruit', 'sailor', 'seal']);
    expect(comparisonSettings(lookStickOf(2, null))).toEqual(['recruit', 'sailor', 'seal']);
    expect(comparisonSettings(custom)).toEqual(['recruit', 'sailor', 'seal', 'yours']);
  });
});

describe('what a setting does to the look stick', () => {
  it('RECRUIT: a 30% dead zone, 128 deg/s at full push, 8 deg/s at half, 0.42 s to wind up', () => {
    const f = stickFacts(RIGHT_STICK);
    expect(f.deadZone).toBeCloseTo(0.3, 6);
    expect(f.topTurnDeg).toBeCloseTo(128.1, 1);
    expect(f.halfPushTurnDeg).toBeCloseTo(8.45, 2);
    expect(f.windUpS).toBeCloseTo(0.4185, 3);
  });

  it('SAILOR and SEAL: a smaller dead zone, a faster top turn and a quicker wind-up, SEAL the fastest', () => {
    const r = stickFacts(RIGHT_STICK), sa = stickFacts(lookStickOf(1, null)), se = stickFacts(lookStickOf(2, null));
    expect(sa.deadZone).toBeCloseTo(0.16, 3);
    expect(se.deadZone).toBeCloseTo(0.16, 3);
    expect(sa.topTurnDeg).toBeCloseTo(161.6, 0);
    expect(se.topTurnDeg).toBeCloseTo(197.1, 0);
    expect(r.topTurnDeg).toBeLessThan(sa.topTurnDeg);
    expect(sa.topTurnDeg).toBeLessThan(se.topTurnDeg);
    expect(sa.windUpS).toBeLessThan(r.windUpS);
    expect(se.halfPushTurnDeg).toBeGreaterThan(sa.halfPushTurnDeg);
    expect(sa.halfPushTurnDeg).toBeGreaterThan(r.halfPushTurnDeg);
  });
});

describe('the game\'s own DEAD ZONE slider (CUSTOM)', () => {
  it('a slider position (0..100 %, the options\' 2 % step) gives the dead zone its watcher writes: 1 % to 50 %', () => {
    expect(deadZoneOfSlider(0)).toBeCloseTo(0.01, 6);
    expect(deadZoneOfSlider(30)).toBeCloseTo(0.16, 6);
    expect(deadZoneOfSlider(58)).toBeCloseTo(0.3, 6);
    expect(deadZoneOfSlider(100)).toBeCloseTo(0.5, 6);
  });

  it('a dead zone back to its slider position, on the 2 % step; every position round-trips but the top', () => {
    expect(sliderOfDeadZone(RIGHT_STICK.deadZone)).toBe(58);
    expect(sliderOfDeadZone(lookStickOf(2, null).deadZone)).toBe(30);
    for (let p = 0; p <= 98; p += 2) expect(sliderOfDeadZone(deadZoneOfSlider(p))).toBe(p);
    // the watcher clamps the sum at 1 before halving: 98 % and 100 % write the same 50 %
    expect(deadZoneOfSlider(100)).toBe(deadZoneOfSlider(98));
  });
});

describe('the dead-zone sweep (the lab\'s ladder, each rung a position of the game\'s own slider)', () => {
  const seal = lookStickOf(2, null);
  const percents = (dz: readonly { stick: StickConfig }[]) => dz.map((e) => Math.round(e.stick.deadZone * 100));

  it('the ladder: positions the game\'s slider can take', () => {
    expect(SWEEP_SLIDERS.length).toBeGreaterThan(2);
    for (const p of SWEEP_SLIDERS) { expect(p % 2).toBe(0); expect(p).toBeGreaterThanOrEqual(0); expect(p).toBeLessThanOrEqual(100); }
  });

  it('the setting\'s own dead zone and each rung at or above the drift guard, largest first; the speed and wind-up kept', () => {
    const s = sweepSticks(seal, 0.05);
    expect(percents(s)).toEqual([16, 12, 8, 5]);
    expect(s.map((e) => e.own)).toEqual([true, false, false, false]);
    expect(s.map((e) => e.slider)).toEqual([30, 22, 14, 8]);
    expect(s[0]!.stick).toBe(seal);
    for (const e of s) expect({ ...e.stick, deadZone: 0 }).toEqual({ ...seal, deadZone: 0 });
  });

  it('RECRUIT\'s 30 % with the whole ladder under it; with no guard, the lowest rung too', () => {
    expect(percents(sweepSticks(RIGHT_STICK, 0))).toEqual([30, 16, 12, 8, 5, 3]);
  });

  it('a CUSTOM dead zone takes its place among the rungs', () => {
    const c = { ...seal, deadZone: deadZoneOfSlider(10) };
    expect(sweepSticks(c, 0.05).map((e) => [Math.round(e.stick.deadZone * 100), e.own])).toEqual([[16, false], [12, false], [8, false], [6, true], [5, false]]);
  });

  it('a guard above every rung leaves the setting alone', () => {
    expect(sweepSticks(seal, 0.2).map((e) => e.own)).toEqual([true]);
  });
});
