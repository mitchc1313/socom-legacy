// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { lookStickOf, RIGHT_STICK, type StickConfig } from '../../src/look';
import type { LabResult } from '../../src/stickLab/advice';
import { dirOf } from '../../src/stickLab/measure';
import { stickTunersOfPreset } from '@s2u/ui';
import { keepResults, keepSweep, readResults, readSweep } from '../../src/stickLab/store';
import {
  installStickLab, keepCustomStick, STICK_LAB_ADAPTATION, STICK_LAB_IN_MATCH, STICK_LAB_NEEDS_WALK, STICK_LAB_SWEEP_NEEDS_PAD, type StickLab, type StickLabDeps,
} from '../../src/stickLab/mode';

/**
 * The stick lab's panel, overlay and results screen (STICK_LAB_ADAPTATION, a browser addition with no original): the
 * game's own stick presets put on the look stick while it runs, the view's aim read each frame, the player's own stick put
 * back at the end, and a results screen the pad and the keys can use.
 */

const DT = 1 / 60;
let lab: StickLab | null = null;
afterEach(() => { lab?.dispose(); lab = null; document.body.innerHTML = ''; });

function rig(o: Partial<StickLabDeps> & { yours?: StickConfig } = {}) {
  const m = new Map<string, string>();
  const settings = { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); } };
  let current: StickConfig = o.yours ?? RIGHT_STICK;
  const yours = o.yours ?? RIGHT_STICK;
  const set = vi.fn((s: StickConfig | null) => { current = s ?? yours; });
  let aim: [number, number] = [0, 0];
  let walking = true, match = false, paused = false, busy: string | null = null;
  const keepPreset = vi.fn((_n: number) => true);
  const scene = new Scene();
  const deps: StickLabDeps = {
    aim: () => { const d = dirOf(aim[0], aim[1]); return { eye: [0, 0, 0], at: [d[0] * 1000, d[1] * 1000, d[2] * 1000] }; },
    push: () => [0, 0],
    stick: { current: () => current, set, yours: () => yours },
    keepPreset,
    ready: () => walking,
    inMatch: () => match,
    paused: () => paused,
    busy: () => busy,
    settings,
    scene: () => scene,
    camera: () => ({ near: 1, far: 10000 }),
    ...o,
  };
  lab = installStickLab(deps);
  /** Frames with an aimer that moves to the first ring at `speed` deg/s. */
  const frames = (n: number, speed = 200): void => {
    for (let i = 0; i < n; i++) {
      const t = lab!.view().targets[0]?.at;
      if (t) {
        const dx = t[0] - aim[0], dy = t[1] - aim[1], d = Math.hypot(dx, dy), step = speed * DT;
        aim = d <= step ? [t[0], t[1]] : [aim[0] + (dx / d) * step, aim[1] + (dy / d) * step];
      }
      lab!.frame(DT);
    }
  };
  return {
    lab: lab!, deps, set, keepPreset, settings, scene, frames, m,
    current: () => current,
    setWalking: (v: boolean) => { walking = v; }, setMatch: (v: boolean) => { match = v; },
    setPaused: (v: boolean) => { paused = v; }, setBusy: (v: string | null) => { busy = v; },
    setCurrent: (s: StickConfig) => { current = s; },
  };
}

const press = (code: string): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
  document.body.dispatchEvent(e);
  return e;
};

describe('starting', () => {
  it('says what it is, in the panel', () => {
    const r = rig();
    expect(STICK_LAB_ADAPTATION).toMatch(/no original/);
    const panel = document.getElementById('stick-lab')!;
    expect(panel.textContent).toMatch(/Not part of the original game/);
    expect(panel.querySelectorAll('#stick-lab-facts tr')).toHaveLength(4);   // the head and the three presets
    expect(panel.textContent).toMatch(/RECRUIT/);
    expect(r.lab.active()).toBe(false);
  });

  it('refuses in a match and off foot, leaving the stick alone', () => {
    const r = rig();
    r.setMatch(true);
    expect(r.lab.start()).toBe(STICK_LAB_IN_MATCH);
    r.setMatch(false);
    r.setWalking(false);
    expect(r.lab.start()).toBe(STICK_LAB_NEEDS_WALK);
    expect(r.set).not.toHaveBeenCalled();
    expect(r.lab.active()).toBe(false);
  });

  it('starts with the panel\'s choices, lets the others go first, and puts the first preset on the stick', () => {
    const yieldOthers = vi.fn();
    const r = rig({ yieldOthers });
    expect(r.lab.start()).toBe(true);
    expect(yieldOthers).toHaveBeenCalledTimes(1);
    expect(r.set).toHaveBeenLastCalledWith(RIGHT_STICK);
    expect(r.lab.active()).toBe(true);
    expect(document.getElementById('stick-lab-hud')!.hidden).toBe(false);
    r.frames(1);
    expect(document.getElementById('stick-lab-hud')!.textContent).toMatch(/RECRUIT/);
  });

  it('a patch is kept as the panel\'s choice', () => {
    const r = rig();
    r.lab.start({ run: 'flick', setting: 'seal' });
    expect(r.set).toHaveBeenLastCalledWith(lookStickOf(2, null));
    expect(JSON.parse(r.m.get('s2u.stickLab.settings')!)).toMatchObject({ run: 'flick', setting: 'seal' });
  });
});

