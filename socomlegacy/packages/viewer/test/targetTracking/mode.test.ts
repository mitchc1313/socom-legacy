// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import type { Conn } from '../../../match/src/room';
import { LoopbackMatch, type LoopbackOptions } from '../../src/net/loopback';
import { freshHealth } from '../../src/net/damage';
import { PROTOCOL_VERSION, type CombatReport, type ServerEvent } from '../../src/net/protocol';
import { CLEAR_SECONDS, READY_SECONDS, SESSION_SECONDS, TrackingSession } from '../../src/targetTracking/session';
import {
  DEFAULT_TRACKING_CHOICES, installTargetTracking, readTrackingChoices, RESULTS_GUARD_MS, TARGET_TRACKING_IN_MATCH, TARGET_TRACKING_NEEDS_WALK,
  TARGET_TRACKING_SETTINGS_KEY, TRACKING_TARGET_NAME, type TargetTracking, type TargetTrackingDeps,
} from '../../src/targetTracking/mode';
import { flat, flatGround, PLAYER, player, seeded } from '../aimTrainer/fixture';

/**
 * Target tracking in the test room (TARGET_TRACKING_ADAPTATION, a browser addition with no original), on the page's own
 * offline room: real seats, the room's own damage, the panel, the overlay and the results screen. A flat map; no disc.
 */

const DT = 1 / 60;
let loop: LoopbackMatch | null = null;
let mode: TargetTracking | null = null;
let now = 0;

beforeEach(() => {
  document.body.innerHTML = '<div id="panel-body"></div>';
  now = 10_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  mode?.dispose(); loop?.stop();
  mode = null; loop = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function mount(o: Partial<TargetTrackingDeps> = {}, room: Partial<LoopbackOptions> = {}) {
  const store = new Map<string, string>();
  const listeners = new Set<(ev: ServerEvent) => void>();
  const heard: CombatReport[] = [];
  const flags = { on: false, ready: true, match: false, paused: false, busy: null as string | null };
  const camera = new PerspectiveCamera();
  mode = installTargetTracking({
    room: () => loop?.room ?? null,
    events: () => ({ on: (l) => { listeners.add(l); return () => { listeners.delete(l); }; } }),
    grid: () => null, ground: () => flatGround, sight: () => true, random: seeded(5), outfits: () => 4,
    look: () => ({ eye: [0, 17, 400], far: [0, 17, 0] }),
    bodies: () => { const t = mode!.range.list()[0]; return flags.on && t ? [{ id: t.id, distance: 200 }] : []; },
    surfaces: () => [], body: () => null, camera: () => camera,
    ready: () => flags.ready, inMatch: () => flags.match, paused: () => flags.paused, busy: () => flags.busy,
    settings: { get: (k) => store.get(k) ?? null, set: (k, v) => { store.set(k, v); } },
    ...o,
  });
  const m = mode;
  loop = new LoopbackMatch(flat(), null, {
    auto: false, launchCountdownS: 0, ...m.roomOptions(),
    soloSide: (id) => m.range.sideOf(id) ?? (id === PLAYER ? 'seal' : undefined), ...room,
  });
  const conn: Conn = {
    send: (frame) => {
      if (typeof frame !== 'string') return;
      const ev = JSON.parse(frame) as ServerEvent;
      if (ev.type === 'combat') heard.push(ev);
      for (const l of [...listeners]) l(ev);
    },
    close: () => {},
  };
  expect(loop.room.hello(PLAYER, conn, { type: 'hello', version: PROTOCOL_VERSION, name: 'TRAINEE', map: 'MP99' })).toBe(true);
  const hands = player(loop);
  const frames = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds / DT) && m.active(); i++) { hands.tick(); m.frame(DT); now += DT * 1000; }
  };
  return { mode: m, room: loop.room, hands, frames, flags, heard, store, listeners };
}
const text = (sel: string): string => document.querySelector(sel)?.textContent ?? '';
const hidden = (sel: string): boolean => (document.querySelector(sel) as HTMLElement).hidden;
const scores = (): Record<string, string> => Object.fromEntries([...document.querySelectorAll('#target-tracking-results .tt-scores div')].map((d) => [d.querySelector('dt')!.textContent!, d.querySelector('dd')!.textContent!]));

