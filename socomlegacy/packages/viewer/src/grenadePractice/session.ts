/**
 * Grenade practice's session: the state the test room's practice mode runs on (TEST_ROOM_GRENADE_PRACTICE_ADAPTATION;
 * product track, a browser adaptation with no original -- SOCOM II has no practice mode, no grenade camera and no
 * bottomless pouch). No DOM, no three.js: `./mode` mounts it.
 *
 * What it does, and what it leaves alone:
 * - The throw, the flight, the bounces, the fuse and the blast are the page's grenade core's (`../grenadeCore`), the
 *   game's own as ported; the session reads them (`ownThrowWatch`, the `throw` and `explode` events) and changes none.
 * - The pouch is held full: after each throw or charge set down, every item the pouch carries is laid back at its count
 *   full (`GrenadeCore.setLeft`, the room's resume path; the hand is not touched). That is the one game rule it bends,
 *   and only while it is on, outside any match: the offline room is stood down at its start (`offline`), as zombies'.
 * - The camera: after a throw it follows the grenade (`FollowCamera`); where it goes off, it stays and turns all the
 *   way round (`OrbitCamera`) until the trigger, Space or Enter sends it back to the thrower. Meanwhile the session
 *   holds the game's input (`holdsInput`): the thrower stays where the throw left it, facing the throw, so the next throw
 *   starts from the same lineup.
 */
import type { Grid } from '@s2u/scene';
import type { Detonation, GrenadeCore, OwnThrowView } from '../grenadeCore';
import type { OfflineRoom } from '../testroomOfflineHold';
import { FollowCamera, OrbitCamera, orbitFrom, PRACTICE_CAMERA_ADAPTATION as CAM, type CameraPose, type V3 } from './camera';

export const TEST_ROOM_GRENADE_PRACTICE_ADAPTATION = 'grenade practice: a bottomless pouch and a grenade camera, test room only' as const;

/** F2 is the developer panel, F6 and F7 zombies, F8 the playtest mark, F9 the overlay, F10 the press-frame chord; F3 and F5 are the browser's. */
export const PRACTICE_KEY = 'F4';
export const PRACTICE_IN_MATCH = 'Grenade practice runs outside a match. Leave the match, then press F4.';
export const PRACTICE_NEEDS_WALK = 'Grenade practice starts in walk mode. Press Play, then press F4.';
/** The throws whose flight path and blast stay drawn: the newest ones. */
export const PRACTICE_TRAILS = 4;
/** The points one flight path keeps (a smoke canister rolling a long way still ends). */
const PATH_POINTS = 1500;
/** A new point once the grenade has moved this far (game units) from the last one. */
const PATH_STEP = 0.5;

export type PracticePhase = 'off' | 'aim' | 'follow' | 'orbit';

/** One throw as practice read it. */
export interface PracticeThrow {
  item: string;
  /** The throw's power, 0..1 (`ThrowInfo.power`). */
  power: number;
  from: V3;
  /** Where it was drawn, frame by frame, to where it went off or was last seen. */
  path: readonly V3[];
  /** Game seconds from the release to the detonation; null while it has not gone off (or never did). */
  seconds: number | null;
  bounces: number;
  /** Over the ground, release to where it went off (or is, or was last seen). */
  distance: number;
  /** What it did going off and the record's `Explosion_Radius` (game units); null before it went off. */
  detonation: Detonation | null;
  radius: number | null;
  blast: V3 | null;
  /** It went off, or it is gone. */
  done: boolean;
}

interface Tracked extends PracticeThrow {
  watch: () => OwnThrowView | null;
  path: V3[];
  last: OwnThrowView | null;
}

export interface PracticeDeps {
  grenade: Pick<GrenadeCore, 'on' | 'ownThrowWatch' | 'stats' | 'setLeft' | 'equip' | 'equipped'>;
  /** Walk mode on a loaded map: what a throw needs. */
  ready(): boolean;
  /** A networked match (online, a replay): no practice then. */
  inMatch(): boolean;
  /** The test room's offline room, through its counted hold (`../testroomOfflineHold`). */
  offline?: OfflineRoom;
  /** Another test-room mode stood down (a zombies run), after the room is held. */
  yieldOthers?(): void;
  /** The trigger let go, as a hold of the input begins. */
  release(): void;
  grid(): Grid | null;
  /** The thrower's view's eye now: where the follow opens. */
  eye(): V3;
  /** The camera placed, the frames practice has it. */
  place(pose: CameraPose): void;
  /** The map's metres to a unit, for the readout; null: units. */
  metresPerUnit?(): number | null;
}

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!);
const near = (a: readonly number[], b: readonly number[]): boolean => Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!) < 1e-3;

