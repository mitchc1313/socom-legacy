import type { CollisionOwner, GridParams, WorldPoly } from '@s2u/scene';
import { encodeCommands } from '../../src/net/codec';
import type { LoopbackMatch } from '../../src/net/loopback';
import { EYE_HEIGHT } from '../../src/mover';
import { TICK_HZ, type Command } from '../../src/net/protocol';
import { cameraLook, centreClaim, faceToward } from '../../src/net/shotCone';
import { groundGrid, packGround, type SimMap } from '../../src/sim';
import type { V3 } from '../../src/aimTrainer/drills';

/** The aim trainer's tests' world: a flat square and a player who stands, or walks up to a target and shoots it. No disc. */

export const PLAYER = 1;

/** A seeded stream, so a test's draws are the same every run. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

/** A 2000-unit flat square; the SEALs' start at z = 400, the terrorists' far behind it. */
export function flat(): SimMap {
  const params: GridParams = { atomCount: 8192, posts: 16, cellDim: 200, cellsX: 10, cellsZ: 10, originX: -1000, originZ: -1000 };
  const floor: WorldPoly = {
    modelName: 'worldmodel', path: 'worldmodel/floor', region: 0, ditype: 3, material: 25, ptcount: 4, cameratype: 0,
    points: Float32Array.from([-1000, 0, 1000, 1000, 0, 1000, 1000, 0, -1000, -1000, 0, -1000]),
  };
  const owners: CollisionOwner[] = [{ modelName: 'worldmodel', path: 'worldmodel/floor0', first: 0, count: 1 }];
  const ground = packGround(params, [floor], owners);
  const slot = (side: 0 | 1, z: number) => ({
    side, index: 0, position: [0, 0, z] as [number, number, number], onFloor: true, step: side === 0 ? 2 : 6,
    facing: [0, -1] as [number, number], loc: { map: 0, x: 0, z: 0 },
  });
  return { stem: 'MP99', name: 'FLAT', ground, grid: groundGrid(ground), spawns: null, slots: [slot(0, 400), slot(1, 950)], respawns: [], notes: [] };
}

/** Standing points every 20 units over the square, as the flood of reachable ground would give on it. */
export const flatGround: V3[] = [];
for (let x = -900; x <= 900; x += 20) for (let z = -900; z <= 900; z += 20) flatGround.push([x, 0, z]);

/** The player's hands on the room: a tick with the player's command, a seat's feet, and a kill (the Forge release test's helper). */
export function player(loop: LoopbackMatch): { tick(n?: number): void; feet(id: number): V3; kill(target: number): void } {
  const room = loop.room;
  let look: { yaw: number; pitch: number } | null = null;
  const feet = (id: number): V3 => { const s = room.player(id)!.sim.walker.state; return [s.x, s.y, s.z]; };
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      const p = room.player(PLAYER);
      if (p) {
        look ??= { yaw: p.sim.walker.state.yaw, pitch: 0 };
        const cmd: Command = { seq: p.sim.seq + 1, forward: 0, right: 0, yaw: look.yaw, pitch: look.pitch, turn: 0, buttons: 0, stance: 0, weapon: 0 };
        room.binary(PLAYER, encodeCommands({ viewTick: room.tick, commands: [cmd] }));
      }
      room.step();
    }
  };
  const kill = (target: number): void => {
    const at0 = feet(target);
    room.player(PLAYER)!.sim.walker.place(at0[0], at0[1] + 20, at0[2] + 70);
    for (let i = 0; i < TICK_HZ * 8 && room.player(target)?.alive; i++) {
      const self = room.player(PLAYER)!;
      const at = feet(target);
      const body = { feet: feet(PLAYER), posture: self.sim.walker.posture, moveRoot: self.sim.moves?.rootY() ?? null, peek: self.sim.moves?.peek() ?? 0 };
      look = faceToward(body, [at[0], at[1] + 12, at[2]]);
      self.sim.allowSnap();
      const seq = self.sim.seq;
      const frame = self.cone.frame(seq);
      if (frame) {
        const point: V3 = [at[0], at[1] + 12, at[2]];
        const { eye } = cameraLook(frame);
        const claim = centreClaim(frame, [frame.feet[0], frame.feet[1] + EYE_HEIGHT, frame.feet[2]], Math.hypot(point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]));
        room.text(PLAYER, { type: 'fire', seq, from: claim.from, dir: claim.dir, eye: claim.eye, aim: claim.aim, weapon: 0, viewTick: room.tick });
      }
      tick();
    }
  };
  return { tick, feet, kill };
}