describe('the kept choices', () => {
  it('read back, and fall back field by field', () => {
    const store = (v: string | null) => ({ get: () => v });
    expect(readTrackingChoices(store(null))).toEqual(DEFAULT_TRACKING_CHOICES);
    for (const junk of ['{oops', 'null', '"text"', '{"range":"far","unlimitedAmmo":"yes"}']) expect(readTrackingChoices(store(junk))).toEqual(DEFAULT_TRACKING_CHOICES);
    expect(readTrackingChoices(store('{"range":"long","unlimitedAmmo":false}'))).toEqual({ range: 'long', unlimitedAmmo: false });
  });
});

describe('starting', () => {
  it('refuses in a match and off foot, and says why in the panel', () => {
    const r = mount();
    r.flags.match = true;
    expect(r.mode.start()).toBe(TARGET_TRACKING_IN_MATCH);
    r.flags.match = false; r.flags.ready = false;
    expect(r.mode.start()).toBe(TARGET_TRACKING_NEEDS_WALK);
    expect(text('#target-tracking-status')).toBe(TARGET_TRACKING_NEEDS_WALK);
    expect(r.mode.active()).toBe(false);
    expect(text('#target-tracking .tt-note')).toMatch(/not part of the original game/i);
  });

  it('puts one target up, lets the others go first, and hears the room only while it runs', () => {
    const yieldOthers = vi.fn();
    const r = mount({ yieldOthers });
    expect(r.listeners.size).toBe(0);
    document.querySelector<HTMLButtonElement>('#target-tracking-start')!.click();
    expect(yieldOthers).toHaveBeenCalledTimes(1);
    r.frames(1.1);
    expect(r.mode.range.list()).toHaveLength(1);
    expect(r.listeners.size).toBe(1);
    expect(hidden('#target-tracking-hud')).toBe(false);
    expect(text('#target-tracking-hud .tt-line')).toBe('Get ready: 2');
    document.querySelector<HTMLButtonElement>('#target-tracking-start')!.click();
    expect(r.mode.active()).toBe(false);
    expect(r.mode.range.list()).toHaveLength(0);
    expect(r.listeners.size).toBe(0);
    expect(hidden('#target-tracking-hud')).toBe(true);
    expect(hidden('#target-tracking-results')).toBe(true);
  });
});

