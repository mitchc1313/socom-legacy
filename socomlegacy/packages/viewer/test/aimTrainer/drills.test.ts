import { describe, expect, it } from 'vitest';
import {
  AIM_TRAINER_ADAPTATION, chooseTargetPoint, DRILL_ORDER, DRILLS, MAX_TARGETS, newMotion, openingStance, RANGE_ORDER, RANGES, stepMotion,
  targetCount, UNITS_PER_METRE, yawGap, yawToward, type Motion, type V3,
} from '../../src/aimTrainer/drills';

/**
 * The aim trainer's drills (`AIM_TRAINER_ADAPTATION`, a browser addition with no original): the drill and range tables,
 * where a target may stand, and how a moving target moves. Pure: no room, no page.
 */

/** A seeded stream, so a test's draws are the same every run. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

/** Ground every 20 units over a 2000-unit square, as a flat map's flood would give. */
const flatGround: V3[] = [];
for (let x = -1000; x <= 1000; x += 20) for (let z = -1000; z <= 1000; z += 20) flatGround.push([x, 0, z]);

describe('the tables', () => {
  it('labels itself a browser addition', () => {
    expect(AIM_TRAINER_ADAPTATION).toMatch(/browser/i);
  });

  it('has the five drills, in order, with the shape each asks for', () => {
    expect(DRILL_ORDER).toEqual(['static', 'moving', 'reaction', 'duel', 'grenades']);
    expect(DRILLS.static).toMatchObject({ moves: false, firesBack: false, seconds: null });
    expect(DRILLS.moving).toMatchObject({ moves: true, firesBack: false, seconds: null });
    expect(DRILLS.reaction).toMatchObject({ targets: 1, firesBack: false, seconds: 60 });
    expect(DRILLS.duel).toMatchObject({ moves: true, firesBack: true, seconds: null });
    expect(DRILLS.grenades).toMatchObject({ moves: false, firesBack: false, seconds: null });   // AIM_TRAINER_GRENADES_ADAPTATION
    for (const id of DRILL_ORDER) {
      const d = DRILLS[id];
      expect(d.id).toBe(id);
      expect(d.targets).toBeGreaterThan(0);
      expect(d.targets).toBeLessThanOrEqual(7);            // a side holds 8 seats; the trainer leaves room
      expect(d.respawnTicks[0]).toBeLessThanOrEqual(d.respawnTicks[1]);
      expect(d.name.length).toBeGreaterThan(0);
    }
  });

  it('has the target tracking mode\'s drill, never the panel\'s: one moving target who does not shoot, the next at once', () => {
    expect(DRILLS.tracking).toMatchObject({ id: 'tracking', targets: 1, moves: true, firesBack: false, seconds: null });
    expect(DRILLS.tracking.respawnTicks[1]).toBeLessThanOrEqual(30);
    expect(DRILL_ORDER as readonly string[]).not.toContain('tracking');
  });

  it('has distance bands in metres that do not overlap, and a mixed band', () => {
    expect(RANGE_ORDER).toEqual(['close', 'medium', 'long', 'extreme', 'mixed']);
    const ordered = (['close', 'medium', 'long', 'extreme'] as const).map((r) => RANGES[r].metres);
    for (let i = 1; i < ordered.length; i++) expect(ordered[i]![0]).toBe(ordered[i - 1]![1]);
    expect(RANGES.mixed.metres[0]).toBe(RANGES.close.metres[0]);
    expect(UNITS_PER_METRE).toBe(10);
  });
});

describe('how many targets', () => {
  it('the drill\'s own without a choice; a choice held to one and a side\'s eight seats, a whole number', () => {
    for (const d of DRILL_ORDER) expect(targetCount(d)).toBe(DRILLS[d].targets);
    expect(MAX_TARGETS).toBe(8);
    expect(targetCount('static', 3)).toBe(3);
    expect(targetCount('static', 20)).toBe(MAX_TARGETS);
    expect(targetCount('duel', 0)).toBe(1);
    expect(targetCount('duel', -4)).toBe(1);
    expect(targetCount('moving', 2.6)).toBe(3);
    expect(targetCount('moving', Number.NaN)).toBe(DRILLS.moving.targets);
  });
  it('every drill\'s own count is one a player can choose', () => {
    for (const d of DRILL_ORDER) { expect(DRILLS[d].targets).toBeGreaterThanOrEqual(1); expect(DRILLS[d].targets).toBeLessThanOrEqual(MAX_TARGETS); }
  });
});

describe('yaw', () => {
  it('follows the look convention: yaw 0 looks down -z, 90 down -x', () => {
    expect(yawToward([0, 0, 0], [0, 0, -100])).toBeCloseTo(0);
    expect(yawToward([0, 0, 0], [-100, 0, 0])).toBeCloseTo(90);
    expect(yawToward([0, 0, 0], [100, 0, 0])).toBeCloseTo(270);
  });

  it('measures the short way round', () => {
    expect(yawGap(350, 10)).toBeCloseTo(20);
    expect(yawGap(10, 350)).toBeCloseTo(20);
    expect(yawGap(90, 270)).toBeCloseTo(180);
  });
});

