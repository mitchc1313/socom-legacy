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

export type LabRun = 'compare' | 'flick' | 'track';
export const LAB_RUN_ORDER: readonly LabRun[] = ['compare', 'flick', 'track'];
export const LAB_RUN_NAMES: Readonly<Record<LabRun, string>> = {
  compare: 'Compare the presets (flicks and tracking on each)',
  flick: 'Flicks only',
  track: 'Tracking only',
};

export interface LabChoices {
  run: LabRun;
  /** The setting a single drill runs on. */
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

/** Forget the results for a ring size and tracking speed. */
export function clearResults(store: Store, size: TargetSize, speed: TrackSpeed): void {
  const all = readAll(store);
  delete all[resultsKey(size, speed)];
  store.set(STICK_LAB_RESULTS_KEY, JSON.stringify(all));
}