describe('a session', () => {
  it('clears a target after 5 seconds on it, and a new one appears', () => {
    const r = mount();
    r.mode.start();
    r.frames(READY_SECONDS + 0.1);
    const first = r.mode.range.list()[0]!;
    r.flags.on = true;
    r.frames(CLEAR_SECONDS - 0.2);
    expect(r.mode.view().cleared).toBe(0);
    expect(r.mode.range.list()[0]!.id).toBe(first.id);
    r.frames(0.3);
    expect(r.mode.view().cleared).toBe(1);
    expect(text('#target-tracking-hud .tt-banner')).toBe('Target 1 cleared: never hit');
    r.flags.on = false;
    r.frames(0.5);
    const second = r.mode.range.list()[0]!;
    expect(Math.hypot(second.feet[0] - first.feet[0], second.feet[2] - first.feet[2])).toBeGreaterThan(1);
    expect(r.mode.view().current).toMatchObject({ n: 2, onS: 0 });
  });

  it('its targets never die, one after another, and move', () => {
    const r = mount();
    r.mode.start();
    r.frames(READY_SECONDS + 0.1);
    for (let n = 1; n <= 3; n++) {
      const t = r.mode.range.list()[0]!, p = r.room.player(t.id)!;
      expect(r.room.lobby.member(t.id)!.name).toBe(TRACKING_TARGET_NAME);   // never "(2)": the room knows a deathless seat by it
      r.hands.kill(t.id);                                                      // eight seconds of the player's best at it
      expect(p.alive).toBe(true);
      expect(p.health).toEqual(freshHealth());
      const at = p.sim.walker.state;
      expect(Math.hypot(at.x - t.feet[0], at.z - t.feet[2])).toBeGreaterThan(1);
      const view = r.mode.view();
      expect(view.current!.hits).toBeGreaterThan(3);
      expect(view.current!.killed).toBe(true);
      expect(view.kills).toBe(n - 1);                                          // not yet cleared, so not yet a kill
      r.flags.on = true; r.frames(CLEAR_SECONDS + 0.1); r.flags.on = false; r.frames(0.5);
      expect(r.mode.view()).toMatchObject({ cleared: n, kills: n });
    }
    expect(r.heard.some((h) => h.killed)).toBe(false);
    expect(r.room.player(PLAYER)!.alive).toBe(true);
  });

  it('judges "would have been killed" as the room judges a target that can die', () => {
    const r = mount({}, { deathlessSeat: undefined });                         // the same targets, mortal
    r.mode.start();
    r.frames(READY_SECONDS + 0.1);
    const id = r.mode.range.list()[0]!.id;
    const s = new TrackingSession(PLAYER);
    s.start(); s.shown(id, 0);
    for (let i = 0; i < 20; i++) s.frame(0.25, { on: false, live: true, tick: 0 });
    r.heard.length = 0;
    r.hands.kill(id);
    const piercing = (w: number | null): number => r.room.player(PLAYER)!.records.find((x) => x.id === w)?.piercing ?? 0;
    let killedAt = -1;
    r.heard.forEach((h, i) => {
      s.report(h, piercing(h.weapon));
      if (h.status !== 'applied') return;
      expect(s.targetHealth()!.hp).toEqual(h.healthAfter);
      expect(s.targetHealth()!.armour).toEqual(h.armourAfter);
      expect(s.view().current!.killed).toBe(h.killed || killedAt >= 0);
      if (h.killed && killedAt < 0) killedAt = i;
    });
    expect(killedAt).toBeGreaterThan(0);
  });

  it('ends at 90 seconds with the targets cleared, the hits, their share and the kills', () => {
    const releaseTrigger = vi.fn();
    const r = mount({ releaseTrigger });
    r.mode.start();
    r.frames(READY_SECONDS + 0.1);
    r.hands.kill(r.mode.range.list()[0]!.id);
    const { hits, shots } = r.mode.view();
    r.flags.on = true; r.frames(2 * CLEAR_SECONDS + 1); r.flags.on = false;
    r.frames(SESSION_SECONDS);
    expect(r.mode.active()).toBe(false);
    expect(r.mode.range.list()).toHaveLength(0);
    expect(releaseTrigger).toHaveBeenCalledTimes(1);
    expect(r.mode.resultsOpen()).toBe(true);
    expect(scores()).toEqual({
      'Targets cleared': '2', 'Shots hit': `${hits} of ${shots}`, 'Hit %': `${Math.round((hits / shots) * 100)}%`, 'Would have been killed': '1 of 2 cleared',
    });
    const rows = [...document.querySelectorAll('#target-tracking-results tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
    expect(rows).toHaveLength(3);
    expect(rows[0]![0]).toBe('1');
    expect(rows[0]![3]).toBe('Yes');
    expect(rows[1]!.slice(2)).toEqual(['no shots', 'No, never hit']);
    expect(rows[2]![0]).toBe('3 (not cleared)');
    expect(text('#target-tracking-status')).toMatch(/^Done: 2 targets cleared/);
  });

  it('holds the clock under a menu and off foot', () => {
    const r = mount();
    r.mode.start();
    r.frames(READY_SECONDS + 1);
    const left = r.mode.view().left;
    r.flags.paused = true; r.frames(2);
    expect(text('#target-tracking-hud .tt-line')).toBe('Paused');
    r.flags.paused = false; r.flags.ready = false; r.frames(2);
    expect(r.mode.view().left).toBe(left);
    r.flags.ready = true; r.frames(1);
    expect(r.mode.view().left).toBeCloseTo(left - 1, 3);
  });

  it('says so and holds the clock when no target can stand', () => {
    const r = mount({ ground: () => [] });
    r.mode.start();
    r.frames(READY_SECONDS + 2);
    expect(r.mode.view()).toMatchObject({ phase: 'ready', left: SESSION_SECONDS });
    expect(text('#target-tracking-hud .tt-banner')).toMatch(/No open ground/);
  });

  it('stops when another mode starts, and at a map load', () => {
    const r = mount();
    r.mode.start(); r.frames(1);
    r.flags.busy = 'the target range';
    r.frames(DT);
    expect(r.mode.active()).toBe(false);
    expect(text('#target-tracking-status')).toBe('Target tracking stopped: the target range started.');
    r.flags.busy = null;
    r.mode.start(); r.mode.reset();
    expect(r.mode.active()).toBe(false);
    expect(r.mode.range.active).toBe(false);
  });

  it('points to a target out of view', () => {
    const r = mount({ look: () => ({ eye: [0, 17, 400], far: [0, 17, 800] }) });   // looking away from the range
    r.mode.start(); r.frames(1);
    expect(hidden('#target-tracking-arrow')).toBe(false);
  });

  it('keeps the magazine full, unless told not to', () => {
    for (const unlimitedAmmo of [true, false]) {
      document.body.innerHTML = '<div id="panel-body"></div>';
      const r = mount();
      r.store.set(TARGET_TRACKING_SETTINGS_KEY, '{}');
      const box = document.querySelector<HTMLInputElement>('#target-tracking-ammo')!;
      expect(box.checked).toBe(true);
      if (!unlimitedAmmo) box.click();
      const top = vi.spyOn(r.room, 'trainerTopUp');
      r.mode.start(); r.frames(1);
      expect(top.mock.calls.length > 0).toBe(unlimitedAmmo);
      r.mode.dispose(); loop!.stop();
    }
  });
});

describe('the results screen', () => {
  const finished = () => { const r = mount(); r.mode.start(); r.frames(READY_SECONDS + SESSION_SECONDS + 1); return r; };

  it('takes no press at first: the trigger may still be going', () => {
    const r = finished();
    const again = document.querySelector<HTMLButtonElement>('.target-tracking-again')!;
    again.click();
    r.mode.pad(new Set(['Circle'])); r.mode.pad(new Set());
    expect(r.mode.resultsOpen()).toBe(true);
    expect(r.mode.active()).toBe(false);
    now += RESULTS_GUARD_MS + 1;
    again.click();
    expect(r.mode.resultsOpen()).toBe(false);
    expect(r.mode.active()).toBe(true);
    expect(r.mode.view()).toMatchObject({ phase: 'ready', cleared: 0, shots: 0 });
  });

  it('closes from the keys and the pad, and opens again from the panel', () => {
    const r = finished();
    now += RESULTS_GUARD_MS + 1;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true, cancelable: true }));
    expect(r.mode.resultsOpen()).toBe(false);
    document.querySelector<HTMLButtonElement>('#target-tracking-show')!.click();
    expect(r.mode.resultsOpen()).toBe(true);
    expect(r.mode.pad(new Set(['Circle']))).toBe(true);
    expect(r.mode.resultsOpen()).toBe(false);
    expect(r.mode.pad(new Set())).toBe(false);
  });
});

describe('the room\'s hooks', () => {
  it('stand beside the aim trainer\'s, which run as before', () => {
    const r = mount();
    const base = { combatReport: true, beforeStep: vi.fn(), beforeRoundStart: vi.fn(), trainerKeepsRound: vi.fn(() => false) };
    const o = r.mode.roomOptions(base);
    o.beforeStep!(); o.beforeRoundStart!(true);
    expect(base.beforeStep).toHaveBeenCalledTimes(1);
    expect(base.beforeRoundStart).toHaveBeenCalledWith(true);
    expect(o.trainerKeepsRound!()).toBe(false);
    r.mode.start();
    expect(o.trainerKeepsRound!()).toBe(true);
    r.mode.stop();
    base.trainerKeepsRound.mockReturnValue(true);
    expect(o.trainerKeepsRound!()).toBe(true);
    expect(o.deathlessSeat).toBe(TRACKING_TARGET_NAME);
  });
});
