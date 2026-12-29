/**
 * The aim trainer's targets in the page's own offline room (`./drills` `AIM_TRAINER_ADAPTATION`, a browser addition with
 * no original).
 *
 * What stays the room's: each target is a seat of the room, seated where the trainer asks by the room's own release row
 * (`Room.seatRuleRelease`, the Forge's NPC releases' path, `../forge/npcs` `forgePlayNpcSeats`), on the side opposite the
 * player, wearing one of the map's own ARMORY outfits for that side (the hello's `types`). It is hit on its own volumes,
 * hurt, killed and scored by the room's damage model; it moves through the room's mover by the commands any seat sends
 * (`Room.binary`), turns no faster than the stick's law (`../net/botAim` `lookStep`), and a duel target's rounds are
 * `fire` requests the room judges like the player's (`Room.text`). The trainer never writes a body's health or place.
 *
 * What is the trainer's own: where a target stands (`chooseTargetPoint`, ahead of where the range was set up), how a
 * moving one moves (`stepMotion`), a duel target's timing and aim error, the replacement of a killed target, and freeing
 * its seat. In classic rules a corpse leaves its seat inside the kill itself, as the Forge's releases do: a side with
 * nobody seated is never eliminated in the solo room (SOLO_ROUND_PLACEHOLDER), so killing the last target never ends
 * the round. In respawn rules (no elimination) the body is left down a moment first.
 *
 * The player killed in a run (a duel's rounds, a fall): while a run is on, the room's elimination decides no round
 * (`RoomOptions.trainerKeepsRound`, AIM_TRAINER_RESPAWN_ADAPTATION), and after `PLAYER_RESPAWN_TICKS` the trainer brings
 * the player back where the range was set up, facing down it (`Room.trainerRespawn`, the rule spawner's own respawn: a
 * new body, full health, the kit last chosen). The range is then set up again, its targets fresh. A run stopped while the
 * player is down hands the round back to the game at once.
 */
import type { Conn, Room } from '../../../match/src/room';
import { reloadDelayOf } from '../firearms';
import { EYE_HEIGHT } from '../mover';
import { lookStep, torsoPoint } from '../net/botAim';
import { encodeCommands } from '../net/codec';
import { aimPitchLimitsOf } from '../net/lookGate';
import { netRefills } from '../net/netRefill';
import { Button, PROTOCOL_VERSION, TICK_HZ, type Command, type ServerEvent, type Team } from '../net/protocol';
import { cameraLook, centreClaim, faceToward, type CameraBody } from '../net/shotCone';
import {
  chooseTargetPoint, DRILLS, MIN_TARGET_SEPARATION, newMotion, openingStance, RANGES, rightOf, stepMotion, targetCount, yawToward,
  type DrillId, type Motion, type RangeId, type Stance, type V3,
} from './drills';

/** The page's own seat in its offline room (`../net/loopback`'s solo id; `../forge/npcs` `PLAYER_SEAT`). */
export const TRAINEE_SEAT = 1;
/** Targets take seats from here: clear of the Forge's NPC seats (2 up) and below the lobby's high CPU ids. */
export const TARGET_SEAT_BASE = 100;
const TARGET_SEATS = 16;
/** What a target is called in the room, unless the range is given another name. */
export const TARGET_NAME = 'TARGET';
/**
 * Whether a seat is one of the trainer's target seats. The stats read it rather than `TargetRange.isTarget`: in classic
 * rules a killed target's seat is freed inside the kill, before the page hears the round that killed it.
 */
