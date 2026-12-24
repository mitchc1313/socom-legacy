/**
 * What the stick lab keeps on the device (STICK_LAB_ADAPTATION), through the page's settings (`../pageStore`): the
 * panel's choices, and each setting's latest numbers per ring size and tracking speed -- so a comparison can be built up
 * over several visits. Anything unreadable is dropped, field by field.
 */
import type { StickConfig } from '../look';
import type { LabResult } from './advice';
import { TARGET_SIZE_ORDER, TRACK_SPEED_ORDER, type TargetSize, type TrackSpeed } from './drills';
import type { FlickSummary, TrackResult } from './measure';
import { LAB_SETTING_ORDER, type LabSettingId } from './settings';

export const STICK_LAB_SETTINGS_KEY = 's2u.stickLab.settings';
export const STICK_LAB_RESULTS_KEY = 's2u.stickLab.results';
/** The latest dead-zone sweep per ring size and tracking speed. */
export const STICK_LAB_SWEEPS_KEY = 's2u.stickLab.sweeps';

/**
 * A run: the comparison (each preset, and the player's own when it is none), a check of one setting (both drills), a
 * dead-zone sweep (one setting's speed and wind-up at several of the DEAD ZONE slider's positions), or one drill.
 */
export type LabRun = 'compare' | 'check' | 'sweep' | 'flick' | 'track';
export const LAB_RUN_ORDER: readonly LabRun[] = ['compare', 'check', 'sweep', 'flick', 'track'];
export const LAB_RUN_NAMES: Readonly<Record<LabRun, string>> = {
  compare: 'Compare the presets (flicks and tracking on each)',
  check: 'Check one setting (flicks and tracking)',
  sweep: 'Dead-zone sweep (one setting at several dead zones)',
  flick: 'Flicks only (one setting)',
  track: 'Tracking only (one setting)',
};

export interface LabChoices {
  run: LabRun;
  /** The setting a check, a sweep or a single drill runs on. */
  setting: LabSettingId;
  size: TargetSize;
  speed: TrackSpeed;
}

export const DEFAULT_LAB_CHOICES: Readonly<LabChoices> = { run: 'compare', setting: 'yours', size: 'medium', speed: 'medium' };

interface Store { get(key: string): string | null; set(key: string, value: string): unknown }

const parse = (raw: string | null): unknown => { try { return JSON.parse(raw ?? 'null'); } catch { return null; } };
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? v as T : d);

export function readLabChoices(store: Pick<Store, 'get'>): LabChoices {
  const raw = parse(store.get(STICK_LAB_SETTINGS_KEY));
  const o = isObject(raw) ? raw : {};
  return {
    run: oneOf(o.run, LAB_RUN_ORDER, DEFAULT_LAB_CHOICES.run),
    setting: oneOf(o.setting, LAB_SETTING_ORDER, DEFAULT_LAB_CHOICES.setting),
    size: oneOf(o.size, TARGET_SIZE_ORDER, DEFAULT_LAB_CHOICES.size),
    speed: oneOf(o.speed, TRACK_SPEED_ORDER, DEFAULT_LAB_CHOICES.speed),
  };
}

export function writeLabChoices(store: Pick<Store, 'set'>, c: LabChoices): void {
  store.set(STICK_LAB_SETTINGS_KEY, JSON.stringify(c));
}

export const resultsKey = (size: TargetSize, speed: TrackSpeed): string => `${size}/${speed}`;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v: unknown): boolean => v === null || num(v);

function isStick(v: unknown): v is StickConfig {
  return isObject(v) && num(v.deadZone) && num(v.gain) && num(v.exponent) && num(v.ramp);
}
function isFlick(v: unknown): v is FlickSummary {
  if (!isObject(v) || !num(v.trials) || !num(v.acquired) || !numOrNull(v.meanAcquireS) || !numOrNull(v.meanStartDelayS)
    || !numOrNull(v.meanStickLagS) || !isObject(v.bands)) return false;
  const bands = v.bands;
  return (['small', 'medium', 'large'] as const).every((b) => {
    const s = bands[b];
    return isObject(s) && num(s.n) && numOrNull(s.meanAcquireS) && numOrNull(s.meanOvershootPct) && numOrNull(s.meanReversals) && numOrNull(s.fullPushShare);
  });
}
function isTrack(v: unknown): v is TrackResult {
  return isObject(v) && num(v.seconds) && num(v.onTargetShare) && num(v.meanErrorDeg) && num(v.leadDeg);
}
function resultOf(id: LabSettingId, v: unknown): LabResult | null {
  if (!isObject(v) || v.setting !== id || !isStick(v.stick) || !num(v.at)) return null;
  const flick = v.flick === null || v.flick === undefined ? null : isFlick(v.flick) ? v.flick : undefined;
  const track = v.track === null || v.track === undefined ? null : isTrack(v.track) ? v.track : undefined;
  if (flick === undefined || track === undefined || (!flick && !track)) return null;
  return { setting: id, stick: v.stick, flick, track, at: v.at };
}

