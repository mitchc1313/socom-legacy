import { describe, expect, it } from 'vitest';
import type { V3 } from '../../src/aimTrainer/drills';
import {
  boardScale, classifyAim, offsetDegrees, SPRAY_BOARD_ADAPTATION, SPRAY_GAP_S, SPRAY_MAX_ROUNDS, SprayBoard, type AimSample, type RoundSample,
} from '../../src/aimTrainer/spray';
import { PracticeTracers, TRACER_LIFE_S, tracerColour } from '../../src/aimTrainer/tracers';

/**
 * The aim trainer's spray board and practice tracers (SPRAY_BOARD_ADAPTATION, a browser addition with no original): each
 * round the player fires drawn where it went against the crosshair, read with the crosshair's own numbers at the round
 * (`../../src/accuracy`: its size, the size it was heading for, the stance's floor), and the room's verdict joined on.
 */

const rad = (d: number): number => (d * Math.PI) / 180;
/** A unit direction `right` degrees right and `up` degrees up of looking down -z. */
const dirOf = (right: number, up: number): V3 => {
  const x = Math.tan(rad(right)), y = Math.tan(rad(up));
  const n = Math.hypot(x, y, 1);
  return [x / n, y / n, -1 / n];
};
const settledStand: AimSample = { size: 10, target: 10, floor: 10, stance: 'stand' };
const round = (time: number, right: number, up: number, o: Partial<RoundSample> = {}): RoundSample => {
  const d = dirOf(right, up);
  return {
    time, weapon: 'M4A1', eye: [0, 17, 0], aim: [0, 0, -1], from: [2, 15, -2], to: [d[0] * 300, 17 + d[1] * 300, d[2] * 300], aimState: settledStand, ...o,
  };
};

it('labels itself an addition that leaves the game\'s own tracers alone', () => {
  expect(SPRAY_BOARD_ADAPTATION).toMatch(/no original/);
  expect(SPRAY_BOARD_ADAPTATION).toMatch(/own tracers/);
});

describe('a round\'s place against the crosshair', () => {
  it('reads degrees right and up of the look', () => {
    const [x, y] = offsetDegrees([0, 0, -1], dirOf(2, -1));
    expect(x).toBeCloseTo(2, 6);
    expect(y).toBeCloseTo(-1, 6);
  });
  it('is the same whichever way the player faces', () => {
    const yaw = rad(70);
    const turn = (v: V3): V3 => [v[0] * Math.cos(yaw) + v[2] * Math.sin(yaw), v[1], -v[0] * Math.sin(yaw) + v[2] * Math.cos(yaw)];
    const [x, y] = offsetDegrees(turn([0, 0, -1]), turn(dirOf(-1.5, 0.75)));
    expect(x).toBeCloseTo(-1.5, 6);
    expect(y).toBeCloseTo(0.75, 6);
  });
});

describe('the crosshair at the round', () => {
  it('settled at its floor and still: neither early nor moving', () => {
    expect(classifyAim(settledStand)).toEqual({ settled: true, moving: false, bloom: 1, stance: 'stand' });
  });
  it('still opening from the last round: fired before it settled', () => {
    expect(classifyAim({ size: 18, target: 10, floor: 10, stance: 'crouch' })).toEqual({ settled: false, moving: false, bloom: 1.8, stance: 'crouch' });
  });
  it('heading over its floor: the body was moving or turning', () => {
    expect(classifyAim({ size: 14, target: 25, floor: 10, stance: 'stand' })).toMatchObject({ settled: false, moving: true });
  });
  it('none known: nothing claimed', () => {
    expect(classifyAim(null)).toEqual({ settled: null, moving: null, bloom: null, stance: null });
  });
});