describe('running', () => {
  it('draws the ring in the scene while it runs and takes it away after', () => {
    const r = rig();
    r.lab.start({ run: 'flick', setting: 'recruit' });
    r.frames(Math.ceil(2.6 / DT), 0);
    const group = r.scene.getObjectByName('stick-lab-targets')!;
    expect(group).toBeTruthy();
    expect(group.visible).toBe(true);
    expect(group.children.some((c) => c.visible)).toBe(true);
    r.lab.stop();
    expect(r.scene.getObjectByName('stick-lab-targets')?.visible ?? false).toBe(false);
  });

  it('keeps the preset on the stick if something else put another there', () => {
    const r = rig();
    r.lab.start({ run: 'flick', setting: 'seal' });
    r.setCurrent(RIGHT_STICK);
    r.frames(1);
    expect(r.current()).toEqual(lookStickOf(2, null));
  });

  it('a screen over the game pauses it', () => {
    const r = rig();
    r.lab.start({ run: 'flick', setting: 'recruit' });
    r.setPaused(true);
    r.frames(1);
    expect(r.lab.view().paused).toBe(true);
    expect(document.getElementById('stick-lab-hud')!.textContent).toMatch(/[Pp]aused/);
  });

  it('another practice mode started: it stops, says why, and gives the stick back', () => {
    const r = rig();
    r.lab.start();
    r.setBusy('the target range');
    r.frames(1);
    expect(r.lab.active()).toBe(false);
    expect(r.current()).toEqual(RIGHT_STICK);
    expect(document.getElementById('stick-lab-status')!.textContent).toMatch(/target range/);
  });

  it('stopped: the player\'s own stick back', () => {
    const r = rig({ yours: lookStickOf(1, null) });
    r.lab.start({ run: 'flick', setting: 'seal' });
    r.lab.stop();
    expect(r.set).toHaveBeenLastCalledWith(null);
    expect(r.current()).toEqual(lookStickOf(1, null));
  });
});

describe('the end of a run', () => {
  it('keeps the numbers and opens the results screen over the game', () => {
    const r = rig();
    r.lab.start({ run: 'flick', setting: 'sailor' });
    r.frames(60 * 60);
    expect(r.lab.active()).toBe(false);
    expect(r.set).toHaveBeenLastCalledWith(null);
    const kept = readResults(r.settings, 'medium', 'medium');
    expect(kept.map((x) => x.setting)).toEqual(['sailor']);
    expect(kept[0]!.flick?.acquired).toBe(16);
    expect(r.lab.resultsOpen()).toBe(true);
    const screen = document.getElementById('stick-lab-results')!;
    expect(screen.hidden).toBe(false);
    expect(screen.textContent).toMatch(/SAILOR/);
  });
});