export const isTargetSeat = (id: number): boolean => id >= TARGET_SEAT_BASE && id < TARGET_SEAT_BASE + TARGET_SEATS;
/** Respawn rules: how long a killed target's body stays down before its seat is freed, ticks (1.5 s). */
export const CORPSE_TICKS = 90;
/** The trainer's choices for a duel target: no round in its first 1.5 s, a 0.5 s reaction once it holds the player, then a round each 0.5 to 1.5 s. */
export const DUEL_OPENING_TICKS = 90;
export const DUEL_REACTION_TICKS = 30;
export const DUEL_GAP_TICKS = 30;
export const DUEL_SPREAD_TICKS = 60;
/** A duel target's aim error: its aim point is off the player's torso by up to this much, world units, redrawn each round. */
export const DUEL_AIM_ERROR = 6;
/** How long the player stays down when killed in a run before the trainer brings the player back at the range, ticks (3 s). */
export const PLAYER_RESPAWN_TICKS = 3 * TICK_HZ;
/** How often unlimited ammo tops the player's magazine up, ticks. */
const TOP_UP_TICKS = 6;
/** The eye heights a target must be seen at, above its feet: its chest and its head standing. */
const SEEN_AT = [12, 17] as const;

export interface RangeSettings {
  drill: DrillId;
  range: RangeId;
  /** The target side's ARMORY outfit (an index into the map's types for that side), or a random one per target. */
  outfit: number | 'random';
  unlimitedAmmo: boolean;
  /**
   * AIM_TRAINER_GRENADES_ADAPTATION: every throwable and charge put back as it is spent, by the room
   * (`Room.trainerTopUp`'s `pouch`); absent or false, the pouch is the game's.
   */
  unlimitedGrenades?: boolean;
  /** Targets up at once (`targetCount`: 1 to a side's 8); absent, the drill's own. */
  targets?: number;
}

export interface RangeDeps {
  /** The page's offline room, or null when there is none. */
  room: () => Room | null;
  /** The map's stem, for the targets' hello; absent, the room's own. */
  stem?: () => string;
  random?: () => number;
  /** Whether nothing of the map stands between two points (`@s2u/scene` `segmentHit` on the page's hull). */
  sight: (from: V3, to: V3) => boolean;
  /** Standing points around `origin`: the flood of reachable ground (`../zombies/spawns` `ZombieSpawnMap`). */
  ground: (origin: V3) => readonly V3[];
  /** How many ARMORY outfits the map has for `side` (`LoadedMap.types[side]`). */
  outfits: (side: Team) => number;
  /**
   * What the targets are called in the room; absent, `TARGET_NAME`. The room can hold a seat of one name deathless
   * (`RoomOptions.deathlessSeat`), which is how the target tracking mode's targets never die (`../targetTracking/mode`).
   */
  name?: string;
  /** A target appeared (the stats' clock). */
  onShown?: (seat: number, tick: number) => void;
  /** A timed run ended on its clock. */
  onFinished?: () => void;
}

interface Target {
  id: number;
  home: V3;
  look: { yaw: number; pitch: number };
  motion: Motion;
  stance: Stance;
  shown: number;
  diedAt: number | null;
  fireAt: number;
  heldSince: number;
  reloadAt: number | null;
  aimError: V3;
}

const bodyOf = (p: NonNullable<ReturnType<Room['player']>>): CameraBody => {
  const s = p.sim.walker.state;
  return { feet: [s.x, s.y, s.z], yaw: s.yaw, pitch: s.pitch, posture: p.sim.walker.posture, moveRoot: p.sim.moves?.rootY() ?? null, peek: p.sim.moves?.peek() ?? 0 };
};

export class TargetRange {
  private settings: RangeSettings | null = null;
  private readonly targets = new Map<number, Target>();
  private readonly sides = new Map<number, Team>();
  /** The ticks at which a new target is due, earliest first. */
  private due: number[] = [];
  private lane: { feet: V3; yaw: number } | null = null;
  private endsAt: number | null = null;
  private lastRoom: Room | null = null;
  private playerAlive = false;
  /** The tick the player was killed in this run, while still down; null else. */
  private downAt: number | null = null;
  private killedCount = 0;
  private why: string | null = null;
  private busy = false;
  private readonly random: () => number;

  constructor(private readonly deps: RangeDeps) {
    this.random = deps.random ?? Math.random;
  }

  get active(): boolean { return this.settings !== null; }

  /** The settings of the run under way, or null. */
  current(): RangeSettings | null { return this.settings ? { ...this.settings } : null; }

