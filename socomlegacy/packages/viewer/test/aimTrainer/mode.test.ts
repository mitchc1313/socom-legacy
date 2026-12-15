// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conn } from '../../../match/src/room';
import { LoopbackMatch } from '../../src/net/loopback';
import { PROTOCOL_VERSION, type CombatReport, type ServerEvent } from '../../src/net/protocol';
import type { FireEvent, FireWeapon } from '../../src/fireCore';
import { Scene, type LineSegments } from 'three';
import {
  AIM_TRAINER_IN_MATCH, AIM_TRAINER_SETTINGS_KEY, DEFAULT_CHOICES, installAimTrainer, mainWeapon, readChoices,
  type AimTrainer, type AimTrainerDeps,
} from '../../src/aimTrainer/mode';
import { DRILLS, MAX_TARGETS } from '../../src/aimTrainer/drills';
import { BESTS_KEY } from '../../src/aimTrainer/stats';
import { flat, flatGround, PLAYER, player, seeded } from './fixture';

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
      .toEqual({ ...DEFAULT_CHOICES, drill: 'duel', range: 'long', outfit: 2, unlimitedAmmo: true, feedback: false });
    expect(readChoices(store(JSON.stringify({ unlimitedGrenades: true, spray: false }))))
      .toEqual({ ...DEFAULT_CHOICES, unlimitedGrenades: true, spray: false });
    expect(readChoices(store(JSON.stringify({ unlimitedGrenades: 1, spray: 'no' })))).toEqual(DEFAULT_CHOICES);
    expect(DEFAULT_CHOICES).toMatchObject({ unlimitedGrenades: false, spray: true });
    expect(readChoices(store(JSON.stringify({ drill: 'snipe', range: 'far', outfit: -1, unlimitedAmmo: 'yes' }))))
      .toEqual(DEFAULT_CHOICES);
  });
});