function readAll(store: Pick<Store, 'get'>): Record<string, unknown> {
  const raw = parse(store.get(STICK_LAB_RESULTS_KEY));
  return isObject(raw) ? raw : {};
}

/** The kept results for a ring size and tracking speed, in the settings' order. */
export function readResults(store: Pick<Store, 'get'>, size: TargetSize, speed: TrackSpeed): LabResult[] {
  const group = readAll(store)[resultsKey(size, speed)];
  if (!isObject(group)) return [];
  return LAB_SETTING_ORDER.map((id) => resultOf(id, group[id])).filter((r): r is LabResult => r !== null);
}

/** A run's results kept over the old: a drill not run keeps the setting's last numbers for it. */
export function keepResults(store: Store, size: TargetSize, speed: TrackSpeed, results: readonly LabResult[]): void {
  const all = readAll(store), key = resultsKey(size, speed);
  const group: Record<string, LabResult> = {};
  for (const r of readResults(store, size, speed)) group[r.setting] = r;
  for (const r of results) {
    const old = group[r.setting];
    group[r.setting] = { ...r, flick: r.flick ?? old?.flick ?? null, track: r.track ?? old?.track ?? null };
  }
  all[key] = group;
  store.set(STICK_LAB_RESULTS_KEY, JSON.stringify(all));
}

/** Forget the results for a ring size and tracking speed: each setting's, and the sweep's. */
export function clearResults(store: Store, size: TargetSize, speed: TrackSpeed): void {
  const all = readAll(store);
  delete all[resultsKey(size, speed)];
  store.set(STICK_LAB_RESULTS_KEY, JSON.stringify(all));
  const sweeps = readSweeps(store);
  if (resultsKey(size, speed) in sweeps) {
    delete sweeps[resultsKey(size, speed)];
    store.set(STICK_LAB_SWEEPS_KEY, JSON.stringify(sweeps));
  }
}

/** A dead-zone sweep: the setting it ran on, that setting's stick, the drift guard it stopped at, a result per dead zone. */
export interface SweepRecord {
  /** The setting whose speed and wind-up were kept: a preset, or the player's own CUSTOM stick. */
  base: LabSettingId;
  baseStick: StickConfig;
  /** The page's drift guard on the look stick when it ran (0..1): no rung under it was tried. */
  floor: number;
  /** Each dead zone's numbers, largest dead zone first; each result's stick is the one it ran on. */
  results: LabResult[];
  at: number;
}

function readSweeps(store: Pick<Store, 'get'>): Record<string, unknown> {
  const raw = parse(store.get(STICK_LAB_SWEEPS_KEY));
  return isObject(raw) ? raw : {};
}

/** The latest sweep for a ring size and tracking speed, its unreadable rows dropped; null if none. */
export function readSweep(store: Pick<Store, 'get'>, size: TargetSize, speed: TrackSpeed): SweepRecord | null {
  const v = readSweeps(store)[resultsKey(size, speed)];
  if (!isObject(v) || !LAB_SETTING_ORDER.includes(v.base as LabSettingId) || !isStick(v.baseStick) || !num(v.floor) || !num(v.at)
    || !Array.isArray(v.results)) return null;
  const base = v.base as LabSettingId;
  const results = v.results.map((r) => resultOf(base, r)).filter((r): r is LabResult => r !== null);
  return { base, baseStick: v.baseStick, floor: v.floor, results, at: v.at };
}

/** A sweep kept in place of the last one for its ring size and tracking speed. */
export function keepSweep(store: Store, size: TargetSize, speed: TrackSpeed, record: SweepRecord): void {
  const all = readSweeps(store);
  all[resultsKey(size, speed)] = record;
  store.set(STICK_LAB_SWEEPS_KEY, JSON.stringify(all));
}