  /** Start a run, or change the one under way: the range is set up again where the player stands now. */
  start(settings: RangeSettings): void {
    this.clearTargets();
    this.settings = { ...settings };
    this.lane = null;
    this.endsAt = null;
    this.why = null;
    this.downAt = null;
    this.killedCount = 0;
    this.playerAlive = this.deps.room()?.player(TRAINEE_SEAT)?.alive === true;
  }

  /** End the run: every target leaves the room. */
  stop(): void {
    this.clearTargets();
    this.settings = null;
    this.lane = null;
    this.endsAt = null;
    this.why = null;
    this.downAt = null;
  }

  /** Set the range up again where the player stands and looks now. */
  recentre(): void {
    if (!this.settings) return;
    this.clearTargets();
    this.lane = null;
  }

  /** The room's `soloSide` for a target's seat; undefined for any other. */
  sideOf(id: number): Team | undefined { return this.sides.get(id); }

  isTarget(id: number): boolean { return this.sides.has(id); }

  /** How many times the player was killed in this run. */
  deaths(): number { return this.killedCount; }

  /** Seconds left in a timed run, or null. */
  timeLeft(): number | null {
    const room = this.deps.room();
    if (this.endsAt === null || !room) return null;
    return Math.max(0, (this.endsAt - room.tick) / TICK_HZ);
  }

  /** Where the range is set up: the player's feet and look when it was; null before the player has spawned. */
  laneOf(): { feet: V3; yaw: number } | null { return this.lane ? { feet: [...this.lane.feet], yaw: this.lane.yaw } : null; }

  /** Why no target stands, when the trainer knows; null when all is well. */
  status(): string | null { return this.settings ? this.why : null; }

  /** The targets standing now. */
  list(): { id: number; feet: V3; alive: boolean }[] {
    const room = this.deps.room();
    return [...this.targets.values()].flatMap((t) => {
      const p = room?.player(t.id);
      if (!p) return [];
      const s = p.sim.walker.state;
      return [{ id: t.id, feet: [s.x, s.y, s.z] as V3, alive: p.alive }];
    });
  }

  /** The room's `beforeRoundStart`: a new round seats its players afresh, so the range is set up again after it. */
  beforeRound(): void {
    this.clearTargets();
    this.lane = null;
    this.downAt = null;
  }

  /** One room tick (the room's `beforeStep`). */
  step(): void {
    const room = this.deps.room();
    if (room !== this.lastRoom) {
      // A new room (a map load, a rules change): the old one's seats went with it.
      this.targets.clear(); this.sides.clear(); this.due = [];
      this.lastRoom = room; this.lane = null; this.playerAlive = false; this.downAt = null;
    }
    if (!this.settings || !room) return;
    const drill = DRILLS[this.settings.drill];
    const now = room.tick;
    const me = room.player(TRAINEE_SEAT);
    const alive = me?.alive === true;
    if (alive && !this.playerAlive && this.lane) { this.clearTargets(); this.lane = null; this.why = null; }   // a respawn: set up where the player stands now
    if (me && !alive && this.playerAlive) { this.downAt = now; this.killedCount++; }                         // killed, no target to hear it
    if (alive) this.downAt = null;
    this.playerAlive = alive;
    if (!me || !alive) {
      if (me && this.downAt !== null && this.lane) this.bringBack(room, now, this.lane);
      else if (!this.targets.size) this.why = 'Waiting for you to spawn.';
      return;
    }

    const count = targetCount(this.settings.drill, this.settings.targets);
    if (!this.lane) {
      const b = bodyOf(me);
      this.lane = { feet: [b.feet[0]!, b.feet[1]!, b.feet[2]!], yaw: b.yaw };
      this.due = Array.from({ length: count }, () => now);
      if (drill.seconds !== null && this.endsAt === null) this.endsAt = now + drill.seconds * TICK_HZ;
    }
    if (this.endsAt !== null && now >= this.endsAt) {
      this.stop();
      this.deps.onFinished?.();
      return;
    }

    this.vacateDead(room, now);
    while (this.due.length && this.due[0]! <= now && this.targets.size < count) {
      if (!this.seat(room, me)) break;
      this.due.shift();
    }
    for (const t of [...this.targets.values()]) this.drive(room, t, me, now);
    const pouch = this.settings.unlimitedGrenades === true;
    if ((this.settings.unlimitedAmmo || pouch) && now % TOP_UP_TICKS === 0) room.trainerTopUp(TRAINEE_SEAT, { firearms: this.settings.unlimitedAmmo, pouch });
  }

