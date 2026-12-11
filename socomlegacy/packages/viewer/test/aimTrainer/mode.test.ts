// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conn } from '../../../match/src/room';
import { LoopbackMatch } from '../../src/net/loopback';
import { PROTOCOL_VERSION, type ServerEvent } from '../../src/net/protocol';
import {
  AIM_TRAINER_IN_MATCH, AIM_TRAINER_KEY, AIM_TRAINER_SETTINGS_KEY, DEFAULT_CHOICES, installAimTrainer, mainWeapon, readChoices,
  type AimTrainer, type AimTrainerDeps,
} from '../../src/aimTrainer/mode';
import { BESTS_KEY } from '../../src/aimTrainer/stats';
import { flat, flatGround, PLAYER, player } from './fixture';

/**
 * The aim trainer's panel, overlay and key (`AIM_TRAINER_ADAPTATION`): the test room's offline room made with the
 * trainer's hooks, the player's own client hearing the room's combat reports, the panel and overlay reading them.
 */

describe('the kept choices', () => {
  const store = (v: string | null) => ({ get: () => v });
  it('reads none or junk as the defaults', () => {
    expect(readChoices(store(null))).toEqual(DEFAULT_CHOICES);
    expect(readChoices(store('{oops'))).toEqual(DEFAULT_CHOICES);
    expect(readChoices(store('"text"'))).toEqual(DEFAULT_CHOICES);
  });
  it('keeps each valid field and drops each invalid one', () => {
    expect(readChoices(store(JSON.stringify({ drill: 'duel', range: 'long', outfit: 2, unlimitedAmmo: true, feedback: false }))))
      .toEqual({ drill: 'duel', range: 'long', outfit: 2, unlimitedAmmo: true, feedback: false });
    expect(readChoices(store(JSON.stringify({ drill: 'snipe', range: 'far', outfit: -1, unlimitedAmmo: 'yes' }))))
      .toEqual(DEFAULT_CHOICES);
  });
});

describe('the gun a run counts its best against', () => {
  it('is the one fired most', () => {
    expect(mainWeapon([])).toBeNull();
    expect(mainWeapon([{ weapon: 'M4A1', shots: 3 }, { weapon: 'M14', shots: 9 }])).toBe('M14');
  });
});

describe('the trainer in the test room', () => {
  let loop: LoopbackMatch | null = null;
  let trainer: AimTrainer | null = null;
  let store: Map<string, string>;

  beforeEach(() => {
    document.body.innerHTML = '<div id="panel-body"></div>';
    store = new Map();
    vi.stubGlobal('requestAnimationFrame', () => 1);
  });
  afterEach(() => {
    trainer?.stop(); loop?.stop();
    trainer = null; loop = null;
    vi.unstubAllGlobals();
  });

  /** The page's offline room with the trainer's hooks; the player's client a list of the room's events. */
  function mount(o: Partial<AimTrainerDeps> = {}) {
    const listeners = new Set<(ev: ServerEvent) => void>();
    const client = { on: (l: (ev: ServerEvent) => void) => { listeners.add(l); return () => listeners.delete(l); } };
    const deps: AimTrainerDeps = {
      room: () => loop?.room ?? null, events: () => client, grid: () => null, ground: () => flatGround, sight: () => true,
      outfits: () => ['seal_A_arc', 'seal_B_arc'], playerSide: () => 'seal', switchSide: vi.fn(), inMatch: () => false,
      settings: { get: (k) => store.get(k) ?? null, set: (k, v) => { store.set(k, v); } },
      ...o,
    };
    trainer = installAimTrainer(deps);
    const t = trainer;
    loop = new LoopbackMatch(flat(), null, {
      auto: false, launchCountdownS: 0, ...t.roomOptions(),
      soloSide: (id) => t.range.sideOf(id) ?? (id === PLAYER ? 'seal' : undefined),
    });
    const conn: Conn = { send: (frame) => { if (typeof frame === 'string') for (const l of listeners) l(JSON.parse(frame) as ServerEvent); }, close: () => {} };
    expect(loop.room.hello(PLAYER, conn, { type: 'hello', version: PROTOCOL_VERSION, name: 'TRAINEE', map: 'MP99' })).toBe(true);
    return { deps, hands: player(loop) };
  }
  const press = (): void => { globalThis.dispatchEvent(new KeyboardEvent('keydown', { code: AIM_TRAINER_KEY })); };
  const text = (sel: string): string => document.querySelector(sel)?.textContent ?? '';

  it('puts its panel in the test room\'s side panel, labelled an addition, with the side\'s outfits', () => {
    mount();
    const panel = document.querySelector('#panel-body #aim-trainer');
    expect(panel).not.toBeNull();
    expect(text('#aim-trainer .aim-note')).toMatch(/not part of the original game/i);
    const outfits = [...document.querySelectorAll<HTMLOptionElement>('#aim-outfit option')].map((o) => o.textContent);
    expect(outfits).toEqual(['Random terrorists', 'Outfit 1 (seal_A_arc)', 'Outfit 2 (seal_B_arc)']);
    expect(text('.aim-side')).toBe('Targets are Terrorists: you play as a SEAL.');
    expect(text('#aim-start')).toBe(`Start (${AIM_TRAINER_KEY})`);
    expect((document.querySelector('#aim-hud') as HTMLElement).hidden).toBe(true);
  });

  it(`${AIM_TRAINER_KEY} starts a run; a kill reaches the numbers, the hit line and, at the stop, the bests`, () => {
    const { hands } = mount();
    press();
    expect(trainer!.range.active).toBe(true);
    expect(text('#aim-start')).toBe(`Stop (${AIM_TRAINER_KEY})`);
    hands.tick(30);
    const target = trainer!.range.list()[0]!.id;
    hands.kill(target);
    expect(text('#aim-hud .aim-hit')).toMatch(/KILL/);
    press();                                                // stop: the run's bests are kept
    expect(trainer!.range.active).toBe(false);
    expect(text('#aim-stats')).toMatch(/Kills 1/);
    expect(text('#aim-hud .aim-hit')).toMatch(/KILL/);
    const bests = JSON.parse(store.get(BESTS_KEY) ?? '{}') as Record<string, { kills: number }>;
    const keys = Object.keys(bests);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^static\/medium\//);
    expect(bests[keys[0]!]!.kills).toBe(1);
    expect(text('#aim-bests')).toMatch(/Your bests/);
    expect(text('#aim-hud .aim-banner')).toMatch(/New best/);
  });

  it('refuses to start in a networked match, and says why', () => {
    mount({ inMatch: () => true });
    press();
    expect(trainer!.range.active).toBe(false);
    expect(text('#aim-status')).toBe(AIM_TRAINER_IN_MATCH);
  });

  it('keeps a changed choice for the next visit, and a change mid-run starts a new run with it', () => {
    mount();
    press();
    const drill = document.querySelector<HTMLSelectElement>('#aim-drill')!;
    drill.value = 'reaction';
    drill.dispatchEvent(new Event('change'));
    expect(JSON.parse(store.get(AIM_TRAINER_SETTINGS_KEY)!).drill).toBe('reaction');
    expect(trainer!.range.current()?.drill).toBe('reaction');
    expect(text('.aim-blurb')).toMatch(/60 seconds/);
  });

  it('the side switch stops the run and asks for the other side', () => {
    const { deps } = mount();
    press();
    document.querySelector<HTMLButtonElement>('#aim-swap')!.click();
    expect(trainer!.range.active).toBe(false);
    expect(deps.switchSide).toHaveBeenCalledWith('terrorist');
  });
});
