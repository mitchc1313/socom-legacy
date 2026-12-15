// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { lookStickOf, RIGHT_STICK, type StickConfig } from '../../src/look';
import type { LabResult } from '../../src/stickLab/advice';
import { dirOf } from '../../src/stickLab/measure';
import { keepResults, readResults } from '../../src/stickLab/store';
import {
  installStickLab, STICK_LAB_ADAPTATION, STICK_LAB_IN_MATCH, STICK_LAB_NEEDS_WALK, type StickLab, type StickLabDeps,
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
