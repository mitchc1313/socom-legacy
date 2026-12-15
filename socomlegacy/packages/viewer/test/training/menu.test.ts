// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installTrainingMenu, TRAINING_ADAPTATION, TRAINING_KEY, TrainingMenuModel, type TrainingMenu, type TrainingMode,
} from '../../src/training/menu';

/**
 * The test room's Training menu (TRAINING_ADAPTATION, a browser addition with no original): one way into the practice
 * modes -- F4 on a keyboard, Select held then Start on a pad, a button on a touch screen -- one mode at a time.
 */

function fakeMode(id: string, o: { start?: () => true | string | Promise<true | string>; unavailable?: () => string | null } = {}) {
  let on = false;
  const mode: TrainingMode & { starts: number; stops: number } = {
    id, name: `Mode ${id}`, blurb: `What ${id} is.`, starts: 0, stops: 0,
    active: () => on,
    start: () => {
      mode.starts++;
      const r = o.start ? o.start() : true;
      if (r === true) on = true;
      if (r instanceof Promise) return r.then((v) => { if (v === true) on = true; return v; });
      return r;
    },
    stop: () => { mode.stops++; on = false; },
    ...(o.unavailable ? { unavailable: o.unavailable } : {}),
  };
  return mode;
}

it('labels itself an addition with no original, on F4', () => {
  expect(TRAINING_ADAPTATION).toMatch(/no original/);
  expect(TRAINING_KEY).toBe('F4');
});

describe('the menu\'s model', () => {
  it('lists each mode, then Stop training and Close; the cursor wraps and passes over Stop with nothing running', () => {
    const a = fakeMode('a'), b = fakeMode('b');
    const m = new TrainingMenuModel([a, b]);
    expect(m.rows().map((r) => r.kind === 'mode' ? r.mode.id : r.kind)).toEqual(['a', 'b', 'stop', 'close']);
    expect(m.selected()).toBe(0);
    m.move(1); m.move(1);
    expect(m.selected()).toBe(3);                              // Stop passed over: nothing runs
    m.move(1);
    expect(m.selected()).toBe(0);
    m.move(-1);
    expect(m.selected()).toBe(3);
    void m.choose(0);
    m.open();
    m.select(1);
    m.move(1);
    expect(m.selected()).toBe(2);                              // something runs: Stop is a row
  });

  it('a mode chosen stops the one running first, starts, and closes the menu', async () => {
    const a = fakeMode('a'), b = fakeMode('b');
    const m = new TrainingMenuModel([a, b]);
    m.open();
    await m.choose(0);
    expect(a.active()).toBe(true);
    expect(m.isOpen()).toBe(false);
    m.open();
    await m.choose(1);
    expect(a.stops).toBe(1);
    expect([a.active(), b.active()]).toEqual([false, true]);
  });

  it('a running mode chosen stops it; Stop training stops whatever runs; Close closes', async () => {
    const a = fakeMode('a');
    const m = new TrainingMenuModel([a]);
    m.open();
    await m.choose(0);
    m.open();
    await m.choose(0);
    expect(a.active()).toBe(false);
    expect(m.note()).toBe('Mode a stopped.');
    await m.choose(0);
    m.open();
    await m.choose(1);                                         // Stop training
    expect(a.active()).toBe(false);
    m.open();
    await m.choose(2);
    expect(m.isOpen()).toBe(false);
  });

  it('a refusal keeps the menu open with the reason; an unavailable mode names why and nothing is stopped', async () => {
    const running = fakeMode('r');
    const no = fakeMode('no', { start: () => 'Press Play first.' });
    const away = fakeMode('away', { unavailable: () => 'Crossroads only.' });
    const m = new TrainingMenuModel([running, no, away]);
    await m.choose(0);
    m.open();
    await m.choose(2);
    expect(m.note()).toBe('Crossroads only.');
    expect(away.starts).toBe(0);
    expect(running.active()).toBe(true);                       // nothing stopped for a mode that cannot start
    await m.choose(1);
    expect(m.isOpen()).toBe(true);
    expect(m.note()).toBe('Press Play first.');
  });

  it('a start that answers later closes the menu at once, and opens it again with the reason if it refuses', async () => {
    let answer!: (v: true | string) => void;
    const slow = fakeMode('slow', { start: () => new Promise((r) => { answer = r; }) });
    const m = new TrainingMenuModel([slow]);
    m.open();
    const done = m.choose(0);
    expect(m.isOpen()).toBe(false);
    expect(m.note()).toBe('Starting Mode slow...');
    answer('No pack.');
    await done;
    expect(m.isOpen()).toBe(true);
    expect(m.note()).toBe('No pack.');
  });
});