describe('the kept target counts', () => {
  const store = (v: unknown) => ({ get: () => JSON.stringify(v) });
  it('are each drill\'s own by default', () => {
    expect(DEFAULT_CHOICES.targets).toEqual({
      static: DRILLS.static.targets, moving: DRILLS.moving.targets, reaction: DRILLS.reaction.targets, duel: DRILLS.duel.targets, grenades: DRILLS.grenades.targets,
    });
  });
  it('keep a whole count from one to a side\'s eight, drill by drill, and drop the rest', () => {
    expect(readChoices(store({ targets: { static: 8, moving: 99, reaction: 0, duel: 'x' } })).targets)
      .toEqual({ static: 8, moving: DRILLS.moving.targets, reaction: DRILLS.reaction.targets, duel: DRILLS.duel.targets, grenades: DRILLS.grenades.targets });
    expect(readChoices(store({ targets: { static: 2.5, duel: 4 } })).targets)
      .toEqual({ ...DEFAULT_CHOICES.targets, duel: 4 });
    expect(readChoices(store({ targets: [3] })).targets).toEqual(DEFAULT_CHOICES.targets);
    expect(MAX_TARGETS).toBe(8);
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
      room: () => loop?.room ?? null, events: () => client, grid: () => null, ground: () => flatGround, sight: () => true, random: seeded(3),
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
    const emit = (ev: ServerEvent): void => { for (const l of listeners) l(ev); };
    return { deps, hands: player(loop), emit };
  }
  /** The panel's Start/Stop (the Training menu, `../../src/training/menu`, starts it from F4 and the pad). */
  const press = (): void => { document.querySelector<HTMLButtonElement>('#aim-start')!.click(); };
  const text = (sel: string): string => document.querySelector(sel)?.textContent ?? '';

  it('puts its panel in the test room\'s side panel, labelled an addition, with the side\'s outfits', () => {
    mount();
    const panel = document.querySelector('#panel-body #aim-trainer');
    expect(panel).not.toBeNull();
    expect(text('#aim-trainer .aim-note')).toMatch(/not part of the original game/i);
    const outfits = [...document.querySelectorAll<HTMLOptionElement>('#aim-outfit option')].map((o) => o.textContent);
    expect(outfits).toEqual(['Random terrorists', 'Outfit 1 (seal_A_arc)', 'Outfit 2 (seal_B_arc)']);
    expect(text('.aim-side')).toBe('Targets are Terrorists: you play as a SEAL.');
    expect(text('#aim-start')).toBe('Start');
    expect((document.querySelector('#aim-hud') as HTMLElement).hidden).toBe(true);
  });

  it('Start starts a run; a kill reaches the numbers, the hit line and, at the stop, the bests', () => {
    const { hands } = mount();
    press();
    expect(trainer!.range.active).toBe(true);
    expect(text('#aim-start')).toBe('Stop');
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

  it('takes no key of its own: F4 is the Training menu\'s', () => {
    mount();
    globalThis.dispatchEvent(new KeyboardEvent('keydown', { code: 'F4' }));
    expect(trainer!.range.active).toBe(false);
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

  it('a count for each drill: the choice shown is the drill\'s own, kept, and the run seats that many', () => {
    const { hands } = mount();
    const count = document.querySelector<HTMLSelectElement>('#aim-count')!;
    expect([...count.options].map((o) => o.value)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(count.value).toBe(String(DRILLS.static.targets));
    count.value = '2';
    count.dispatchEvent(new Event('change'));
    expect(JSON.parse(store.get(AIM_TRAINER_SETTINGS_KEY)!).targets.static).toBe(2);
    const drill = document.querySelector<HTMLSelectElement>('#aim-drill')!;
    drill.value = 'duel';
    drill.dispatchEvent(new Event('change'));
    expect(count.value).toBe(String(DRILLS.duel.targets));    // the duel's own
    drill.value = 'static';
    drill.dispatchEvent(new Event('change'));
    expect(count.value).toBe('2');                            // the static range's, as chosen
    press();
    expect(trainer!.range.current()?.targets).toBe(2);
    hands.tick(30);
    expect(trainer!.range.list()).toHaveLength(2);
    count.value = '4';
    count.dispatchEvent(new Event('change'));                 // a change mid-run is a new run with it
    expect(trainer!.range.current()?.targets).toBe(4);
  });

  it('a run with a count of its own keeps its bests apart from the drill\'s usual count', () => {
    const { hands } = mount();
    const count = document.querySelector<HTMLSelectElement>('#aim-count')!;
    count.value = '1';
    count.dispatchEvent(new Event('change'));
    press();
    hands.tick(30);
    hands.kill(trainer!.range.list()[0]!.id);
    press();
    const keys = Object.keys(JSON.parse(store.get(BESTS_KEY) ?? '{}') as object);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^static-1\/medium\//);
    expect(text('#aim-bests')).toMatch(/Your bests: Static range \(1 target\), Medium/);
  });

  it('keeps the round going while a run is on, and hands it back when the run stops', () => {
    mount();
    const keeps = trainer!.roomOptions().trainerKeepsRound!;
    expect(keeps()).toBe(false);
    press();
    expect(keeps()).toBe(true);
    press();
    expect(keeps()).toBe(false);
  });

  it('the side switch stops the run and asks for the other side', () => {
    const { deps } = mount();
    press();
    document.querySelector<HTMLButtonElement>('#aim-swap')!.click();
    expect(trainer!.range.active).toBe(false);
    expect(deps.switchSide).toHaveBeenCalledWith('terrorist');
  });

  // ---- the spray board and practice tracers (SPRAY_BOARD_ADAPTATION)
  const M4: FireWeapon = { name: 'M4A1', id: 54, fireAnim: null, sounds: { close: null, med: null, far: null, reload: null } };
  const roundAt = (seq: number, up = 0): FireEvent => ({
    type: 'round', weapon: M4, from: [2, 15, -2], to: [0, 17 + up, -300], hit: false, rounds: 29, eye: [0, 17, 0], aim: [0, 0, -1], seq,
  });
  const fireReport = (seq: number, status: CombatReport['status'], target: number | null = null): CombatReport => ({
    type: 'combat', eventId: seq, tick: 10 + seq, round: 1, map: 'MP99', status, request: 'fire', reason: null, weapon: 54,
    attacker: { id: PLAYER, team: 'seal' }, target: target === null ? null : { id: target, team: 'terrorist' }, part: target === null ? null : 1,
    hitLocations: null, distance: 300, distanceMetres: 10, healthBefore: null, healthAfter: null, armourBefore: null, armourAfter: null,
    rawDamage: null, damageApplied: target === null ? 0 : 30, killed: false, selfDamage: false, friendlyFire: false, point: [0, 17, -300],
    direction: [0, 0, -1], hitLocation: null, hitLocationNames: [], struckPartHealthChange: null, totalBodyPartHealthChange: null, seq,
  });
  function sprayRig(o: Partial<AimTrainerDeps> = {}) {
    const rounds = new Set<(e: FireEvent) => void>();
    const scene = new Scene();
    const rig = mount({
      fire: () => ({ subscribe: (l) => { rounds.add(l); return () => rounds.delete(l); } }),
      scene: () => scene, aimState: () => ({ size: 10, target: 10, floor: 10, stance: 'stand' }), ...o,
    });
    const fire = (e: FireEvent): void => { for (const l of rounds) l(e); };
    const tracers = () => scene.getObjectByName('aim-trainer-tracers') as LineSegments | undefined;
    return { ...rig, fire, scene, tracers, listening: () => rounds.size };
  }
  const click = (sel: string): void => document.querySelector<HTMLButtonElement>(sel)!.click();

  it('the spray board: each round the page fires is placed, numbered and judged, with a practice tracer for it', () => {
    const { fire, emit, tracers, hands } = sprayRig();
    expect(document.querySelector<HTMLInputElement>('#aim-spray-on')!.checked).toBe(true);
    fire(roundAt(1));                                         // no run: nothing
    expect(document.querySelectorAll('#aim-spray .aim-dot')).toHaveLength(0);
    click('#aim-start');
    hands.tick(30);
    const target = trainer!.range.list()[0]!.id;
    fire(roundAt(2));
    fire(roundAt(3, 5));
    expect(document.querySelectorAll('#aim-spray .aim-dot')).toHaveLength(2);
    expect([...document.querySelectorAll('#aim-spray .aim-n')].map((t) => t.textContent)).toEqual(['1', '2']);
    expect(tracers()!.geometry.drawRange.count).toBe(4);
    emit(fireReport(3, 'applied', target));
    emit(fireReport(2, 'miss'));
    expect(document.querySelectorAll('#aim-spray .aim-dot.hit')).toHaveLength(1);
    expect(text('#aim-spray-line')).toBe('Last spray: 2 rounds · 0 before the crosshair settled · 0 while moving or turning');
    expect(text('#aim-fired')).toMatch(/Standing\s*2\s*50%/);
    click('#aim-start');                                       // stop: the tracers go out, the board's numbers stay in the panel
    expect(tracers()!.geometry.drawRange.count).toBe(0);
    expect(text('#aim-fired')).toMatch(/Standing\s*2\s*50%/);
  });

  it('the spray option off: no board, no practice tracers, nothing read from the gun', () => {
    const { fire, tracers, listening } = sprayRig();
    const box = document.querySelector<HTMLInputElement>('#aim-spray-on')!;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(JSON.parse(store.get(AIM_TRAINER_SETTINGS_KEY)!).spray).toBe(false);
    click('#aim-start');
    fire(roundAt(1));
    expect(listening()).toBe(0);
    expect(document.querySelectorAll('#aim-spray .aim-dot')).toHaveLength(0);
    expect(tracers()?.geometry.drawRange.count ?? 0).toBe(0);
    expect((document.querySelector('#aim-spray') as HTMLElement).hidden).toBe(true);
  });

  // ---- grenades at the range (AIM_TRAINER_GRENADES_ADAPTATION)
  const blastReport = (target: number, damage: number, killed: boolean, tick = 50): CombatReport => ({
    ...fireReport(1, 'applied', target), request: 'blast', weapon: 121, tick, damageApplied: damage, killed, part: null, direction: null, seq: undefined,
  });

  it('a blast of the player\'s on targets: one line for the throw, the run\'s grenade numbers, and the take told on', () => {
    const { emit, hands } = mount();
    const told: unknown[] = [];
    trainer!.onBlast((o) => told.push(o));
    click('#aim-start');
    hands.tick(30);
    const [a, b] = trainer!.range.list().map((t) => t.id);
    emit(blastReport(a!, 60, true));
    emit(blastReport(b!, 27, false));
    expect(text('#aim-hud .aim-hit')).toBe('M67: 2 hit · 87 dmg · 1 kill');
    expect(told).toHaveLength(2);
    expect(told[0]).toMatchObject({ target: a, damage: 60, killed: true, weapon: 'M67' });
    expect(text('#aim-stats')).toMatch(/Grenades: 1 went off on targets · 2 hit · 87 dmg · 1 kill · most in one 2/);
    click('#aim-start');                                       // a run of grenades alone still ends with its line
    expect(text('#aim-hud .aim-banner')).toMatch(/Grenades: 1 went off on targets/);
  });

  it('start with choices: the menu\'s grenades at the range is the grenade drill with the pouch kept full', () => {
    mount();
    expect(trainer!.start({ drill: 'grenades', unlimitedGrenades: true })).toBe(true);
    expect(trainer!.range.current()).toMatchObject({ drill: 'grenades', unlimitedGrenades: true });
    expect(JSON.parse(store.get(AIM_TRAINER_SETTINGS_KEY)!)).toMatchObject({ drill: 'grenades', unlimitedGrenades: true });
    expect(document.querySelector<HTMLInputElement>('#aim-grenades')!.checked).toBe(true);
    trainer!.stop();
  });

  it('a start lets the modes that stand the offline room down go first', () => {
    const yieldOthers = vi.fn();
    mount({ yieldOthers });
    press();
    expect(yieldOthers).toHaveBeenCalledTimes(1);
    expect(trainer!.range.active).toBe(true);
  });

  it('start refuses in a networked match and names why', () => {
    mount({ inMatch: () => true });
    expect(trainer!.start()).toBe(AIM_TRAINER_IN_MATCH);
    expect(trainer!.range.active).toBe(false);
  });
});
