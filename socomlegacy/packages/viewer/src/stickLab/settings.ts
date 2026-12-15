/**
 * The stick lab's settings under test (STICK_LAB_ADAPTATION, `./mode`): the game's own three look-stick presets as
 * CONTROLLER OPTIONS applies them (`../look` `lookStickOf`, `FUN_002da6c0`'s RECRUIT, SAILOR and SEAL through the
 * options' sliders, OT.R72) and the player's own stick as stored. The lab invents no curve, speed or dead zone: every
 * setting it puts on the stick is one the player could choose in CONTROLLER OPTIONS.
 */
import { SEAL_TUNING } from '@s2u/scene';
import { LOOK_GAIN, lookStickOf, maxYawRateOf, rampPerSecondOf, stickCurve, type StickConfig } from '../look';

export type LabSettingId = 'recruit' | 'sailor' | 'seal' | 'yours';

export const LAB_SETTING_ORDER: readonly LabSettingId[] = ['recruit', 'sailor', 'seal', 'yours'];

/** Each setting's name and its `stick_preset` value (null: the player's own, a CUSTOM stick). */
export const LAB_SETTINGS: Readonly<Record<LabSettingId, { name: string; preset: number | null }>> = {
  recruit: { name: 'RECRUIT', preset: 0 },
  sailor: { name: 'SAILOR', preset: 1 },
  seal: { name: 'SEAL', preset: 2 },
  yours: { name: 'CUSTOM (yours)', preset: null },
};

/** The look stick a setting puts on: a preset as CONTROLLER OPTIONS gives it, or the player's own. */
export function stickOfSetting(id: LabSettingId, yours: StickConfig): StickConfig {
  const preset = LAB_SETTINGS[id].preset;
  return preset === null ? yours : lookStickOf(preset, null);
}

export function sameStick(a: StickConfig, b: StickConfig): boolean {
  return a.deadZone === b.deadZone && a.gain === b.gain && a.exponent === b.exponent && a.ramp === b.ramp;
}

/** The preset a stick is, or null (a CUSTOM stick). */
export function presetOfStick(stick: StickConfig): Exclude<LabSettingId, 'yours'> | null {
  for (const id of ['recruit', 'sailor', 'seal'] as const) if (sameStick(stick, stickOfSetting(id, stick))) return id;
  return null;
}

/** A run on "yours" counts as the preset the player's stick is, so no preset has two rows. */
export function resolveSetting(id: LabSettingId, yours: StickConfig): LabSettingId {
  return id === 'yours' ? presetOfStick(yours) ?? 'yours' : id;
}

/** The settings a comparison runs: the three presets, and the player's own when it is none of them. */
export function comparisonSettings(yours: StickConfig): LabSettingId[] {
  return presetOfStick(yours) === null ? ['recruit', 'sailor', 'seal', 'yours'] : ['recruit', 'sailor', 'seal'];
}

/** What a setting does to the look stick, read off the game's own look law (`../look`). */
export interface StickFacts {
  /** The per-axis dead zone, 0..1 of the stick's travel (`+0x2b0`). */
  deadZone: number;
  /** The turn at full push, deg/s (`turn_maxrate` x gain x 1.72). */
  topTurnDeg: number;
  /** The turn at half push straight left or right, deg/s, once the ramp has caught up. */
  halfPushTurnDeg: number;
  /** A flick from rest to full push: seconds until the ramp lets the full turn through (`FUN_002da930`'s ramp). */
  windUpS: number;
}

const DEG = 180 / Math.PI;

export function stickFacts(stick: StickConfig): StickFacts {
  const [half] = stickCurve(0.5, 0, stick);
  return {
    deadZone: stick.deadZone,
    topTurnDeg: maxYawRateOf(stick) * DEG,
    halfPushTurnDeg: Math.abs(half) * LOOK_GAIN * SEAL_TUNING.turnMaxRate * DEG,
    windUpS: stick.gain / rampPerSecondOf(stick),
  };
}

/** The turn a push asks for (x right, -1..1), deg/s, before the ramp: the stick check's readout. */
export function turnOfPush(x: number, y: number, stick: StickConfig): number {
  const [cx] = stickCurve(x, y, stick);
  return Math.abs(cx) * LOOK_GAIN * SEAL_TUNING.turnMaxRate * DEG;
}