describe('the results screen', () => {
  const result = (setting: LabResult['setting'], acquire: number, onTarget: number): LabResult => ({
    setting, stick: setting === 'recruit' ? RIGHT_STICK : lookStickOf(setting === 'sailor' ? 1 : 2, null), at: 1,
    flick: { trials: 16, acquired: 16, meanAcquireS: acquire, meanStartDelayS: 0.2, meanStickLagS: 0.08, bands: {
      small: { n: 5, meanAcquireS: 0.5, meanOvershootPct: 0.1, meanReversals: 0.4, fullPushShare: 0 },
      medium: { n: 5, meanAcquireS: 0.8, meanOvershootPct: 0.1, meanReversals: 0.4, fullPushShare: 0.2 },
      large: { n: 6, meanAcquireS: 1.0, meanOvershootPct: 0.1, meanReversals: 0.4, fullPushShare: 0.3 } } },
    track: { seconds: 11.2, onTargetShare: onTarget, meanErrorDeg: 1, leadDeg: -0.3 },
  });
  const seeded = () => {
    const r = rig();
    keepResults(r.settings, 'medium', 'medium', [result('recruit', 1.4, 0.5), result('sailor', 0.9, 0.7), result('seal', 0.8, 0.4)]);
    (document.getElementById('stick-lab-show') as HTMLButtonElement).click();
    return r;
  };

  it('compares the settings and suggests one, with a button to use it', () => {
    seeded();
    const screen = document.getElementById('stick-lab-results')!;
    expect(screen.hidden).toBe(false);
    expect(screen.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(screen.textContent).toMatch(/SAILOR/);
    expect(screen.querySelector('.stick-lab-pick')!.textContent).toMatch(/Use SAILOR/);
  });

  it('the pad: Cross on the suggestion saves it as the stick preset; Circle closes; the pad is the screen\'s till let go', () => {
    const r = seeded();
    expect(r.lab.pad(new Set())).toBe(true);
    expect(r.lab.pad(new Set(['Cross']))).toBe(true);
    expect(r.keepPreset).toHaveBeenCalledWith(1);
    expect(document.getElementById('stick-lab-results')!.textContent).toMatch(/SAILOR is now your stick preset/);
    r.lab.pad(new Set());
    expect(r.lab.pad(new Set(['Circle']))).toBe(true);
    expect(r.lab.resultsOpen()).toBe(false);
    expect(r.lab.pad(new Set(['Circle']))).toBe(true);           // held: still the screen's
    expect(r.lab.pad(new Set())).toBe(false);
  });

  it('a save the settings refuse says where to set it', () => {
    const r = seeded();
    r.keepPreset.mockReturnValueOnce(false);
    r.lab.pad(new Set(['Cross']));
    expect(document.getElementById('stick-lab-results')!.textContent).toMatch(/CONTROLLER OPTIONS/);
  });

  it('the d-pad moves between the buttons; Run again starts the comparison again', () => {
    const r = seeded();
    r.lab.pad(new Set(['Right']));
    r.lab.pad(new Set());
    expect(document.activeElement?.textContent).toMatch(/Run again/);
    r.lab.pad(new Set(['Cross']));
    expect(r.lab.resultsOpen()).toBe(false);
    expect(r.lab.active()).toBe(true);
  });

  it('the keys: Escape closes, and no key reaches the game while it is open', () => {
    seeded();
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    const e = press('KeyW');
    expect(heard).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
    press('Escape');
    expect(document.getElementById('stick-lab-results')!.hidden).toBe(true);
    press('KeyW');
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', heard);
  });

  it('Clear results forgets them', () => {
    const r = seeded();
    (document.getElementById('stick-lab-clear') as HTMLButtonElement).click();
    expect(readResults(r.settings, 'medium', 'medium')).toEqual([]);
  });
});

const measured = (setting: LabResult['setting'], stick: StickConfig, acquire: number, onTarget: number): LabResult => ({
  setting, stick, at: 1,
  flick: { trials: 16, acquired: 16, meanAcquireS: acquire, meanStartDelayS: 0.2, meanStickLagS: 0.08, bands: {
    small: { n: 5, meanAcquireS: 0.5, meanOvershootPct: 0.1, meanReversals: 0.4, fullPushShare: 0 },
    medium: { n: 5, meanAcquireS: 0.8, meanOvershootPct: 0.1, meanReversals: 0.4, fullPushShare: 0.2 },
    large: { n: 6, meanAcquireS: 1.0, meanOvershootPct: 0.1, meanReversals: 0.4, fullPushShare: 0.3 } } },
  track: { seconds: 11.2, onTargetShare: onTarget, meanErrorDeg: 1, leadDeg: -0.3 },
});

describe('checking one setting', () => {
  it('runs both drills on it, then shows this run, and the run before it once there is one', () => {
    const r = rig();
    r.lab.start({ run: 'check', setting: 'seal' });
    expect(r.set).toHaveBeenLastCalledWith(lookStickOf(2, null));
    r.frames(60 * 60 * 2);
    expect(r.lab.active()).toBe(false);
    const kept = readResults(r.settings, 'medium', 'medium');
    expect(kept.map((x) => x.setting)).toEqual(['seal']);
    expect(kept[0]!.flick).not.toBeNull();
    expect(kept[0]!.track).not.toBeNull();
    const screen = document.getElementById('stick-lab-results')!;
    expect(screen.hidden).toBe(false);
    expect(screen.querySelector('h2')!.textContent).toMatch(/CHECK/);
    expect([...screen.querySelectorAll('tbody tr')].map((tr) => tr.firstChild!.textContent)).toEqual(['This run']);
    expect(screen.querySelector('.stick-lab-pick')!.textContent).toMatch(/Use SEAL/);
    (screen.querySelector('.stick-lab-again') as HTMLButtonElement).click();
    r.frames(60 * 60 * 2);
    expect([...screen.querySelectorAll('tbody tr')].map((tr) => tr.firstChild!.textContent)).toEqual(['This run', 'Last time']);
    expect(screen.querySelector('.sl-rec')!.textContent).toMatch(/last time/i);
  }, 30000);

  it('the HUD names the one setting and counts no settings', () => {
    const r = rig();
    r.lab.start({ run: 'check', setting: 'sailor' });
    r.frames(1);
    const title = document.querySelector('#stick-lab-hud .sl-title')!.textContent!;
    expect(title).toMatch(/SAILOR/);
    expect(title).not.toMatch(/\(1\/1\)/);
  });
});

describe('the dead-zone sweep', () => {
  const seal = lookStickOf(2, null);

  it('needs a pad, and a drift guard that leaves a dead zone to try; refused, the stick is left alone', () => {
    const a = rig({ push: () => null });
    expect(a.lab.start({ run: 'sweep', setting: 'seal' })).toBe(STICK_LAB_SWEEP_NEEDS_PAD);
    expect(a.lab.active()).toBe(false);
    a.lab.dispose(); lab = null; document.body.innerHTML = '';
    const b = rig({ driftGuard: () => 0.2 });
    expect(b.lab.start({ run: 'sweep', setting: 'seal' })).toMatch(/drift guard \(20%\)/);
    expect(b.lab.active()).toBe(false);
    expect(b.set).not.toHaveBeenCalled();
  });

  it('the panel says which dead zones a sweep will try', () => {
    rig({ driftGuard: () => 0.05 });
    const run = document.getElementById('stick-lab-run') as HTMLSelectElement, setting = document.getElementById('stick-lab-setting') as HTMLSelectElement;
    setting.value = 'seal'; setting.dispatchEvent(new Event('change'));
    run.value = 'sweep'; run.dispatchEvent(new Event('change'));
    expect(setting.disabled).toBe(false);
    expect(document.querySelector('#stick-lab .sl-sweep')!.textContent).toMatch(/16%, 12%, 8% and 5%/);
  });

  it('puts each dead zone on in turn, keeps the sweep, gives the stick back and shows it', () => {
    const r = rig({ driftGuard: () => 0.05 });
    expect(r.lab.start({ run: 'sweep', setting: 'seal' })).toBe(true);
    r.frames(1);
    expect(document.getElementById('stick-lab-hud')!.textContent).toMatch(/dead zone 16%.*\(1\/4\)/);
    r.frames(60 * 60 * 4);
    expect(r.lab.active()).toBe(false);
    expect(r.set).toHaveBeenLastCalledWith(null);
    expect(r.set.mock.calls.filter((c) => c[0] !== null).map((c) => Math.round(c[0]!.deadZone * 100))).toEqual([16, 12, 8, 5]);
    const kept = readSweep(r.settings, 'medium', 'medium')!;
    expect(kept.base).toBe('seal');
    expect(kept.floor).toBe(0.05);
    expect(kept.results.map((x) => Math.round(x.stick.deadZone * 100))).toEqual([16, 12, 8, 5]);
    expect(readResults(r.settings, 'medium', 'medium')).toEqual([]);           // a sweep is kept apart from the settings' rows
    const screen = document.getElementById('stick-lab-results')!;
    expect(screen.hidden).toBe(false);
    expect(screen.querySelector('h2')!.textContent).toMatch(/DEAD-ZONE SWEEP/);
    expect(screen.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(screen.querySelector('tbody tr')!.textContent).toMatch(/16%.*now/);
  }, 60000);

  const seeded = (o: Partial<StickLabDeps> & { yours?: StickConfig } = {}, base: 'seal' | 'yours' = 'seal', baseStick: StickConfig = seal, best = 0.08) => {
    const keepCustom = vi.fn((_t: { sensitivity?: number; inertia?: number; deadZone: number }) => true);
    const r = rig({ keepCustom, ...o });
    const rows = [0.16, 0.12, 0.08, 0.05].map((dz) => measured(base, { ...baseStick, deadZone: dz }, dz === best ? 0.7 : 1, dz === best ? 0.8 : 0.5));
    keepSweep(r.settings, 'medium', 'medium', { base, baseStick, floor: 0.05, results: rows, at: 1 });
    (document.getElementById('stick-lab-show') as HTMLButtonElement).click();
    return { ...r, keepCustom, screen: document.getElementById('stick-lab-results')! };
  };

  it('Results shows the last sweep, and its pick saved as CUSTOM with the preset\'s look speed and acceleration', () => {
    const r = seeded();
    expect(r.screen.textContent).toMatch(/Dead-zone sweep/);
    const use = r.screen.querySelector('.stick-lab-use-dz') as HTMLButtonElement;
    expect(use.textContent).toMatch(/Use dead zone 8%/);
    use.click();
    const t = stickTunersOfPreset(2);
    expect(r.keepCustom).toHaveBeenCalledWith({ sensitivity: t.sensitivity, inertia: t.inertia, deadZone: Math.fround(0.14) });
    expect(r.screen.querySelector('.sl-note')!.textContent).toMatch(/CUSTOM.*14%/);
  });

  it('a sweep of the player\'s own CUSTOM stick saves the dead zone alone', () => {
    const custom: StickConfig = { ...seal, gain: 0.9, ramp: 0.3, deadZone: 0.16 };
    const r = seeded({ yours: custom }, 'yours', custom);
    (r.screen.querySelector('.stick-lab-use-dz') as HTMLButtonElement).click();
    expect(r.keepCustom).toHaveBeenCalledWith({ deadZone: Math.fround(0.14) });
  });

  it('refused, or the player\'s CUSTOM stick changed since: says where to set it', () => {
    const r = seeded();
    r.keepCustom.mockReturnValueOnce(false);
    (r.screen.querySelector('.stick-lab-use-dz') as HTMLButtonElement).click();
    expect(r.screen.querySelector('.sl-note')!.textContent).toMatch(/CONTROLLER OPTIONS.*CUSTOM.*Dead zone.*14%/);
    lab!.dispose(); lab = null; document.body.innerHTML = '';
    const custom: StickConfig = { ...seal, gain: 0.9, ramp: 0.3, deadZone: 0.16 };
    const s = seeded({ yours: { ...custom, gain: 0.7 } }, 'yours', custom);
    (s.screen.querySelector('.stick-lab-use-dz') as HTMLButtonElement).click();
    expect(s.keepCustom).not.toHaveBeenCalled();
    expect(s.screen.querySelector('.sl-note')!.textContent).toMatch(/changed since/);
  });

  it('the setting\'s own dead zone best: nothing to change', () => {
    const r = seeded({ yours: seal }, 'seal', seal, 0.16);
    expect(r.screen.querySelector('.stick-lab-use-dz')).toBeNull();
    expect(r.screen.textContent).toMatch(/already/);
  });
});

describe('saving a CUSTOM stick through the options\' own store', () => {
  const store = (refuse: string | null = null) => {
    const calls: string[] = [];
    return {
      calls,
      setTuner: vi.fn((n: string, v: number) => { calls.push(`${n}=${v}`); return n !== refuse; }),
      setStickPreset: vi.fn((v: number) => { calls.push(`preset=${v}`); return refuse !== 'preset'; }),
    };
  };

  it('writes each slider given, then CUSTOM, so CUSTOM keeps them', () => {
    const s = store();
    expect(keepCustomStick(s, { sensitivity: 1, inertia: 0.75, deadZone: 0.14 })).toBe(true);
    expect(s.calls).toEqual(['STICK_SENSITIVITY=1', 'STICK_INERTIA=0.75', 'STICK_DEADZONE=0.14', 'preset=3']);
    const t = store();
    expect(keepCustomStick(t, { deadZone: 0.06 })).toBe(true);
    expect(t.calls).toEqual(['STICK_DEADZONE=0.06', 'preset=3']);
  });

  it('a write refused stops it, and CUSTOM is not chosen; a store without presets refuses', () => {
    const s = store('STICK_INERTIA');
    expect(keepCustomStick(s, { sensitivity: 1, inertia: 0.75, deadZone: 0.14 })).toBe(false);
    expect(s.calls).toEqual(['STICK_SENSITIVITY=1', 'STICK_INERTIA=0.75']);
    expect(keepCustomStick(store('preset'), { deadZone: 0.14 })).toBe(false);
    expect(keepCustomStick({ setTuner: () => true }, { deadZone: 0.14 })).toBe(false);
  });
});
