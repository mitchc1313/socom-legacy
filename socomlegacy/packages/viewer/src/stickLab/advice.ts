/**
 * What the stick lab says about a setting's numbers, and which setting it suggests (STICK_LAB_ADAPTATION, a browser
 * addition with no original). The thresholds are the lab's own reading of the numbers, for practice: they suggest one of
 * the game's own presets and change nothing themselves.
 */
import type { StickConfig } from '../look';
import type { FlickSummary, TrackResult } from './measure';
import { LAB_SETTINGS, type LabSettingId } from './settings';

/** One setting's latest numbers. */
export interface LabResult {
  setting: LabSettingId;
  /** The stick it was run on. */
  stick: StickConfig;
  flick: FlickSummary | null;
  track: TrackResult | null;
  /** When, ms since the epoch. */
  at: number;
}

/** The lab's thresholds (its own choices, not the game's). */
export const ADVICE = {
  /** Big turns: the stick at the rim this share of the time, and slower than this on average, read as too slow. */
  slowFullPushShare: 0.5,
  slowLargeAcquireS: 1.2,
  /** Small turns: past the ring by this share, or this many corrections on average, read as too fast. */
  overshootPct: 0.4,
  reversals: 1.5,
  /** The view moving this long after the thumb did, seconds. */
  stickLagS: 0.12,
  /** Tracking: on the ring less than this share of the time. */
  trackOnTarget: 0.4,
} as const;

export type AdviceKind = 'too-slow' | 'too-fast' | 'slow-start' | 'trailing' | 'wobble' | 'fine';
export interface Advice { kind: AdviceKind; text: string }

const pct = (x: number): string => `${Math.round(x * 100)}%`;

export function adviceOf(flick: FlickSummary | null, track: TrackResult | null, radiusDeg: number): Advice[] {
  if (!flick && !track) return [];
  const out: Advice[] = [];
  if (flick) {
    const large = flick.bands.large, small = flick.bands.small;
    if (large.fullPushShare !== null && large.meanAcquireS !== null
      && large.fullPushShare >= ADVICE.slowFullPushShare && large.meanAcquireS >= ADVICE.slowLargeAcquireS) {
      out.push({ kind: 'too-slow', text: `On big turns your stick sat at the rim ${pct(large.fullPushShare)} of the time and still took ${large.meanAcquireS.toFixed(2)} s: this setting's top turn speed is holding you back. Try a faster preset.` });
    }
    if ((small.meanOvershootPct ?? 0) >= ADVICE.overshootPct || (small.meanReversals ?? 0) >= ADVICE.reversals) {
      out.push({ kind: 'too-fast', text: `On small turns you went ${pct(small.meanOvershootPct ?? 0)} past the ring and corrected ${(small.meanReversals ?? 0).toFixed(1)} times on average: this setting may be too fast for fine aim. Try a slower preset, or lighter pushes.` });
    }
    if (flick.meanStickLagS !== null && flick.meanStickLagS >= ADVICE.stickLagS) {
      out.push({ kind: 'slow-start', text: `The view started turning ${flick.meanStickLagS.toFixed(2)} s after your thumb moved: that is the dead zone and the wind-up. A preset with a smaller dead zone (SAILOR or SEAL) starts sooner.` });
    }
  }
  if (track && track.onTargetShare < ADVICE.trackOnTarget) {
    if (track.leadDeg <= -radiusDeg) {
      out.push({ kind: 'trailing', text: `While tracking you were on the ring ${pct(track.onTargetShare)} of the time, ${Math.abs(track.leadDeg).toFixed(1)}° behind it on average: turn sooner, or try a faster preset.` });
    } else {
      out.push({ kind: 'wobble', text: `While tracking you were on the ring ${pct(track.onTargetShare)} of the time but not behind it: you were around it without settling. Smaller, steadier pushes, or a slower preset, should help.` });
    }
  }
  if (!out.length) out.push({ kind: 'fine', text: 'Nothing stands out: this setting suits you on these drills.' });
  return out;
}

export interface Recommendation {
  best: LabSettingId;
  fastestFlicks: LabSettingId | null;
  bestTracking: LabSettingId | null;
  why: string;
}

/** Competition ranks (equal values share a rank); a value missing ranks last. */
function ranks(values: readonly (number | null)[], better: (a: number, b: number) => boolean): number[] {
  return values.map((v) => (v === null ? values.length : 1 + values.filter((w) => w !== null && better(w, v)).length));
}