export class PracticeSession {
  private phase_: PracticePhase = 'off';
  private follow_ = true;
  private readonly tracked: Tracked[] = [];
  private followed: Tracked | null = null;
  private fresh = false;
  private readonly chase = new FollowCamera();
  private orbit: OrbitCamera | null = null;
  /** The pose placed last, while the camera is away (`again`). */
  private pose: CameraPose | null = null;
  private owe = false;
  private swallowUp = false;
  private heldOffline = false;
  private throws = 0;
  private offs: (() => void)[] = [];
  /** Bumped at every change the overlay draws (`./overlay`): a new point, a blast, a throw, a clear. */
  version = 0;

  constructor(private readonly deps: PracticeDeps) {}

  phase(): PracticePhase { return this.phase_; }
  following(): boolean { return this.follow_; }
  /** The camera is away from the thrower: the game's input is the session's. */
  holdsInput(): boolean { return this.phase_ === 'follow' || this.phase_ === 'orbit'; }

  /** True once on (or already on); else the line that says why not. */
  start(): true | string {
    if (this.phase_ !== 'off') return true;
    if (this.deps.inMatch()) return PRACTICE_IN_MATCH;
    if (!this.deps.ready()) return PRACTICE_NEEDS_WALK;
    const room = this.deps.offline;
    if (room?.active()) { room.stop(); this.heldOffline = true; }
    this.deps.yieldOthers?.();
    const g = this.deps.grenade;
    this.offs = [
      g.on('throw', (info) => this.onThrow(info.item, info.power, info.from, info.velocity)),
      g.on('place', () => { this.owe = true; }),
      g.on('explode', (info) => this.onExplode(info.pos, info.detonation, info.radius)),
    ];
    this.phase_ = 'aim';
    this.topUp();
    if (!g.equipped()) g.equip(true);
    return true;
  }

  /** Off: the camera back, the paths gone, the room back unless a map load makes its own (`restore: false`). */
  stop(o: { restore?: boolean } = {}): void {
    if (this.phase_ === 'off') return;
    for (const off of this.offs) off();
    this.offs = [];
    this.phase_ = 'off';
    this.followed = null;
    this.orbit = null;
    this.pose = null;
    this.swallowUp = false;
    this.owe = false;
    this.tracked.length = 0;
    this.throws = 0;
    this.version++;
    if (this.heldOffline) {
      this.heldOffline = false;
      if (o.restore !== false) this.deps.offline?.restore();
    }
  }

  /** Whether a throw takes the camera (on by default); off, practice draws and reads but leaves the view alone. */
  setFollow(on: boolean): void {
    this.follow_ = on;
    if (!on && this.holdsInput()) this.back();
  }

  /** Back to the thrower, ready for the next throw. */
  back(): void {
    if (!this.holdsInput()) return;
    this.phase_ = 'aim';
    this.followed = null;
    this.orbit = null;
    this.pose = null;
  }

  /**
   * The pose `frame` placed last, placed again while the camera is away: the page's frame calls this before its effects
   * build their camera-facing sprites (`../particleGeometry`'s draw reads the camera then, before the grenades step), so
   * a blast seen from the orbit faces the orbit. `frame` then places this frame's pose for the draw.
   */
  again(): void {
    if (this.holdsInput() && this.pose) this.deps.place(this.pose);
  }

  private placePose(pose: CameraPose): void {
    this.pose = pose;
    this.deps.place(pose);
  }

  /**
   * The trigger (the mouse's, a pad's R1 through the page): while the camera is away its press sends it back and is not
   * the game's, nor the release that follows it. Returns whether practice took it.
   */
  takeTrigger(down: boolean): boolean {
    if (this.holdsInput()) {
      if (down) { this.back(); this.swallowUp = true; }
      return true;
    }
    if (!down && this.swallowUp) { this.swallowUp = false; return true; }
    return false;
  }

  /** The orbit turned (`OrbitCamera.turn`); nothing outside it. */
  turn(dYaw: number, dPitch: number): void { this.orbit?.turn(dYaw, dPitch); }
  zoom(steps: number): void { this.orbit?.zoom(steps); }

  /** One drawn frame, after the grenades' (their flight and events), before the draw. */
  frame(dt: number): void {
    if (this.phase_ === 'off') return;
    if (this.owe) { this.owe = false; this.topUp(); }
    for (const t of this.tracked) if (!t.done) this.sample(t);
    if (this.holdsInput() && !this.deps.ready()) this.back();
    if (this.phase_ === 'follow' && this.followed) {
      const t = this.followed;
      if (t.done || !t.last) this.openOrbit(t);
      else {
        this.placePose(this.chase.step(t.last.drawn, this.fresh ? 0 : dt, this.deps.grid()));
        this.fresh = false;
      }
    }
    if (this.phase_ === 'orbit' && this.orbit) this.placePose(this.orbit.pose(dt, this.deps.grid()));
  }