  /** The player down in a run: after the pause, back where the range was set up, facing down it; until then, the wait said. */
  private bringBack(room: Room, now: number, lane: { feet: V3; yaw: number }): void {
    const left = this.downAt! + PLAYER_RESPAWN_TICKS - now;
    if (left <= 0 && room.trainerRespawn(TRAINEE_SEAT, lane.feet, lane.yaw)) { this.downAt = null; return; }
    this.why = `You were killed. Back at the range in ${Math.max(1, Math.ceil(left / TICK_HZ))} s.`;
  }

  /** The player's eye and the points of a target at `p` the player must see. */
  private visibleFrom(me: CameraBody, p: V3): boolean {
    const eye: V3 = [me.feet[0]!, me.feet[1]! + EYE_HEIGHT, me.feet[2]!];
    return SEEN_AT.every((h) => this.deps.sight(eye, [p[0], p[1] + h, p[2]]));
  }

  private freeSeat(room: Room): number | null {
    for (let id = TARGET_SEAT_BASE; id < TARGET_SEAT_BASE + TARGET_SEATS; id++) {
      if (!this.sides.has(id) && !room.lobby.member(id)) return id;
    }
    return null;
  }

  /** Seat one target; false when none could be (no point, no round, no seat): it is tried again next tick. */
  private seat(room: Room, me: NonNullable<ReturnType<Room['player']>>): boolean {
    const settings = this.settings!, drill = DRILLS[settings.drill], lane = this.lane!;
    const body = bodyOf(me);
    const occupied = [...this.targets.values()].flatMap((t) => {
      const s = room.player(t.id)?.sim.walker.state;
      return s ? [t.home, [s.x, s.y, s.z] as V3] : [t.home];
    });
    // The drill's own spacing first; eased to half, then to the least, when the band is too small for the count chosen.
    const spacing = [...new Set([drill.separation, drill.separation / 2, 0].map((d) => Math.max(MIN_TARGET_SEPARATION, d)))];
    const candidates = this.deps.ground(lane.feet);
    // AIM_TRAINER_GRENADES_ADAPTATION: a drill that groups its targets asks first for a point near a standing one; with no
    // room there (or none standing yet), a point anywhere starts a new group.
    const homes = [...this.targets.values()].map((t) => t.home);
    const groups = drill.cluster !== undefined && homes.length ? [{ near: homes, within: drill.cluster }, {}] : [{}];
    let point: V3 | null = null;
    for (const group of groups) {
      for (const separation of spacing) {
        point = chooseTargetPoint({
          candidates, lane, metres: RANGES[settings.range].metres, arcDeg: drill.arcDeg,
          occupied, separation, visible: (p) => this.visibleFrom(body, p), random: this.random, ...group,
        });
        if (point) break;
      }
      if (point) break;
    }
    if (!point) { this.why = 'No open ground in range ahead. Face open ground, or pick a shorter range.'; return false; }
    const id = this.freeSeat(room);
    if (id === null) return false;
    const enemy: Team = me.team === 'seal' ? 'terrorist' : 'seal';
    const count = Math.max(1, this.deps.outfits(enemy));
    const type = settings.outfit === 'random' ? Math.min(count - 1, Math.floor(this.random() * count)) : Math.max(0, Math.min(count - 1, settings.outfit));
    const yaw = yawToward(point, body.feet);
    this.sides.set(id, enemy);                                   // before the hello: the room's `soloSide` reads it there
    const seated = room.seatRuleRelease(id, this.connFor(id), {
      type: 'hello', version: PROTOCOL_VERSION, name: this.deps.name ?? TARGET_NAME, map: this.deps.stem?.() ?? room.map.stem, types: { seal: type, terrorist: type },
    }, point, yaw, enemy);
    if (!seated) { this.sides.delete(id); this.why = null; return false; }
    const stance = openingStance(settings.drill, this.random);
    const motion = { ...newMotion(), stance, stanceUntil: drill.moves ? 0 : Number.POSITIVE_INFINITY };
    this.targets.set(id, {
      id, home: point, look: { yaw, pitch: 0 }, motion, stance: 0, shown: room.tick, diedAt: null,
      fireAt: room.tick + DUEL_OPENING_TICKS, heldSince: -1, reloadAt: null, aimError: this.aimError(),
    });
    this.why = null;
    this.deps.onShown?.(id, room.tick);
    return true;
  }