interface Ranked {
  best: number;
  /** The first with the fastest flicks, and with the best tracking (indices), or null where none ran that drill. */
  fastest: number | null;
  tracking: number | null;
  byWarnings: boolean;
  warnings: number[];
}

/**
 * The entry with the best sum of ranks over the flicks' mean time and the tracking's share on the ring; a tie goes to the
 * one the advice warns about less (`adviceOf`, rings of `radiusDeg`), then to the faster flicks, then to the first.
 */
function rankBest(results: readonly LabResult[], radiusDeg: number): Ranked {
  const flick = results.map((r) => r.flick?.meanAcquireS ?? null), track = results.map((r) => r.track?.onTargetShare ?? null);
  const fr = ranks(flick, (a, b) => a < b), tr = ranks(track, (a, b) => a > b);
  const warnings = results.map((r) => adviceOf(r.flick, r.track, radiusDeg).filter((a) => a.kind !== 'fine').length);
  let best = 0, byWarnings = false;
  for (let i = 1; i < results.length; i++) {
    const s = fr[i]! + tr[i]!, b = fr[best]! + tr[best]!;
    if (s < b) { best = i; byWarnings = false; continue; }
    if (s > b) continue;
    if (warnings[i]! !== warnings[best]!) {
      byWarnings = true;
      if (warnings[i]! < warnings[best]!) best = i;
    } else if ((flick[i] ?? Infinity) < (flick[best] ?? Infinity)) best = i;
  }
  const first = (rs: number[], vs: readonly (number | null)[]): number | null => {
    const i = rs.findIndex((r, k) => r === 1 && vs[k] !== null);
    return i < 0 ? null : i;
  };
  return { best, fastest: first(fr, flick), tracking: first(tr, track), byWarnings, warnings };
}

/** "X: the fastest flicks and the best tracking." or the best balance, naming which did each best; and how a tie went. */
function whyOf(r: Ranked, name: (i: number | null) => string): string {
  const parts: string[] = [];
  if (r.fastest === r.best) parts.push('the fastest flicks');
  if (r.tracking === r.best) parts.push('the best tracking');
  const tie = r.byWarnings ? (r.warnings[r.best] === 0 ? ' Level on the ranks with another, and nothing stood out against it.' : ' Level on the ranks with another, with fewer warnings.') : '';
  return (parts.length
    ? `${name(r.best)}: ${parts.join(' and ')}.`
    : `${name(r.best)}: the best balance (fastest flicks: ${name(r.fastest) || '-'}; best tracking: ${name(r.tracking) || '-'}).`) + tie;
}

/** The setting `rankBest` picks among the settings run, and why. */
export function recommend(results: readonly LabResult[], radiusDeg = 1.5): Recommendation | null {
  if (results.length < 2) return null;
  const r = rankBest(results, radiusDeg);
  const id = (i: number | null): LabSettingId | null => (i === null ? null : results[i]!.setting);
  return {
    best: results[r.best]!.setting, fastestFlicks: id(r.fastest), bestTracking: id(r.tracking),
    why: whyOf(r, (i) => (i === null ? '' : LAB_SETTINGS[results[i]!.setting].name)),
  };
}

export interface DeadZoneRecommendation {
  /** The row picked (of the sweep's results, largest dead zone first). */
  index: number;
  /** It is the smallest dead zone the sweep tried: a smaller one might do better still. */
  smallest: boolean;
  why: string;
}

/**
 * A dead-zone sweep's pick, by the same ranks as `recommend` over its rows (one setting, each at another dead zone), and
 * whether going smaller than it did any better.
 */
export function recommendDeadZone(results: readonly LabResult[], radiusDeg = 1.5): DeadZoneRecommendation | null {
  if (results.length < 2) return null;
  const r = rankBest(results, radiusDeg);
  const percent = (i: number): string => `${Math.round(results[i]!.stick.deadZone * 100)}%`;
  const dz = results[r.best]!.stick.deadZone;
  const smallest = results.every((x) => x.stick.deadZone >= dz);
  const after = smallest
    ? ' It is the smallest dead zone tried: a smaller one might suit you too.'
    : ` Dead zones smaller than ${percent(r.best)} did no better here.`;
  return { index: r.best, smallest, why: whyOf(r, (i) => (i === null ? '' : `dead zone ${percent(i)}`)) + after };
}
