import { describe, expect, it } from 'vitest';
import { lookStickOf, RIGHT_STICK, type StickConfig } from '../../src/look';
import {
  comparisonSettings, LAB_SETTING_ORDER, LAB_SETTINGS, presetOfStick, resolveSetting, sameStick, stickFacts, stickOfSetting,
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