  private aimError(): V3 {
    const r = (): number => (this.random() * 2 - 1) * DUEL_AIM_ERROR;
    return [r(), r() * 0.75, r()];
  }

  /** A target's end of the room: it hears the room's frames only for a kill -- its own, or the player's. */
  private connFor(id: number): Conn {
    return {
      send: (frame) => {
        if (typeof frame !== 'string' || !frame.includes('"kill"')) return;
        let ev: ServerEvent;
        try { ev = JSON.parse(frame) as ServerEvent; } catch { return; }
        if (ev.type !== 'kill') return;
        if (ev.victim === id) this.killed(id);
        else if (ev.victim === TRAINEE_SEAT) this.playerKilled();
      },
      close: () => {},
    };
  }

  /** The player killed in the run, told by the kill itself (each target hears it; the first counts). */
  private playerKilled(): void {
    const room = this.deps.room();
    if (!room || !this.settings || !this.playerAlive) return;
    this.playerAlive = false;
    this.downAt = room.tick;
    this.killedCount++;
    if (this.lane) this.why = `You were killed. Back at the range in ${Math.ceil(PLAYER_RESPAWN_TICKS / TICK_HZ)} s.`;
  }

  /** A target died. Classic: its seat is freed now, inside the kill (see the header). Respawn: its body stays a moment. */
  private killed(id: number): void {
    const room = this.deps.room(), t = this.targets.get(id);
    if (!room || !t || t.diedAt !== null) return;
    t.diedAt = room.tick;
    if (room.rules === 'classic' && !this.busy) {
      this.busy = true;
      try { this.vacate(room, id); } finally { this.busy = false; }
    }
  }

  private vacate(room: Room, id: number): void {
    const settings = this.settings;
    this.targets.delete(id);
    if (room.lobby.member(id)) room.leave(id);
    this.sides.delete(id);
    if (!settings) return;
    const [lo, hi] = DRILLS[settings.drill].respawnTicks;
    this.due.push(room.tick + lo + Math.floor(this.random() * (hi - lo + 1)));
    this.due.sort((a, b) => a - b);
  }

  /**
   * Take a living target away and bring the next one, after the drill's own wait (`DrillSpec.respawnTicks`): what the
   * target tracking mode does once a target has been tracked long enough. False when `id` is no target standing.
   */
  replace(id: number): boolean {
    const room = this.deps.room();
    if (!room || !this.targets.has(id)) return false;
    this.vacate(room, id);
    return true;
  }

  private vacateDead(room: Room, now: number): void {
    for (const t of [...this.targets.values()]) {
      const p = room.player(t.id);
      if (!p) { this.targets.delete(t.id); this.sides.delete(t.id); this.due.push(now); continue; }   // gone some other way
      if (p.alive) continue;
      t.diedAt ??= now;
      if (now - t.diedAt >= CORPSE_TICKS || room.rules === 'classic') this.vacate(room, t.id);
    }
  }

  private clearTargets(): void {
    const room = this.deps.room();
    for (const id of [...this.targets.keys()]) if (room?.lobby.member(id)) room.leave(id);
    this.targets.clear();
    this.sides.clear();
    this.due = [];
  }