describe('the spray board', () => {
  it('places each round against the look it was fired on: a look that followed the round puts it on the centre', () => {
    const b = new SprayBoard();
    const d = dirOf(1, 2);
    b.round(round(0, 1, 2, { aim: d }));
    expect(b.current()!.dots[0]!.x).toBeCloseTo(0, 6);
    expect(b.current()!.dots[0]!.y).toBeCloseTo(0, 6);
    b.round(round(0.1, 1, 2));
    expect(b.current()!.dots[1]!.x).toBeCloseTo(1, 6);
    b.round(round(0.2, 0, 0, { aim: undefined }));
    expect(b.current()!.dots).toHaveLength(2);
  });

  it('numbers a string\'s rounds, and starts a new string after a pause or a new gun', () => {
    const b = new SprayBoard();
    b.round(round(0, 0, 0));
    b.round(round(0.1, 0.2, 0.5));
    b.round(round(0.2, -0.1, 1.1));
    expect(b.current()!.dots.map((d) => d.n)).toEqual([1, 2, 3]);
    expect(b.current()!.dots[2]!.y).toBeCloseTo(1.1, 6);
    b.round(round(0.2 + SPRAY_GAP_S + 0.01, 0, 0));
    expect(b.current()!.dots).toHaveLength(1);
    expect(b.previous()!.dots).toHaveLength(3);
    b.round(round(0.8, 0, 0, { weapon: 'M14' }));
    expect(b.current()!.weapon).toBe('M14');
    expect(b.previous()!.weapon).toBe('M4A1');
  });

  it('keeps a string to its most rounds', () => {
    const b = new SprayBoard();
    for (let i = 0; i < SPRAY_MAX_ROUNDS + 10; i++) b.round(round(i * 0.05, 0, i * 0.1));
    expect(b.current()!.dots).toHaveLength(SPRAY_MAX_ROUNDS);
    expect(b.current()!.count).toBe(SPRAY_MAX_ROUNDS + 10);
  });

  it('joins the room\'s verdict to its round by command (each pellet in turn), and counts it by stance, motion and settle', () => {
    const b = new SprayBoard();
    b.round(round(0, 0, 0, { seq: 5 }));
    b.round(round(0.1, 0, 0.4, { seq: 6, aimState: { size: 16, target: 10, floor: 10, stance: 'stand' } }));
    b.round(round(0.2, 0, 0.8, { seq: 7, aimState: { size: 12, target: 30, floor: 8, stance: 'crouch' } }));
    b.verdict({ seq: 6, hit: false });
    b.verdict({ seq: 5, hit: true });
    b.verdict({ seq: 7, hit: true });
    expect(b.current()!.dots.map((d) => d.hit)).toEqual([true, false, true]);
    const k = b.buckets();
    expect(k.stand).toEqual({ shots: 2, hits: 1 });
    expect(k.crouch).toEqual({ shots: 1, hits: 1 });
    expect(k.prone).toEqual({ shots: 0, hits: 0 });
    expect(k.settled).toEqual({ shots: 1, hits: 1 });
    expect(k.early).toEqual({ shots: 2, hits: 1 });
    expect(k.still).toEqual({ shots: 2, hits: 1 });
    expect(k.moving).toEqual({ shots: 1, hits: 1 });
  });

  it('a refused round is dropped without counting; a verdict with no command takes the oldest round waiting', () => {
    const b = new SprayBoard();
    b.round(round(0, 0, 0, { seq: 1 }));
    b.round(round(0.1, 0, 0));
    b.drop(1);
    b.verdict({ hit: true });
    expect(b.current()!.dots.map((d) => d.hit)).toEqual([null, true]);
    expect(b.buckets().stand).toEqual({ shots: 1, hits: 1 });
  });

  it('a second report on the same round (it went through two bodies) can only turn its miss into a hit', () => {
    const b = new SprayBoard();
    b.round(round(0, 0, 0, { seq: 9 }));
    b.round(round(0.1, 0, 0, { seq: 10 }));
    b.verdict({ seq: 9, hit: false });
    b.verdict({ seq: 9, hit: true });
    b.verdict({ seq: 9, hit: false });
    expect(b.current()!.dots.map((d) => d.hit)).toEqual([true, null]);
    expect(b.buckets().stand).toEqual({ shots: 1, hits: 1 });
  });

  it('sums up the string: rounds, those before the crosshair settled, those while moving', () => {
    const b = new SprayBoard();
    b.round(round(0, 0, 0));
    b.round(round(0.1, 0, 0.3, { aimState: { size: 20, target: 10, floor: 10, stance: 'stand' } }));
    b.round(round(0.2, 0, 0.6, { aimState: { size: 20, target: 40, floor: 10, stance: 'stand' } }));
    expect(b.line()).toBe('Last spray: 3 rounds · 2 before the crosshair settled · 1 while moving or turning');
    b.reset();
    expect(b.current()).toBeNull();
    expect(b.line()).toBe('');
  });
});

describe('the board\'s scale', () => {
  it('fits the farthest round, in half degrees, never under one', () => {
    expect(boardScale([])).toBe(1);
    expect(boardScale([{ x: 0.2, y: 0.3 }])).toBe(1);
    expect(boardScale([{ x: -1.3, y: 0.3 }])).toBe(1.5);
    expect(boardScale([{ x: 0.1, y: 2.6 }])).toBe(3);
  });
});

describe('practice tracers', () => {
  it('draw every round from where it left to where it ended, and fade out', () => {
    const t = new PracticeTracers();
    t.add([0, 0, 0], [0, 0, -100], 1);
    t.add([0, 0, 0], [10, 0, -100], 2);
    expect(t.live()).toBe(2);
    const pos = t.object.geometry.getAttribute('position');
    expect([pos.getX(2), pos.getY(2), pos.getZ(2), pos.getX(3), pos.getZ(3)]).toEqual([0, 0, 0, 10, -100]);
    expect(t.object.geometry.drawRange.count).toBe(4);
    t.frame(TRACER_LIFE_S / 2);
    expect(t.live()).toBe(2);
    t.frame(TRACER_LIFE_S / 2 + 0.01);
    expect(t.live()).toBe(0);
    expect(t.object.geometry.drawRange.count).toBe(0);
    t.dispose();
  });

  it('colour each round by its place in the string: the first pale, the later ones redder', () => {
    const [r1, g1, b1] = tracerColour(1), [r9, g9] = tracerColour(9), [r20, g20] = tracerColour(20);
    expect(r1).toBeGreaterThan(0.9);
    expect(g1).toBeGreaterThan(g9);
    expect(g9).toBeGreaterThan(g20);
    expect(b1).toBeGreaterThan(0);
    expect(r9).toBeGreaterThan(0.9);
    expect(r20).toBeGreaterThan(0.9);
  });

  it('keep the newest when more are lit than the pool holds; clear lets them all go', () => {
    const t = new PracticeTracers(4);
    for (let i = 0; i < 6; i++) t.add([0, 0, 0], [i, 0, -50], i + 1);
    expect(t.live()).toBe(4);
    t.clear();
    expect(t.live()).toBe(0);
    t.dispose();
  });
});
