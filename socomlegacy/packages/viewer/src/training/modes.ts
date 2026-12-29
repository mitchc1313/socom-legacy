/**
 * The Training menu's entries (`./menu`, TRAINING_ADAPTATION) over the test room's practice modes as `../main` mounts
 * them. Each starts and stops through the mode's own call; the menu stops the one running before it starts another.
 *
 * Grenades at the range (AIM_TRAINER_GRENADES_ADAPTATION, `../aimTrainer/grenades`): the target range's grenade drill
 * with the room keeping the pouch full, and grenade practice live over it -- its camera, paths and readout, the offline
 * room left up for the targets (`../grenadePractice/session` `start({ live: true })`), each throw's line naming what the
 * room's blast did (`../main` hands the trainer's `onBlast` to the session's `blast`).
 *
 * The stick lab (STICK_LAB_ADAPTATION, `../stickLab/mode`): the game's own look-stick presets in turn on fixed drills,
 * with its panel's choices; offered where the page mounts it. Target tracking (TARGET_TRACKING_ADAPTATION,
 * `../targetTracking/mode`): a moving person kept under the crosshair for a minute and a half, the same way.
 */
import type { TrainerDrillId } from '../aimTrainer/drills';
import type { TrainingMode } from './menu';

export const TRAINING_ZOMBIES_CROSSROADS = 'Zombies run on Crossroads only: load Crossroads (MP72) first.';
export const TRAINING_ZOMBIES_REFUSED = 'Zombies did not start: the Zombies line in the side panel says why.';

export interface TrainingModeDeps {
  trainer: {
    readonly range: { readonly active: boolean };
    start(patch?: { drill?: TrainerDrillId; unlimitedGrenades?: boolean }): true | string;
    stop(): void;
  };
  practice: {
    readonly session: { phase(): string; live(): boolean };
    start(o?: { live?: boolean }): true | string;
    stop(): void;
  };
  /** The stick lab (`../stickLab/mode`); absent or null where the page mounts none. */
  lab?: { active(): boolean; start(): true | string; stop(): void } | null;
  /** Target tracking (`../targetTracking/mode`); absent or null where the page mounts none. */
  tracking?: { active(): boolean; start(): true | string; stop(): void } | null;
  /** Null where the build mounts no zombies. */
  zombies: { start(): Promise<boolean>; reset(): void; stats(): { phase: string } } | null;
  /** The map loaded (`LoadedMap.archive`), or null. */
  archive(): string | null;
}

export function trainingModes(deps: TrainingModeDeps): TrainingMode[] {
  const { trainer, practice, zombies, lab, tracking } = deps;
  const practising = (): boolean => practice.session.phase() !== 'off';
  const modes: TrainingMode[] = [
    {
      id: 'range', name: 'Target range',
      blurb: 'Real SEALs and terrorists stand, move and shoot back. Drills, hit feedback, the spray board and tracers.',
      active: () => trainer.range.active && !practice.session.live(),
      start: () => trainer.start(),
      stop: () => trainer.stop(),
    },
    {
      id: 'grenades', name: 'Grenade practice',
      blurb: 'Unlimited grenades. The camera follows each throw and orbits the blast; the path and reach are drawn.',
      active: () => practising() && !practice.session.live(),
      start: () => practice.start(),
      stop: () => practice.stop(),
    },
    {
      id: 'range-grenades', name: 'Grenades at the range',
      blurb: 'Grenade targets stand in groups. Your pouch stays full, and each throw says who it hit, the damage and the kills.',
      active: () => practising() && practice.session.live(),
      start: () => {
        const r = trainer.start({ drill: 'grenades', unlimitedGrenades: true });
        if (r !== true) return r;
        const p = practice.start({ live: true });
        if (p !== true) { trainer.stop(); return p; }
        return true;
      },
      stop: () => { practice.stop(); trainer.stop(); },
    },
  ];
  if (lab) {
    modes.push({
      id: 'stick-lab', name: 'Stick lab',
      blurb: 'Find your look-stick setting: flicks and tracking on each of the game\'s stick presets, then a side-by-side comparison.',
      active: () => lab.active(),
      start: () => lab.start(),
      stop: () => lab.stop(),
    });
  }
  if (tracking) {
    modes.push({
      id: 'target-tracking', name: 'Target tracking',
      blurb: 'Keep your crosshair on a moving person for 90 seconds: they glow while you are on them, and 5 seconds clears one. Fire while you track.',
      active: () => tracking.active(),
      start: () => tracking.start(),
      stop: () => tracking.stop(),
    });
  }
  if (zombies) {
    modes.push({
      id: 'zombies', name: 'Zombies',
      blurb: 'Survive waves on Crossroads.',
      active: () => zombies.stats().phase !== 'idle',
      unavailable: () => (deps.archive() === 'MP72' ? null : TRAINING_ZOMBIES_CROSSROADS),
      start: async () => ((await zombies.start()) ? true : TRAINING_ZOMBIES_REFUSED),
      stop: () => zombies.reset(),
    });
  }
  return modes;
}