  /** One tick of a living target: its look onto the player, its motion, and in a duel its rounds. */
  private drive(room: Room, t: Target, me: NonNullable<ReturnType<Room['player']>>, now: number): void {
    const p = room.player(t.id);
    if (!p || !p.alive || t.diedAt !== null) return;
    const settings = this.settings!, drill = DRILLS[settings.drill];
    const self = bodyOf(p);
    const meBody = bodyOf(me);
    const torso = torsoPoint({ feet: meBody.feet, yaw: meBody.yaw, posture: meBody.posture }, null);
    const aimAt: V3 = drill.firesBack ? [torso[0] + t.aimError[0], torso[1] + t.aimError[1], torso[2] + t.aimError[2]] : torso;
    const want = faceToward({ feet: self.feet, posture: self.posture, moveRoot: self.moveRoot, peek: self.peek }, aimAt);
    const [lo, hi] = aimPitchLimitsOf(p.sim.walker);
    const pitch = Math.min(hi, Math.max(lo, want.pitch));
    const look = lookStep(t.look, { yaw: want.yaw, pitch });
    t.look = { yaw: look.yaw, pitch: look.pitch };

    let right = 0, buttons = 0;
    if (drill.moves || t.motion.stance !== t.stance) {
      if (drill.moves) {
        const [rx, rz] = rightOf(t.look.yaw);
        const lateral = (self.feet[0]! - t.home[0]) * rx + (self.feet[2]! - t.home[2]) * rz;
        t.motion = stepMotion(t.motion, now, lateral, drill.tether, this.random);
        right = t.motion.strafe;
        if (t.motion.lean < 0) buttons |= Button.LeanLeft;
        if (t.motion.lean > 0) buttons |= Button.LeanRight;
      }
      if (t.motion.stance !== t.stance) { buttons |= Button.Stance; t.stance = t.motion.stance; }
    }
    const holds = look.holds && pitch === want.pitch;
    const cmd: Command = { seq: p.sim.seq + 1, forward: 0, right, yaw: t.look.yaw, pitch: t.look.pitch, turn: look.turn, buttons, stance: t.stance, weapon: 0 };
    room.binary(t.id, encodeCommands({ viewTick: room.tick, commands: [cmd] }));
    if (drill.firesBack) this.duel(room, t, p, holds, torso, now);
  }

  /** A duel target's round, once it has held the player long enough; an empty magazine reloaded as the room allows. */
  private duel(room: Room, t: Target, p: NonNullable<ReturnType<Room['player']>>, holds: boolean, torso: V3, now: number): void {
    if (holds && t.heldSince < 0) { t.heldSince = now; t.fireAt = Math.max(t.fireAt, now + DUEL_REACTION_TICKS); }
    if (!holds) t.heldSince = -1;
    const seq = p.sim.seq;
    const mag = p.mags[0];
    if (mag.rounds() <= 0) {
      const reloads = mag.canReload() || netRefills(p.records[0].id, { respawn: room.rules === 'respawn' });
      if (t.reloadAt === null && reloads) t.reloadAt = now + Math.ceil(reloadDelayOf(p.records[0]) * TICK_HZ - 1e-9);
      if (t.reloadAt !== null && now >= t.reloadAt) { t.reloadAt = null; room.text(t.id, { type: 'reload', seq }); }
      return;
    }
    if (!holds || now < t.fireAt) return;
    const feet = p.sim.walker.state;
    if (!this.deps.sight([feet.x, feet.y + EYE_HEIGHT, feet.z], torso)) return;
    const frame = p.cone.frame(seq);
    if (!frame) return;
    const { eye } = cameraLook(frame);
    const claim = centreClaim(frame, [frame.feet[0]!, frame.feet[1]! + EYE_HEIGHT, frame.feet[2]!], Math.hypot(torso[0] - eye[0], torso[1] - eye[1], torso[2] - eye[2]));
    room.text(t.id, { type: 'fire', seq, from: claim.from, dir: claim.dir, eye: claim.eye, aim: claim.aim, weapon: 0, viewTick: room.tick });
    t.fireAt = now + DUEL_GAP_TICKS + Math.floor(this.random() * DUEL_SPREAD_TICKS);
    t.aimError = this.aimError();
  }
}
