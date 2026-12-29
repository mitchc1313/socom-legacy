import { describe, expect, it, vi } from 'vitest';
import { TRAINING_ZOMBIES_CROSSROADS, trainingModes, type TrainingModeDeps } from '../../src/training/modes';

/** The Training menu's entries (TRAINING_ADAPTATION) over the test room's modes as `../../src/main` mounts them. */

function rig(o: { practiceRefuses?: string; zombiesStart?: boolean; archive?: string } = {}) {
  let trainerOn = false, practice: 'off' | 'aim' = 'off', live = false, zombie = 'idle';
  const deps = {
    trainer: {
      range: { get active() { return trainerOn; } },
      start: vi.fn((_patch?: object) => { trainerOn = true; return true as const; }),
      stop: vi.fn(() => { trainerOn = false; }),
    },
    practice: {
      session: { phase: () => practice, live: () => live },
      start: vi.fn((p?: { live?: boolean }) => {
        if (o.practiceRefuses) return o.practiceRefuses;
        practice = 'aim'; live = p?.live === true; return true as const;
      }),
      stop: vi.fn(() => { practice = 'off'; live = false; }),
    },
    zombies: {
      start: vi.fn(async () => { if (o.zombiesStart === false) return false; zombie = 'playing'; return true; }),
      reset: vi.fn(() => { zombie = 'idle'; }),
      stats: () => ({ phase: zombie }),
    },
    archive: () => o.archive ?? 'MP72',
  } satisfies TrainingModeDeps;
  const modes = trainingModes(deps);
  const by = (id: string) => modes.find((m) => m.id === id)!;
  return { deps, modes, by };
}

describe('the Training menu\'s entries', () => {
  it('are the target range, grenade practice, grenades at the range and zombies, in that order', () => {
    expect(rig().modes.map((m) => [m.id, m.name])).toEqual([
      ['range', 'Target range'], ['grenades', 'Grenade practice'], ['range-grenades', 'Grenades at the range'], ['zombies', 'Zombies'],
    ]);
  });

  it('the target range: the trainer with its panel\'s choices', () => {
    const { by, deps } = rig();
    expect(by('range').start()).toBe(true);
    expect(deps.trainer.start).toHaveBeenCalledWith();
    expect(by('range').active()).toBe(true);
    by('range').stop();
    expect(deps.trainer.stop).toHaveBeenCalled();
  });

  it('grenade practice: practice on its own, the offline room stood down as it does', () => {
    const { by, deps } = rig();
    expect(by('grenades').start()).toBe(true);
    expect(deps.practice.start).toHaveBeenCalledWith();
    expect([by('grenades').active(), by('range-grenades').active()]).toEqual([true, false]);
  });

  it('grenades at the range: the trainer\'s grenade drill with the pouch kept full, and practice live over it', () => {
    const { by, deps } = rig();
    expect(by('range-grenades').start()).toBe(true);
    expect(deps.trainer.start).toHaveBeenCalledWith({ drill: 'grenades', unlimitedGrenades: true });
    expect(deps.practice.start).toHaveBeenCalledWith({ live: true });
    expect([by('range').active(), by('grenades').active(), by('range-grenades').active()]).toEqual([false, false, true]);
    by('range-grenades').stop();
    expect(deps.practice.stop).toHaveBeenCalled();
    expect(deps.trainer.stop).toHaveBeenCalled();
  });

  it('grenades at the range refused by practice: the trainer stopped again and the reason given', () => {
    const { by, deps } = rig({ practiceRefuses: 'Walk first.' });
    expect(by('range-grenades').start()).toBe('Walk first.');
    expect(deps.trainer.stop).toHaveBeenCalled();
    expect(by('range-grenades').active()).toBe(false);
  });

  it('zombies: Crossroads only; a start that does not take says where to look', async () => {
    expect(rig({ archive: 'MP99' }).by('zombies').unavailable!()).toBe(TRAINING_ZOMBIES_CROSSROADS);
    const ok = rig();
    expect(ok.by('zombies').unavailable!()).toBeNull();
    await expect(ok.by('zombies').start()).resolves.toBe(true);
    expect(ok.by('zombies').active()).toBe(true);
    ok.by('zombies').stop();
    expect(ok.deps.zombies.reset).toHaveBeenCalled();
    await expect(rig({ zombiesStart: false }).by('zombies').start()).resolves.toMatch(/Zombies line/);
  });

  it('the stick lab (STICK_LAB_ADAPTATION): offered when mounted, before zombies; its panel\'s choices', () => {
    const { deps } = rig();
    let on = false;
    const lab = { active: () => on, start: vi.fn(() => { on = true; return true as const; }), stop: vi.fn(() => { on = false; }) };
    const modes = trainingModes({ ...deps, lab });
    expect(modes.map((m) => m.id)).toEqual(['range', 'grenades', 'range-grenades', 'stick-lab', 'zombies']);
    const entry = modes.find((m) => m.id === 'stick-lab')!;
    expect(entry.name).toBe('Stick lab');
    expect(entry.blurb).toMatch(/stick preset/);
    expect(entry.start()).toBe(true);
    expect(lab.start).toHaveBeenCalledWith();
    expect(entry.active()).toBe(true);
    entry.stop();
    expect(lab.stop).toHaveBeenCalled();
    expect(entry.active()).toBe(false);
    lab.start.mockReturnValueOnce('Walk first.' as never);
    expect(entry.start()).toBe('Walk first.');
  });

  it('target tracking (TARGET_TRACKING_ADAPTATION): offered when mounted, after the stick lab', () => {
    const { deps } = rig();
    let on = false;
    const lab = { active: () => false, start: () => true as const, stop: () => {} };
    const tracking = { active: () => on, start: vi.fn((): true | string => { on = true; return true; }), stop: vi.fn(() => { on = false; }) };
    const modes = trainingModes({ ...deps, lab, tracking });
    expect(modes.map((m) => m.id)).toEqual(['range', 'grenades', 'range-grenades', 'stick-lab', 'target-tracking', 'zombies']);
    const entry = modes.find((m) => m.id === 'target-tracking')!;
    expect(entry.name).toBe('Target tracking');
    expect(entry.start()).toBe(true);
    expect(entry.active()).toBe(true);
    entry.stop();
    expect(entry.active()).toBe(false);
    tracking.start.mockReturnValueOnce('Walk first.');
    expect(entry.start()).toBe('Walk first.');
  });

  it('without zombies mounted (a build without them), the entry is not offered', () => {
    const { deps } = rig();
    expect(trainingModes({ ...deps, zombies: null }).map((m) => m.id)).toEqual(['range', 'grenades', 'range-grenades']);
  });
});