  stats(): { phase: PracticePhase; follow: boolean; throws: number; trails: number; last: PracticeThrow | null;
    orbit: { yaw: number; pitch: number; distance: number } | null } {
    const t = this.tracked.at(-1);
    return {
      phase: this.phase_, follow: this.follow_, throws: this.throws, trails: this.tracked.length,
      last: t ? this.view(t) : null, orbit: this.orbit?.state() ?? null,
    };
  }

  /** The throws whose paths and blasts are drawn, oldest first. */
  trails(): readonly PracticeThrow[] { return this.tracked; }

  private view(t: Tracked): PracticeThrow {
    const { watch: _w, last: _l, ...out } = t;
    return out;
  }

  private onThrow(item: string, power: number, from: readonly number[], velocity: readonly number[]): void {
    this.owe = true;
    const watch = this.deps.grenade.ownThrowWatch();
    if (!watch) return;
    const start: V3 = [from[0]!, from[1]!, from[2]!];
    const t: Tracked = {
      watch, last: null, item, power, from: start, path: [start], seconds: null, bounces: 0, distance: 0,
      detonation: null, radius: null, blast: null, done: false,
    };
    this.tracked.push(t);
    while (this.tracked.length > PRACTICE_TRAILS) this.tracked.shift();
    this.throws++;
    this.version++;
    this.sample(t);
    if (this.phase_ !== 'aim' || !this.follow_ || !this.deps.ready()) return;
    this.followed = t;
    this.chase.start(this.deps.eye(), start, [velocity[0]!, velocity[2]!]);
    this.fresh = true;
    this.phase_ = 'follow';
    this.deps.release();
  }

  private onExplode(pos: readonly number[], detonation: Detonation, radius: number): void {
    for (const t of this.tracked) {
      if (t.blast) continue;
      const v = t.watch();
      if (!v || v.state !== 'detonated' || !near(v.pos, pos)) continue;
      t.blast = [pos[0]!, pos[1]!, pos[2]!];
      t.detonation = detonation;
      t.radius = radius;
      this.version++;
      return;
    }
  }

  private sample(t: Tracked): void {
    const v = t.watch();
    if (!v) { t.done = true; this.version++; return; }
    t.last = v;
    t.bounces = v.bounces;
    const at: V3 = v.state === 'detonated' ? v.pos : v.drawn;
    const end = t.path.at(-1)!;
    if (t.path.length < PATH_POINTS && (v.state === 'detonated' || Math.hypot(at[0] - end[0], at[1] - end[1], at[2] - end[2]) >= PATH_STEP)) {
      t.path.push(at);
      this.version++;
    }
    t.distance = flat(t.from, at);
    if (v.state === 'detonated' || v.state === 'removed') {
      t.seconds = v.state === 'detonated' ? v.age : null;
      t.done = true;
      this.version++;
    }
  }

  private openOrbit(t: Tracked): void {
    const at = t.blast ?? (t.last?.state === 'detonated' ? t.last.pos : t.path.at(-1)!);
    const pivot: V3 = [at[0], at[1] + CAM.pivotLift, at[2]];
    this.orbit = new OrbitCamera(pivot, orbitFrom(this.chase.at(), pivot));
    this.followed = null;
    this.phase_ = 'orbit';
  }

  /** Every item the pouch carries laid back full (`setLeft` holds each to its full count; the hand is not touched). */
  private topUp(): void {
    const g = this.deps.grenade;
    const pouch: Record<string, number> = {};
    for (const item of Object.keys(g.stats().leftByItem)) pouch[item] = Number.MAX_SAFE_INTEGER;
    g.setLeft(pouch);
  }
}

/** One line for a throw: what it was, how hard, how long to the blast, how far, its bounces, what it did. */
export function throwReadout(t: PracticeThrow, metresPerUnit: number | null): string {
  const len = (u: number) => (metresPerUnit && metresPerUnit > 0 ? `${(u * metresPerUnit).toFixed(1)} m` : `${Math.round(u)} u`);
  const parts = [t.item, `power ${Math.round(t.power * 100)}%`];
  parts.push(t.seconds !== null ? `${t.seconds.toFixed(1)} s` : t.done ? 'no blast' : 'in the air');
  parts.push(len(t.distance));
  parts.push(`${t.bounces} ${t.bounces === 1 ? 'bounce' : 'bounces'}`);
  if (t.detonation === 'blast' && t.radius !== null) parts.push(`blast reach ${len(t.radius)}`);
  else if (t.detonation) parts.push(t.detonation);
  return parts.join(' · ');
}