describe('the menu on the page', () => {
  let menu: TrainingMenu | null = null;
  beforeEach(() => { document.body.innerHTML = '<div id="panel-body"></div>'; });
  afterEach(() => { menu?.dispose(); menu = null; vi.unstubAllGlobals(); });

  const key = (code: string, target: EventTarget = document.body): KeyboardEvent => {
    const e = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  const shown = (): boolean => !(document.querySelector('#training-menu') as HTMLElement).hidden;
  const entries = (): string[] => [...document.querySelectorAll('#training-menu .training-row .training-name')].map((e) => e.textContent ?? '');

  it(`${TRAINING_KEY} opens and closes it; the arrows and Enter choose; Escape closes; the game hears none of it`, async () => {
    const a = fakeMode('a'), b = fakeMode('b');
    menu = installTrainingMenu({ modes: [a, b] });
    const game: string[] = [];
    const listen = (e: KeyboardEvent): void => { game.push(e.code); };
    window.addEventListener('keydown', listen);
    expect(shown()).toBe(false);
    key(TRAINING_KEY);
    expect(shown()).toBe(true);
    expect(entries()).toEqual(['Mode a', 'Mode b', 'Stop training', 'Close']);
    key('ArrowDown');
    key('KeyW');                                               // the game's walk key: the menu's, while it is open
    key('Enter');
    await Promise.resolve();
    expect(b.active()).toBe(false);                            // W moved it back up: Mode a
    expect(a.active()).toBe(true);
    expect(shown()).toBe(false);
    key(TRAINING_KEY);
    key('Escape');
    expect(shown()).toBe(false);
    expect(game).toEqual([]);
    key('KeyW');                                               // closed: the game's again
    expect(game).toEqual(['KeyW']);
    window.removeEventListener('keydown', listen);
  });

  it('ignores F4 typed into a field, and the side panel has a button that opens it', () => {
    menu = installTrainingMenu({ modes: [fakeMode('a')] });
    const field = document.createElement('input');
    document.body.append(field);
    key(TRAINING_KEY, field);
    expect(shown()).toBe(false);
    const open = document.querySelector<HTMLButtonElement>('#panel-body #training-open')!;
    expect(open.textContent).toBe(`Training (${TRAINING_KEY})`);
    open.click();
    expect(shown()).toBe(true);
  });

  it('opening lets the mouse go, and a click on a mode chooses it', async () => {
    const exit = vi.fn();
    Object.defineProperty(document, 'exitPointerLock', { value: exit, configurable: true });
    const a = fakeMode('a');
    menu = installTrainingMenu({ modes: [a] });
    menu.open();
    expect(exit).toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>('#training-menu .training-row')!.click();
    await Promise.resolve();
    expect(a.active()).toBe(true);
  });

  it('a pad: Select held then Start opens it (Start alone does not); the d-pad and Cross choose; Circle closes', async () => {
    const a = fakeMode('a'), b = fakeMode('b');
    menu = installTrainingMenu({ modes: [a, b] });
    const pad = (...down: string[]): boolean => menu!.pad(new Set(down));
    expect(pad('Start')).toBe(false);
    expect(pad()).toBe(false);
    expect(pad('Select')).toBe(false);
    expect(pad('Select', 'Start')).toBe(true);                 // the chord: the menu's, the START menu never sees it
    expect(shown()).toBe(true);
    expect(pad('Select', 'Start')).toBe(true);                 // held: open, still the menu's
    expect(pad()).toBe(true);
    expect(pad('Down')).toBe(true);
    expect(pad()).toBe(true);
    expect(pad('Cross')).toBe(true);
    await Promise.resolve();
    expect(b.active()).toBe(true);
    expect(shown()).toBe(false);
    expect(pad('Cross')).toBe(true);                           // the press that chose is held: still swallowed
    expect(pad()).toBe(false);
    pad('Select'); pad('Select', 'Start');
    expect(shown()).toBe(true);
    pad(); pad('Circle');
    expect(shown()).toBe(false);
  });

  it('a touch screen gets a button of its own that opens it; a mouse and keyboard do not', () => {
    menu = installTrainingMenu({ modes: [fakeMode('a')], touch: () => true });
    const btn = document.querySelector<HTMLButtonElement>('#training-touch')!;
    expect(btn).not.toBeNull();
    btn.click();
    expect(shown()).toBe(true);
    menu.dispose();
    menu = installTrainingMenu({ modes: [fakeMode('a')], touch: () => false });
    expect(document.querySelector('#training-touch')).toBeNull();
  });

  it('says which mode is running, and dispose takes it all away', () => {
    const a = fakeMode('a');
    menu = installTrainingMenu({ modes: [a] });
    void a.start();
    menu.open();
    expect(document.querySelector('#training-menu .training-row.on .training-name')!.textContent).toBe('Mode a');
    menu.dispose();
    menu = null;
    expect(document.querySelector('#training-menu')).toBeNull();
    expect(document.querySelector('#training-open')).toBeNull();
    key(TRAINING_KEY);
  });
});