describe('where a target stands', () => {
  const lane = { feet: [0, 0, 0] as V3, yaw: 0 };   // looking down -z

  it('picks a point in the band, inside the arc ahead, in sight', () => {
    const random = seeded(3);
    for (let i = 0; i < 50; i++) {
      const p = chooseTargetPoint({ candidates: flatGround, lane, metres: [15, 35], arcDeg: 30, occupied: [], separation: 30, visible: () => true, random });
      expect(p).not.toBeNull();
      const d = Math.hypot(p![0], p![2]) / UNITS_PER_METRE;
      expect(d).toBeGreaterThanOrEqual(15);
      expect(d).toBeLessThanOrEqual(35);
      expect(yawGap(yawToward(lane.feet, p!), lane.yaw)).toBeLessThanOrEqual(30);
    }
  });

  it('keeps away from the targets already standing', () => {
    const random = seeded(9);
    const occupied: V3[] = [];
    for (let i = 0; i < 6; i++) {
      const p = chooseTargetPoint({ candidates: flatGround, lane, metres: [15, 35], arcDeg: 40, occupied, separation: 40, visible: () => true, random });
      expect(p).not.toBeNull();
      for (const o of occupied) expect(Math.hypot(p![0] - o[0], p![2] - o[2])).toBeGreaterThanOrEqual(40);
      occupied.push(p!);
    }
  });

  it('never picks a point out of sight, and gives up (null) when nothing qualifies', () => {
    const random = seeded(4);
    const visible = (p: V3): boolean => p[0] > 0;   // a wall hides the left half
    for (let i = 0; i < 30; i++) {
      const p = chooseTargetPoint({ candidates: flatGround, lane, metres: [15, 35], arcDeg: 40, occupied: [], separation: 30, visible, random });
      expect(p![0]).toBeGreaterThan(0);
    }
    expect(chooseTargetPoint({ candidates: flatGround, lane, metres: [15, 35], arcDeg: 40, occupied: [], separation: 30, visible: () => false, random })).toBeNull();
    expect(chooseTargetPoint({ candidates: [], lane, metres: [15, 35], arcDeg: 40, occupied: [], separation: 30, visible: () => true, random })).toBeNull();
  });

  it('keeps to a floor near the player\'s, so a target never stands on a far roof or in a pit', () => {
    const random = seeded(5);
    const stacked: V3[] = flatGround.map((p) => [p[0], p[0] > 0 ? 200 : 0, p[2]]);   // the right half 20 m up
    for (let i = 0; i < 30; i++) {
      const p = chooseTargetPoint({ candidates: stacked, lane, metres: [15, 35], arcDeg: 40, occupied: [], separation: 30, visible: () => true, random });
      expect(p![1]).toBe(0);
    }
  });
});

describe('a target\'s opening stance', () => {
  it('a static target stands, crouches or lies prone; the others start standing', () => {
    const random = seeded(11);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) seen.add(openingStance('static', random));
    expect([...seen].sort()).toEqual([0, 1, 2]);
    for (const d of ['moving', 'reaction', 'duel'] as const) expect(openingStance(d, random)).toBe(0);
  });

  it('a grenade target stands, crouches or lies prone too, more often low than a static one', () => {
    const random = seeded(11);
    const n = { static: [0, 0, 0], grenades: [0, 0, 0] };
    for (let i = 0; i < 2000; i++) { n.static[openingStance('static', random)]!++; n.grenades[openingStance('grenades', random)]!++; }
    expect(n.grenades.every((c) => c > 0)).toBe(true);
    expect(n.grenades[0]!).toBeLessThan(n.static[0]!);
  });
});

describe('how a moving target moves', () => {
  it('strafes both ways, pauses, changes stance and peeks over a minute', () => {
    const random = seeded(21);
    let m = newMotion();
    const strafes = new Set<number>(), stances = new Set<number>(), leans = new Set<number>();
    for (let t = 0; t < 60 * 60; t++) {
      m = stepMotion(m, t, 0, 40, random);
      strafes.add(m.strafe); stances.add(m.stance); leans.add(m.lean);
    }
    expect([...strafes].sort()).toEqual([-1, 0, 1]);
    expect(stances.has(1)).toBe(true);
    expect(leans.size).toBeGreaterThan(1);
  });

  it('turns back toward its post once it has strayed past the tether (its stance held, so it stands)', () => {
    const random = seeded(2);
    let m: Motion = { ...newMotion(), strafe: 1, strafeUntil: 1000, stanceUntil: 1000 };
    m = stepMotion(m, 10, 45, 40, random);
    expect(m.strafe).toBe(-1);
    let n: Motion = { ...newMotion(), strafe: -1, strafeUntil: 1000, stanceUntil: 1000 };
    n = stepMotion(n, 10, -45, 40, random);
    expect(n.strafe).toBe(1);
    // inside the tether a strafe runs on to its own end
    let k: Motion = { ...newMotion(), strafe: 1, strafeUntil: 1000, stanceUntil: 1000 };
    k = stepMotion(k, 10, 20, 40, random);
    expect(k.strafe).toBe(1);
  });

  it('does not strafe or peek while prone', () => {
    const random = seeded(8);
    let m = newMotion();
    for (let t = 0; t < 60 * 120; t++) {
      m = stepMotion(m, t, 0, 40, random);
      if (m.stance === 2) { expect(m.strafe).toBe(0); expect(m.lean).toBe(0); }
    }
  });
});

describe('a group\'s next target (AIM_TRAINER_GRENADES_ADAPTATION)', () => {
  it('stands within the group\'s reach of one already standing, and still apart from it', () => {
    const flatGround: V3[] = [];
    for (let x = -600; x <= 600; x += 10) for (let z = -600; z <= 600; z += 10) flatGround.push([x, 0, z]);
    const lane = { feet: [0, 0, 0] as V3, yaw: 0 };
    const random = seeded(5);
    const first: V3 = [0, 0, -200];
    for (let i = 0; i < 40; i++) {
      const p = chooseTargetPoint({
        candidates: flatGround, lane, metres: [5, 35], arcDeg: 40, occupied: [first], separation: 20, near: [first], within: 50,
        visible: () => true, random,
      })!;
      const d = Math.hypot(p[0] - first[0], p[2] - first[2]);
      expect(d).toBeGreaterThanOrEqual(20);
      expect(d).toBeLessThanOrEqual(50);
    }
  });
});
