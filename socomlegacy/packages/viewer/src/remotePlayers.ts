import { releaseRenderObjects } from './renderRelease';
import { escorteeSnapshot, remoteBodyAction, remoteLauncherInHand, turretRefusedLauncher, launcherClipsVetoed, isLauncherClip, firstLauncher, REMOTE_RESPAWN_REBUILD_READING, escorteeTilts, remoteTiltStep, LANDING_CLIP_ACTIONS, stepFlinch, pushOver } from './remotePoseRules';
export { escorteeSnapshot, remoteBodyAction, REMOTE_LAUNCHER_HAND_READING, REMOTE_LAUNCHER_TURRET_READING, remoteLauncherInHand, turretRefusedLauncher, launcherClipsVetoed, isLauncherClip, firstLauncher, REMOTE_RESPAWN_REBUILD_READING, escorteeTilts, HOSTAGE_PRONE_TILT_READING, remoteTiltStep, LANDING_CLIP_ACTIONS, stepFlinch, pushOver, type HostageProneTilt } from './remotePoseRules';
import { deathPose, flinchPose } from './motionPose';
export { deathPose, flinchPose } from './motionPose';
import { remoteKitOf, remoteFootfall, footfallsHeard, type RemoteStep } from './remotePresentation';
export { remoteKit, remoteKitOf, remoteSwap, remoteFootfall, footfallsHeard, FOOTFALL_CAP_READING, FOOTFALL_NEAREST_READING, FOOTFALL_UNBOUND_PLACEHOLDER, type RemoteStep } from './remotePresentation';
import { Matrix4, Vector3, type Object3D, type PerspectiveCamera, type Scene } from 'three';
import { type WeaponPoint } from '@s2u/scene';
import type { LoadedBody } from './body';
import { buildBody, type BodyView } from './bodyView';
import type { Lighting } from './lighting';
import type { LoadedMap } from './loadMap';
import { snapshotOf } from './net/body';
import { BinocularPose } from './binocularPose';
import { ThrowPose } from './throwPose';
import { corpseShownS } from './net/deaths';
import type { AnimStats, TraversalPose } from './animator';
import { ACTION_CLIPS, ACTION_FAMILY, ACTION_SECONDS, groundGrid, probeLiftOf, type PlaySnapshot } from './mover';
import { GAME_FRAME_DT, probeGround, probeWater, selectFloor, type Grid } from '@s2u/scene';
import { rippleOf } from './traversal';
import { FALL_IN_WATER, RippleKeeper, type TraversalEffects } from './traversalPage';
import { rootTiltStart, type RootTiltState } from './rootTilt';
import { animSetOf, AXIS_DEAD, CIV_ANIM_SET, HOSTAGE_TOP_SPEED_READING, oneShotSeconds, SEAL_ANIMS } from './locomotion';
import { fadeStep } from './net/escortee';
import { BodyFlag, TICK_HZ, type BodyState, type Rules, type Team } from './net/protocol';
import { Play, type PlayClips, type PlayEvent } from './play';
import type { ReloadItem, ReloadStance } from './reloadClip';
import { cloneHeld } from './sights';
import { bodyForTeam, escorteeBody, hitBodiesOfPage, type HitBodyOfPage } from './teamBody';
import { bodyNearest, bodyRecords, bodyVolumes, rayNearest, rayRecords, stanceVolumes, type HitBody, type RecordSink, type StanceVolumes, type V3 as Vec3 } from './net/hitVolumes';
import { HIT_POSE_MOUNT_READING } from './net/hitPose';
import { launcherCarryMatrix } from './heldItem';
import type { Firearm } from './kit';
import { wireKit } from './loadout';




/**
 * The other players, drawn 1:1 (web sprint 3, M5): each is the map's own character -- its character type's (web sprint
 * 5 S2, protocol 9: the type the room rebuilt it as, named by its `spawn` and the welcome's list; SEAL 1 / TERRORIST 1
 * until named, R95.5; `LoadedMap.types`, research 95 §6) -- in its own gear, with its own `Play` running the game's
 * clips from the replicated mover (`./net/body` `snapshotOf`), its type's primary in its hand raised by the replicated aim and trigger and its
 * secondary on its mount (`SideKit`), and since NU-6 its kit's rocket launcher on its `launcher` node (`firstLauncher`,
 * `REMOTE_LAUNCHER_MOUNT_READING`). A body the snapshots stop naming is taken away.
 *
 * A death plays the clip the server chose from `damanim.rdr`'s lists (`./net/deaths`, research 91 section 3) and the
 * body lies, whole and with no weapon in its hands, until its seat is alive again (NU-4, research 317 R317.1, R317.3,
 * R317.4: `./net/deaths` `corpseShownS`, the room's rules told by `setRules`). Was: "the body goes when the game's fade
 * would have taken it (0.1 a second: 10 s)" -- that fade is the dying console's own body's in a respawn game, not the
 * others'. BODY_FADE_PLACEHOLDER: a body is drawn whole or hidden -- the skinned material has no opacity yet, so the
 * partial alpha of an early respawn press (`REMOTE_BODY_FADE_READING`) is not drawn.
 */

/** A held weapon to hang: the map's built model (`WorldView.held`, cloned for each body) and its named points. */
export interface HeldRef { object: Object3D; points: readonly WeaponPoint[] }
/**
 * The two firearms a player carries (web sprint 4, M3/M9): the loadout's primary and secondary models (`./loadout`) --
 * the player's own kit when the room has named it (`kit`, protocol 7), else its character type's (`type`, protocol 9;
 * SEAL 1 / TERRORIST 1 until named, R95.5), as the local player spawns with.
 */
export type SideKit = (team: Team, kit: readonly number[] | null, type?: number) => {
  rifle: HeldRef | null; pistol: HeldRef | null;
  /** The kit drawn and its two firearms' ids: the copies' scope nodes follow them (`./sights` `cloneHeld`). */
  loadout?: readonly number[]; ids?: readonly [number, number];
  /**
   * NU-6 P2, F2 of its review: the kit's first rocket launcher's model (`FUN_005c6a40` D:L479823, D:L479872-479876), or
   * null for none (or no model the map builds); absent, none is drawn. Never a firearm slot's model.
   */
  launcher?: HeldRef | null;
};

/** No item (`EMPTY_ITEM`): a body whose kit is not known says so in `BodyState.weapon`. */
const NO_ITEM = 255;


/** NU-6 P2: the launcher a body draws -- its id, its model's copy (null when the map has none), on which node. */
interface DrawnLauncher { id: number; object: Object3D | null; place: 'carry' | 'hand' }

/**
 * REMOTE_KIT_APPLY_READING (NU-6 K1; research 324 §2, R324.9): another console takes up a player's kit -- the owner's
 * chosen list, the SealObject's 48 bytes at `+0x34` (`FUN_0053ee10` -> `FUN_0053ed50`, the character's `+0x2f0`) -- when
 * the copy is made (`FUN_002bf070` D:L162596 -> `FUN_00599690` D:L455441-455446 -> `FUN_0053ec60`, D:L407354-407378) and
 * at each round's re-place (`FUN_00598b90` D:L455069-455081 through `FUN_002bd3d0` D:L161729-161745), never on a field
 * update (D:L162408-162410 only counts it); between them the copy's live kit changes only by a pick-up's accept and the
 * item field's install-if-absent (D:L162373-162378). The page's moments are the same: a player's `spawn` (protocol 7: the
 * room names its kit, the rebuild's moment, `FUN_00599f00`) and the welcome's list, and `taken.kit` at an accept; the
 * item a snapshot says is in the hand (`BodyState.weapon`, by id) is hung at once when it differs -- the room owns the
 * kit (W4.R6), so the two never disagree but across a join (a joiner's copy: `REMOTE_JOIN_KIT_PLACEHOLDER`, research
 * 324 §2, note only). [reading: the decompilation's path, not measured running; capture NU6-5 settles the join]
 * Was: REMOTE_KIT_APPLY_PLACEHOLDER, "when another console's body takes up a received kit (`FUN_0053ec60`, called at
 * L455079 and L455445) is not traced (research 94 §A6)" -- the same value, `'spawn'`.
 */
export const REMOTE_KIT_APPLY_READING = 'spawn' as const;
/**
 * PROBE-ORIGIN (LATER 785; research 80 s7): the stance a remote body's tilt pick keys the floor probe's lift on
 * (`'drawn'`) [reading]: the snapshot's drawn stance, since the stance word (`actor+0x174`, the mover's `stanceState`)
 * does not reach a remote body (`snapshotOf`, `./net/body` `bodyOf` carry the drawn stance and the Crouched flag only). So
 * a remote crouch-runner lifts by 11.48 where the local mover takes 10.02 (`CROUCH_RUN_PROBE_ROOT_READING`); it moves only
 * the drawn tilt's floor normal. Settled by carrying the stance word on the wire.
 */
export const REMOTE_PROBE_STANCE_READING = 'drawn' as 'drawn';


/**
 * NU-12 B2 (research 328 §5 B2; the build brief's F3): a body as the client draws it at the view tick, with the count of
 * its seat's `spawn` events (the room's, `room.ts` `spawn`, broadcast for every seat) that the drawn snapshot is past --
 * `./net/client` `bodies` -- or none from a source that counts none (the wire's `BodyState` alone).
 */
export type SpawnedBodyState = BodyState & { spawns?: number };

/** The requested key and body actually drawn, for local bot verification (FBA.R10, a browser adaptation). */
export interface RemoteAppearance { id: number; key: string | null; definition: string | null; model: string }

interface Remote {
  /** FBA.R10: the appearance key asked and the body actually drawn (the native type's when the key has none). */
  appearance: Omit<RemoteAppearance, 'id'>;
  /** `type`: the character type the body was built as (protocol 9; 0 until the room names one). */
  id: number; team: Team; type: number; view: BodyView; play: Play; weapon: Object3D | null; sidearm: Object3D | null; item: Firearm; snap: ReturnType<typeof snapshotOf> | null;
  /** The binoculars raised (`BodyFlag.Binoculars`, view state 4): the `*2binocular` clip over the body (`./binocularPose`). */
  binocs: BinocularPose;
  /** The throw's or the placing's clip, from the hold its body carries (`BODY_HOLD_SHIFT`; `./throwPose` `follow`). */
  hands: ThrowPose;
  /** The kit the weapons were hung from (five item ids), or null for the side's type's. */
  kit: number[] | null;
  deadFor: number; deathClip: string | null;
  /**
   * PRONE-TILT (`./rootTilt`, research 217 s7): the root's tilt this page runs for the body from its own floor (the
   * floor pick under the drawn feet, `tiltFloor`) on the walker's 60 Hz tick, as the room's walker runs it for the
   * seat; absent until the body's first living frame.
   */
  tilt?: { acc: number; state: RootTiltState; normal: Vec3 };
  /**
   * The remote wake (`wade`): the body's wading ripples, and its water depth and airborne bit the frame before (the
   * splash's edge); made on its first frame, its ripples stopped when it goes.
   */
  wake?: { keeper: RippleKeeper; depth: number; airborne: boolean };
  /**
   * PAR-34 (research 252 s3; ACT.R8): seconds dead of real time (the frame's real seconds, `frame`'s `real`), what the
   * corpse rule counts (`corpseShownS`; NU-4: another seat's has no timer, so it never runs out -- was: the fade at
   * `BODY_FADE_S`); `deadFor` is the death pose's clock, a clip on the clamped step. Both start at the death (0, or a
   * joiner's corpse's age, `hydrateCorpse`).
   */
  fadeAge: number;
  /**
   * LATER 939: built again from a dead copy's kept death (`remove` -> `add`): until its first frame, whose snapshot alive
   * (a respawn while the copy was away) drops the kept clip, so it never plays on a living body.
   */
  restored?: boolean;
  /**
   * A flinch playing (`flinch`): its clip and how long it has played, or null. `pushed`: a one-shot a map program pushed
   * (`pushMotion`, a door's `Open door`), which `FUN_005a2690`'s gate does not apply to (`stepFlinch`).
   */
  flinch: { clip: string; t: number; pushed?: true } | null;
  /**
   * LATER 512: the flinch a door push covered (`pushOver`), its time frozen there, played on when the push's clip has run or
   * been cut (`stepFlinch`); undefined or null: none.
   */
  under?: { clip: string; t: number } | null;
  /** LATER 512's re-look: the landing clip's action serial playing when a door push came (`pushOver`), or null: none. */
  coverLand?: number | null;
  /** The weapons' named points (the muzzle's `firepoint`), rifle and pistol. */
  points: { rifle: readonly WeaponPoint[]; pistol: readonly WeaponPoint[] };
  /** HX-2: the hostage's index among the map's escortees (`setEscortee`), or null for a player. */
  escortee: number | null;
  /** HX-2: the escortee's stance last frame, and its stand-to-crouch transition while it plays (`escorteeSnapshot`). */
  stanceWas: PlaySnapshot['stance'] | null;
  transition: { serial: number; t: number; seconds: number } | null;
  /** HX-2: the opacity the view was last set to (`BodyView.setOpacity`). */
  opacityShown: number;
  /** NU-6 P2: the rocket launcher drawn on the body (`placeLauncher`), or null for none. */
  launcher: DrawnLauncher | null;
  /** LATER 1668: the launcher item whose raise was refused on the turret set (`turretRefusedLauncher`), or none. */
  turretRefused?: number | null;
  /** LATER 1668 (the review's R1): the launcher clips withheld -- the refused raise and the change back after it (`launcherClipsVetoed`). */
  launcherVeto?: boolean;
  /** NU-12 B2: its seat's spawns as the last body drawn counted them (`SpawnedBodyState.spawns`), or none. */
  spawns?: number;
  /** CPS bodies (a browser adaptation): the body's object tree watched for a change (`TreeWatch`), made at first use. */
  watch?: TreeWatch;
  /** CPS bodies: the zone gate's verdict last laid on the tree (`applyZoneGate`) and the tree's version it was laid on. */
  gateOn?: boolean;
  gateTree?: number;
  /** CPS bodies: the tree's first node named `head` (`headAt`), or null for none, as of the tree's version `headTree`. */
  headNode?: Object3D | null;
  headTree?: number;
  /** SIGHT-POINTS: the tree's first node named `neck` (`neckAt`), or null for none, as of the tree's version `neckTree`. */
  neckNode?: Object3D | null;
  neckTree?: number;
  /** CPS bodies: the walk its play reads each frame (`remoteWalk`), made once (was: a new one a body a frame). */
  walk?: RemoteWalk;
  /** PV-5b: drawn but hidden by the player's view alone (`RemotePlayers.setPovHidden`): its weapon's node still answers. */
  povHid?: boolean;
}

/** What a remote body's `Play.frame` reads: its snapshot as of the call, in the third person. */
type RemoteWalk = Parameters<Play['frame']>[1];

/** CPS bodies (a browser adaptation): a body's walk, read at each call -- the snapshot is the body's current one. */
function remoteWalk(r: Remote): RemoteWalk {
  return { snapshot: () => r.snap, view: () => 'third' };
}

/** CPS bodies: `headAt`'s scratch; its value is copied out before the call returns. */
const _headAt = new Vector3();

/**
 * CPS bodies (the client performance sprint, its Log of 2026-11-03T02:52Z (B); a browser adaptation that changes
 * nothing drawn): a body's object tree's version, raised whenever an object is hung in it or taken out of it anywhere
 * (three's `childadded` / `childremoved`, dispatched by `Object3D.add` and `remove` -- `attach`, `removeFromParent` and
 * `clear` go through them -- on the parent). Every object of the tree is listened to: those hung since the last look
 * are walked to at the next `version()`, which a change has already raised. An object taken out keeps its listener, so
 * a change under it later raises the version once more: a walk too many, never one missed.
 */
class TreeWatch {
  private changes = 0;
  private stale = true;
  private readonly listened = new WeakSet<Object3D>();
  private readonly changed = (): void => { this.changes++; this.stale = true; };

  constructor(private readonly root: Object3D) {}

  /** The tree's version: the same number while no object has been hung in it or taken out since. */
  version(): number {
    if (this.stale) {
      this.stale = false;
      this.root.traverse((o) => {
        if (this.listened.has(o)) return;
        this.listened.add(o);
        o.addEventListener('childadded', this.changed);
        o.addEventListener('childremoved', this.changed);
      });
    }
    return this.changes;
  }
}

/** A remote body's snapshot (`./net/body` `snapshotOf`). */
type RemoteSnapshot = ReturnType<typeof snapshotOf>;


/**
 * FLINCH_LAYER_PLACEHOLDER (research 91 section 21.1): the game starts the flinch as the actor's motion through
 * `FUN_00588bc0(actor, motion, state, 0, 0xd)` (`FUN_005a2690` L460019, L460042), whose layering over the body's other
 * play -- the 0xd and the motion's flags set after it -- is unread; the page draws the clip whole-body through the
 * traversal seam, so a body hit on the run is drawn in the standing flinch while its feet slide on. 'from the event':
 * the clip starts from the reliable `flinch` event (it carries no tick) -- on the page's own body at its arrival, and on
 * another's (LATER 1883 fold 1, below) at the drawn tick past the mark it was heard under. On the page's own body (MATCH-FIX-2) the
 * whole-body clip is posed in the scope too, the body hidden: the muzzle the local round's leg starts from (`./fire`,
 * the accuracy pip's `blockedMuzzle` in third person) and the posed root the walk's camera stands on (`FUN_0029a950`)
 * follow it while it plays -- cosmetic (the room's round has no origin from the page), and what the game's posed actor
 * would give if its flinch is whole-body, which is the unread part (`play.test.ts` pins the page's). RELOAD-HITPOSE F1
 * (ONE-CLOCK; a BROWSER ADAPTATION, the page's interpolation having no original -- the room judges a round at the shooter's drawn tick,
 * `room.ts` `drawnPastOf`): the flinch's end of a reload clip is stamped with the newest snapshot tick in hand when it
 * came (`NetClient.heardTick`) and released, in order behind a reload heard before it, once the drawn tick passes that
 * mark (`RemotePlayers.frame`), as the reload itself is. LATER 1883 fold 1 (the reviews' F1; the same BROWSER
 * ADAPTATION): so is the flinch's CLIP on another's body -- started at that release, run on by the drawn ticks past the
 * mark, so the drawn flinch is the one the room's poser lays at the drawn tick (`./net/hitPose`
 * HIT_POSE_FLINCH_DELAY_READING); a marked death ends it at the drawn death, not at the `kill`'s arrival. Was: the clip
 * started at the event, drawn about the interpolation delay (~6-7.5 ticks) ahead of the judged pose. LATER 1883 fold 2
 * (the design read `pilot/kill/DESIGN-1883-page-clock.md`; Codex delta 1 and 2, Fable delta N1): its phase is DERIVED
 * each frame from the drawn tick, `(drawn - (mark - FLINCH_DRAWN_ORIGIN_ADAPTATION)) / TICK_HZ` (`./remotePoseRules`
 * `stepFlinch`'s `clock`), never run on by the frame's `dt` -- so a snapshot gap holds it with the held body and a
 * clamped, slewed or irregular frame puts nothing off; its start, phase and end within +/-1.5 ticks of the pose the room
 * judges at the drawn tick (the room's whole-snapshot staircase, `drawnPastOf`, against the event's missing tick: the
 * hit is `mark + 1` or `mark + 2`), at any frame rate (`remoteFlinchDrawnClock.test.ts`) -- the residual only a tick on
 * the `flinch` event removes (a wire change, the owner's). Each heard event carries its LIFE, the seat's `spawn` events
 * heard before it (`NetClient.spawnCount`, the counter that gives a drawn body its `spawns`), so an older life's is
 * dropped and a newer one's waits for its body (`releaseHeard`); a door's push is queued on the same clock and in the
 * same order (`pushMotion`). The original's copy (r0004; the design note's review 1a/1b, reading, pending review):
 * started at the 0xf message's receipt from time zero (`FUN_002bd720` D4:L169546-169561 -> `FUN_0058d710` 0xf
 * D4:L486577-486579 -> `FUN_005a7f00` -> `FUN_0058e160` D4:L500788 -> `FUN_0028f020` -> `FUN_0028dfa0` D4:L142955, the
 * clock zeroed D4:L142237), advanced each body tick by that console's frame dt (`FUN_00557080` stores it, D4:L457192; the body tick `FUN_00556050`
 * (D4:L456727-457167) calls `FUN_0057f580`, D4:L457158;
 * `FUN_0028d880` D4:L141992-142044, the add D4:L142018-142026, clamped D4:L142027-142033, the first tick's advance
 * suppressed D4:L142008, D4:L142022-142023) -- so through a stall it PLAYS ON on local frame time (nothing reads the
 * network); and it keeps no queue and no life: the message's id is the record's current body (`FUN_002bf110`,
 * called D4:L169554, defined D4:L170562), dropped if dead and played from zero on a new life (the gates D4:L500782-500786). Unread: the dt's
 * producer and cap (research 208), `FUN_00556050`'s early return (D4:L456767-456769), the dispatch point in the frame,
 * whether the id is kept across a respawn (`FUN_0062a108`), the channel's ordering (`FUN_0032a420`). So two parts of
 * this clock are BROWSER ADAPTATIONS that DEPART from the original's copy, on purpose (the port's judge is the room's
 * rewind at the drawn tick, `room.ts` `drawnPastOf`): the HOLD through a snapshot gap (the original plays on), and the
 * LIFE rule (the original has none). The body's own play under the flinch still runs on by dt in a gap (pre-existing).
 * Not on the drawn clock: the stick cut (tested per drawn 30 Hz snapshot here, per 60 Hz tick in the room's poser). A
 * body watched on its command clock (PV-4b; `./matchNet` `spectatePov` -> `NetClient.setCommandClockBody`) has only its
 * feet, yaw and pitch replaced from that clock (`NetClient` `onCommandClock`); its `spawns`, as every other field, stay
 * the room-tick snapshot list's, so the life rule holds for that reason; but its flinch phase is the snapshot clock's:
 * it lags that body's drawn motion by about the interpolation delay (Fable delta N3). Unread (LATER 1883 fold 1, Fable F3): r0004's pose pass
 * `FUN_0057d280` has a branch (D4:L478118-478124) that, on the anim set `DAT_00450790` with the top play's `+0x28` bit 4
 * set -- which the flinch's start sets (`FUN_005a7f00` D4:L500791) -- pushes `DAT_0040a030` overlaid at weight 1; so
 * 'whole body' is unread for that set.
 */
export const FLINCH_LAYER_PLACEHOLDER = 'whole body, from the event' as const;

/**
 * LATER 1883 fold 2 (a BROWSER ADAPTATION, no original: the page's interpolation delay has none; the design read
 * `pilot/kill/DESIGN-1883-page-clock.md` section A): the ticks before its mark a marked flinch's or door push's origin
 * stands on the drawn-tick axis. Not tuned: the event carries no tick (`FUN_002bd790` D4:L169566-169590; `protocol.ts`
 * `flinch`), so the hit is `mark + 1` or `mark + 2` (the event leaves before its tick's snapshot, snapshots every 2
 * ticks), mean `mark + 1.5`; the room's pose at the hit tick is one tick in, and its whole-snapshot staircase adds a mean
 * tick (`drawnPastOf`: N(d) - d uniform on (0, 2]) -- so the mean judged phase at drawn d is `d - mark + 0.5` ticks.
 * The band it leaves, page minus room: H even [-0.5, +1.5], H odd [-1.5, +0.5] -- within +/-1.5 ticks, mean 0 (0 would
 * give [-2, +1], mean -0.5).
 */
export const FLINCH_DRAWN_ORIGIN_ADAPTATION = 0.5;

/**
 * RELOAD-HITPOSE F1 (ONE-CLOCK): an event on another body heard under a mark (`RemotePlayers.reload`, `flinch`, `died`),
 * waiting for the drawn tick past it -- a reload to start, or a flinch's or a death's end of one; LATER 1883 fold 1: a
 * flinch's clip to start, with its end of a reload; fold 2: a door's push (`pushMotion`), and each event's `life`, the
 * seat's `spawn` events heard before it (`NetClient.spawnCount`; absent from a caller that names none).
 */
type HeardEvent = ({ kind: 'reload'; posture: ReloadStance | null; seconds: number; family: ReloadItem | null; moving: boolean }
  | { kind: 'flinch'; clip: string } | { kind: 'push'; clip: string } | { kind: 'death' }) & { mark?: number; life?: number };





/**
 * REMOTE_STEP_STICK_READING (2026-10-02, research 91 section 22.3): `FUN_005a39b0` (460385-460434) picks the step or the
 * stealth step by the actor's controller's three stick floats (past +-0.5); another player's controller on a console is
 * not read, so the page takes its replicated ground motion's forward and right (`BodyState.groundForward/Right`, the
 * mover's stick) and their larger magnitude, as the page's own walk takes its stick (`./walkSounds`). The footfall's
 * gate is the actor's `+0xe0` bit 2 (`FUN_005a3570` D:L460295), set by `FUN_00552850` (D:L418748-418861, research 179
 * section 11.20) on the viewer's own actor and at most three others within 500 units: `footfallsHeard`
 * (FOOTFALL_CAP_READING, FOOTFALL_NEAREST_READING).
 */
export const REMOTE_STEP_STICK_READING = 'ground motion forward/right' as const;

/**
 * NU-7 G1 (research 325 §1.4, §5; reading, pending review): another console's copy plays the thrower's standing throw from
 * the Push Blend (`network_log`, research 230 §5.2.11's reading; D:L441900, D:L446408-446416, D:L160789-160796,
 * D:L160762-160766, D:L445755-445756) and its `throw_whoosh` sounds on the copy's own phase (`FUN_00550ef0` ->
 * `FUN_0057a330` D:L418454 -> `FUN_0028c9e0` D:L439009, no controller test D:L134377-134450): the body's own clip's
 * callbacks, played (`RemotePlayers.takeThrowCallbacks`). Open: the arguments of `FUN_00588bc0` at D:L445756 (not
 * recovered by the decompiler), the `network_log` bit; settles: capture NU7-3.
 */
export const REMOTE_THROW_GRUNT_READING = 'the body\'s own clip' as const;

/**
 * A living remote body's footfall to sound (`remoteFootfall`), with its id and its feet (the floor's material there), and
 * since PAR-8 its facing (`yaw`, degrees, the replicated mover's): the line its footprint runs along -- `FUN_005a3570`
 * prints beside the step's sound (`FUN_005a3280`, `./matchEffects`; web research 257 s1). `RemotePlayers` always passes
 * it; a caller without a facing (a test of the sound alone) prints nothing.
 */
export type RemoteStepHook = (id: number, step: RemoteStep, feet: [number, number, number], yaw?: number) => void;

/**
 * PAR-41 (RE-5's dev read, `./devSeen`): one drawn body as `RemotePlayers.seenForDev` gives it -- its fields copied when
 * read, and its group, the node drawn, to be read and never written. A browser adaptation: no original.
 */
export interface SeenRemoteBody {
  readonly id: number;
  /** A hostage's index among the map's escortees (`setEscortee`), or null for a player. */
  readonly escortee: number | null;
  /** Alive in the snapshot the body was last drawn from, or null before one. */
  readonly alive: boolean | null;
  readonly deadFor: number;
  readonly deathClip: string | null;
  /** The clip its `Play` plays and the clip's key (`Play.animStats`), or null before its first play. */
  readonly anim: { readonly clip: string; readonly frame: number } | null;
  readonly group: Object3D;
  /** The body's fittings by `character.rdr` name (`BodyView.stats.fittingNames`). */
  readonly fittingNames: readonly string[];
}

/** PAR-41: what `RemotePlayers.seenForDev` gives -- the drawn bodies, the ghosts (`markGhost`), the gear asked by id. */
export interface SeenRemotes {
  readonly bodies: readonly SeenRemoteBody[];
  readonly ghosts: readonly number[];
  readonly gearShown: ReadonlyMap<number, readonly string[]>;
}

/**
 * REMOTE_WAKE_PACE_READING (research 86 s5.4, s7.2): the others' ripples' pace class -- `FUN_005b52b0` takes it from the
 * body's own velocity (`FUN_0058a820`, speed^2 at 0.25 and 400); whether the remote controller (`CRemoteCtrl`) writes
 * that velocity on another console's copy, and from what, is not read. The page takes the snapshot's replicated
 * `vx` / `vy` / `vz` (the room's mover's), as the local walker's own.
 */
export const REMOTE_WAKE_PACE_READING = "the snapshot's velocity" as const;

/**
 * REMOTE_WAKE_HOSTAGE_READING (research 86 s5.4, s7.2): a hostage's copy keeps no wake. The investigation reads the
 * probe chain to `FUN_005b52b0` for every SEAL body (the `CZSealBody` table's slots); whether the hostages' bodies are
 * on that chain is not read, and the page leaves them out.
 */
export const REMOTE_WAKE_HOSTAGE_READING = 'none' as const;

/** REMOTE-RELOAD: the clip families a `reloadSound` may name (`./reloadClip` `ReloadItem`). */
const RELOAD_FAMILIES: ReadonlySet<string> = new Set<ReloadItem>(['rifle', 'pistol', 'shotgun', 'pump', 'm203']);

export class RemotePlayers {
  /** WALL-CAM: FUN_0029a950 reads the followed actor's posed skeleton root (research 382 §2). */
  cameraRoot(id: number): number | null {
    return this.remotes.get(id)?.play.rootY() ?? null;
  }

  /**
   * PV-5b (the player's view; product track, a browser adaptation with no original -- research 402 s2, plan PV.R6): the
   * one body the player's view draws from its head, hidden as the owner's own body is in his first person; null none.
   * Kept by id, as the ghosts are (a copy built later for the id is hidden too; `clear` forgets it); applied at once and
   * on every `frame` after. What it hides is the body's group: the body, its held and carried weapons, its hands' clips.
   * What it does not: its play still runs (its posed root, `cameraRoot`, is the rig's own input; its clips' sounds still
   * fire), its weapon's node still answers `weaponFrame` (the owner's first person keeps his muzzle flash), and a round's
   * tracer and report are the effects' and the sound's, not the body's. `headAt` (the name tag's anchor) goes with the
   * body, as the owner sees no tag of his own; so does every other reader of a hidden group (`aimDistance`, `aimBodies`,
   * `aimRecords`, `neckAt`: the watcher's own aim and sight, none for a dead or spectating page). A remote body casts no
   * shadow to hide (`applyZoneGate`'s note).
   */
  setPovHidden(id: number | null): void {
    if (id === this.povHidden) return;
    const was = this.povHidden === null ? undefined : this.remotes.get(this.povHidden);
    if (was?.povHid) { was.povHid = false; was.view.group.visible = true; }
    this.povHidden = id;
    const now = id === null ? undefined : this.remotes.get(id);
    if (now && now.view.group.visible) { now.povHid = true; now.view.group.visible = false; }
  }
  private povHidden: number | null = null;

  /**
   * PV-5b (plan PV.R6, LATER 897): whether a body is on a turret, as this page draws it (`setMountPose`'s answer, the
   * turrets' own state): the player's view falls back to the follow for a head view on one. The body's wire does not
   * carry it.
   */
  mounted(id: number): boolean {
    return (this.mountPose?.(id) ?? null) !== null;
  }

  /**
   * Research 303: the others' VICTORY DANCES (`./netPage`'s `victory`: the room's variant, `elapsed` in for a joiner) --
   * on the body's own `Play`, a dance heard before its body is drawn held until it is (its clock running meanwhile); a
   * stop, a death or a `clear` ends it. The clips are the map's (`./victoryData` `withVictoryClips`): none in its place.
   */
  private readonly pendingVictories = new Map<number, { serial: number; clip: string; elapsed: number }>();
  /** Each drawn body's dance and its clip's frame (the browser spec's hook). */
  victoryStates(): { id: number; clip: string | null; frame: number | null }[] {
    return [...this.remotes.values()].map((r) => ({ id: r.id, clip: r.play.victoryState()?.clip ?? null, frame: r.play.animStats()?.frame ?? null }));
  }
  /**
   * PAR-41 (RE-5's dev read, `./devSeen`; the dev hook's `devSeen()`): each drawn body, the ghosts and the gear asked, as
   * the development instrument reads them -- copies made at the call, so a write to what it gives changes nothing kept
   * (a body's group is the node drawn: read, never written). Read only; a browser adaptation, changing nothing drawn.
   */
  seenForDev(): SeenRemotes {
    const bodies = [...this.remotes.values()].map((r): SeenRemoteBody => {
      const anim = r.play.animStats();
      return {
        id: r.id, escortee: r.escortee, alive: r.snap ? r.snap.alive : null, deadFor: r.deadFor, deathClip: r.deathClip,
        anim: anim ? { clip: anim.clip, frame: anim.frame } : null, group: r.view.group, fittingNames: [...r.view.stats.fittingNames],
      };
    });
    const gearShown = new Map<number, readonly string[]>();
    for (const [id, names] of this.gearShown) gearShown.set(id, [...names]);
    return { bodies, ghosts: [...this.ghosts], gearShown };
  }
  /** A seat's dance started (`clip`) or stopped (null). */
  victory(id: number, serial: number, clip: string | null, elapsed = 0): void {
    const r = this.remotes.get(id);
    if (!clip) { this.pendingVictories.delete(id); r?.play.stopVictory(); return; }
    if (r) r.play.startVictory(serial, clip, elapsed);
    else this.pendingVictories.set(id, { serial, clip, elapsed });
  }
  /**
   * LATER 31 (research 249 §1): the replay mode's re-told welcome (a seek) -- every body's dance stopped and its record of
   * the serials seen forgotten (`Play.resetVictory`), a held one dropped, so the fold's dances told after the welcome
   * (RE-1: each at its `elapsed` at the target) are drawn whatever was seen at the old playhead. `./netPage` calls it in
   * the replay mode only: a live page keeps refusing a stale or repeated serial.
   */
  resetVictories(): void {
    this.pendingVictories.clear();
    for (const r of this.remotes.values()) r.play.resetVictory();
  }

  private readonly remotes = new Map<number, Remote>();
  private map: LoadedMap | null = null;
  private lighting: Lighting | null = null;
  private clips: PlayClips | null = null;
  private kitOf: SideKit | null = null;
  private readonly teams = new Map<number, Team>();
  /** FBA.R10: optional authored appearance keys, independent of the native ARMORY type and its loadout. */
  private readonly characterKeys = new Map<number, string>();
  /** Protocol 7: each player's kit as the room named it (a `spawn`, the welcome's players). */
  private readonly kits = new Map<number, number[]>();
  /** Protocol 9: each player's character type as the room named it (a `spawn`, the welcome's players). */
  private readonly types = new Map<number, number>();
  private typeKit: ((team: Team, type: number) => readonly number[]) | null = null;
  /** XR-06: the gear shown beyond the body's own (the bomb carrier's satchel), by player id: laid on each body built. */
  private readonly gearShown = new Map<number, Set<string>>();
  /** HX-2: the ids the room names hostages, each its escortee (an index of the map's, or its character's name). */
  private readonly escortees = new Map<number, number | string>();
  /** HX-2: each hostage's opacity, and whether the rescued fade runs it down (`setOpacity`). */
  private readonly opacities = new Map<number, { opacity: number; fading: boolean }>();

  /** `steps`: each living body's footfalls (`remoteFootfall`), for the page's sounds; null hears none. */
  constructor(private readonly scene: Scene, private readonly steps: RemoteStepHook | null = null) {}

  /** The effects the others' wakes and splashes play through (`wade`): the page's own keeper's; null plays none. */
  private effects: TraversalEffects | null = null;

  /**
   * The others' wake (research 86 s5.4): the effects their ripples and splashes play through -- the page's `Effects`, the
   * one its own SEAL's `TraversalPage` keeper takes. The ripples the old ones ran are stopped first.
   */
  setEffects(effects: TraversalEffects | null): void {
    this.clearWakes();
    this.effects = effects;
  }

  /**
   * FLASH-GLOW-BODIES, the per-body warm (product track, a renderer warm-up; no pixel and no game timing changed): what
   * compiles a body's draws ahead of the frame that needs them -- the page's `ViewerRenderer.prepare` on the scene and
   * camera the bodies are drawn with. Each body `add` builds is its own node build and, skinned on WebGL2, its own
   * program in every render context three keys (the canvas's and the flash glow's target; evidence
   * `flash-lag-2026-11-08/PER-BODY-PROGRAM-CAUSE.md`), and nothing prepared the others' bodies: a full lobby's first
   * flashbang built and linked one program per body in view inside one frame. So each body is handed over when it is
   * built -- a joiner, a respawn on a new appearance or side, an escortee -- and again when a drawn body's kit hangs new
   * models; `stale` turns true once that body is no longer the one drawn for its id. Null: none (the default).
   * The cost moves, it does not vanish: a mid-match joiner links one program per render context in its spawn's frames
   * (~5-10 ms on the T4, ~100 ms on a weak GPU), off the draw. And the queue is `prepare`'s two lanes with the glow jobs
   * on its tail behind every canvas job, so on a weak GPU a flash within ~1.5-2 s of a 15-body spawn wave can still
   * find some bodies' glow builds not yet run -- those build in the flash's frame, as before.
   */
  setPrepare(prepare: ((objects: Object3D[], stale: () => boolean) => void) | null): void {
    this.prepare = prepare;
  }
  private prepare: ((objects: Object3D[], stale: () => boolean) => void) | null = null;
  /** `r`'s whole group to `prepare`, stale once `r` is not the body drawn for its id. */
  private prepareBody(r: Remote): void {
    this.prepare?.([r.view.group], () => this.remotes.get(r.id) !== r);
  }

  /**
   * Every body's wading ripples stopped and forgotten (RIPPLES_AT_ROUND_CLEAR_READING, `./traversalPage`): a round's
   * clear, beside the page's own (`matchMount.ts`'s `roundClear`, `main.ts`'s `clearDecals`) -- a body whose seat's
   * `spawns` is unchanged keeps its copy, so its respawn clears nothing. The next frame in the water starts one afresh.
   */
  clearWakes(): void {
    for (const r of this.remotes.values()) r.wake?.keeper.clear();
  }

  /**
   * The remote wake (research 86 s5.4): `FUN_005b52b0` (D:L469810-469913) runs on each liquid hit of every SEAL body's
   * ground probe, with no locality test -- `FUN_00550570` -> `FUN_005b0420` (D:L417771) -> `FUN_005b5d40` (D:L467055) ->
   * `FUN_005b52b0` (D:L470243) -- so the page draws another body's wake as its own SEAL's: the water over its replicated
   * feet on this page's floor (`probeWater`, the first surface at or over the feet, as `Traversal.water`), the ripple
   * that line asks for (`rippleOf`; its pace REMOTE_WAKE_PACE_READING) on the body's own keeper; dead in the water both
   * stopped and forgotten and none started (D:L469904-469913), a death out of the water stopping nothing; and a fall into
   * the water -- in the air this frame or the last, no water over the feet the frame before -- `seal_fall_in_water` at
   * the water point (D:L469892-469896; the local `waterLand`).
   */
  private wade(r: Remote, snap: PlaySnapshot & { alive: boolean }): void {
    const w = r.wake ??= { keeper: new RippleKeeper(), depth: 0, airborne: false };
    if (this.tiltGrid === undefined) this.tiltGrid = this.map?.ground ? groundGrid(this.map.ground) : null;
    const grid = this.tiltGrid, [x, y, z] = snap.feet;
    const line = grid ? probeWater(grid, x, z).find((h) => h >= y) ?? null : null;
    const depth = line === null ? 0 : line - y;
    const at: [number, number, number] = [x, line ?? y, z];
    const fx = this.effects;
    if (fx && depth > 0 && w.depth <= 0 && (snap.airborne || w.airborne)) fx.play(FALL_IN_WATER, { position: [...at], velocity: [0, 0, 0], normal: [0, 1, 0] });
    w.depth = depth;
    w.airborne = snap.airborne;
    if (!snap.alive) { if (depth > 0) w.keeper.clear(); return; }
    w.keeper.frame(fx, rippleOf(line, y, snap.stance, [snap.vx, snap.vy, snap.vz], at));
  }

  /** PF-25: the page's own feet, the footfall cap's listener (`footfallsHeard`); null hears every living body. */
  private listener: [number, number, number] | null = null;
  /** LATER 1051: the camera's bound body when not the page's own (`setBound`), the cap's listener then; null, the own. */
  private bound: number | null = null;

  /**
   * NU-4 (research 317 s1.8, s5 B1): the room's rules (the welcome's, `./netPage`), which the corpse rule reads
   * (`corpseShownS`). Until told, the page's own default (`NetPage`'s, the respawn rules); another seat's corpse lies
   * until its seat is alive under both.
   */
  setRules(rules: Rules): void {
    this.rules = rules;
  }
  private rules: Rules = 'respawn';
  /** The others whose footfalls this frame's play may sound (`footfallsHeard`), chosen once a frame; null: all. */
  private heard: Set<number> | null = null;

  /**
   * LATER 1051 (`footfallsHeard`'s `bound`): the body the camera is bound to when it is not the page's own -- a dead
   * player's watched teammate, a spectator's followed player (`SpectatorView.boundId()`, through `NetPage.frame`) --
   * set each frame before `frame`; null, the own body (or none: FOOTFALL_UNBOUND_PLACEHOLDER).
   */
  setBound(id: number | null): void {
    this.bound = id;
  }

  /**
   * PF-25 (FOOTFALL_CAP_READING): where the page's own body stands, set each frame before `frame` -- the three nearest
   * others within 500 units of it are heard; null (no body: the watcher, a spectator's free view) hears every one
   * unless a bound body stands in (`setBound`, LATER 1051).
   */
  setListener(feet: readonly [number, number, number] | null): void {
    this.listener = feet ? [feet[0], feet[1], feet[2]] : null;
  }

  /**
   * A new map (its bodies, textures, and each side's two firearms): every remote is rebuilt from it on its next snapshot.
   * `typeKit`: each side's types' kits by id (`./loadout` `typeLoadout`), the kit a body is drawn with until its own is named.
   */
  setMap(map: LoadedMap | null, lighting: Lighting, kitOf: SideKit | null, typeKit: ((team: Team, type: number) => readonly number[]) | null = null): void {
    this.clear();
    this.kits.clear();
    this.types.clear();
    this.escortees.clear();
    this.opacities.clear();
    this.typeKit = typeKit;
    this.map = map;
    this.lighting = lighting;
    this.kitOf = kitOf;
    this.volumes = null;
    this.tiltGrid = undefined;                                       // PRONE-TILT: the new map's floor, built on first use
  }

  setClips(clips: PlayClips | null): void {
    this.clips = clips;
    this.volumes = null;
    for (const r of this.remotes.values()) r.play.setClips(clips);
  }

  /**
   * MAP-10b (research 215 s7): a living body's pose on a turret by its id -- the turret anim set's mount clip, its hold,
   * the release's reversed clip (`./turretPage` `turretPose`) -- drawn in place of its own play while it returns one,
   * over a flinch (the room starts none on a mounted body). Null: none.
   */
  setMountPose(pose: ((id: number) => TraversalPose | null) | null): void {
    this.mountPose = pose;
  }
  private mountPose: ((id: number) => TraversalPose | null) | null = null;

  /** Every clip a body is drawn with (`PlayClips`), for the pages that time their own clips (`./turretPage`). */
  playClips(): PlayClips | null {
    return this.clips;
  }

  /** PRONE-TILT: the map's ground grid for the bodies' floor picks (`groundGrid`, built once a map), or null. */
  private tiltGrid: Grid | null | undefined = undefined;

  /**
   * PRONE-TILT (`./rootTilt`, research 217 s7): one body's root tilt advanced by `dt` once a 30 Hz game frame
   * (`GAME_FRAME_DT`, the walker's `tiltClock`; PRONE-TILT-2, the EPH pass's Q2) -- each frame it writes, the floor picked under its feet (`FUN_005b0420`'s pick, as `Walker.tiltFloorNormal`; kept when it
   * misses) and the rule stepped on the snapshot's top play (`tiltTopOfSnapshot`). The quaternion it wrote, or null.
   */
  private remoteTilt(r: Remote, snap: PlaySnapshot, dt: number, hostage = false): RootTiltState['q'] {
    const t = r.tilt ??= { acc: 0, state: rootTiltStart(), normal: [0, 1, 0] };
    t.acc += Math.max(0, dt);
    // PRONE-TILT-2 (the EPH pass, Q2; proven): once a 30 Hz game frame, as the walker's `tiltClock` (D:L417863).
    for (let n = 0; t.acc >= GAME_FRAME_DT - 1e-9 && n < 8; n++) {
      t.acc -= GAME_FRAME_DT;
      const pick = (): Vec3 => {                                    // only on a tick the rule writes (`TiltInput.normal`)
        if (this.tiltGrid === undefined) this.tiltGrid = this.map?.ground ? groundGrid(this.map.ground) : null;
        const grid = this.tiltGrid, [x, y, z] = snap.feet;
        // LATER 785: the drawn stance keys the lift (`REMOTE_PROBE_STANCE_READING`: the stance word is not on the wire).
        const floor = grid ? selectFloor(probeGround(grid, x, z), y + probeLiftOf(snap.stance), y) : null;
        if (floor) t.normal = [floor.normal[0], floor.normal[1], floor.normal[2]];
        return t.normal;
      };
      t.state = remoteTiltStep(t.state, snap, pick, hostage);
    }
    if (t.acc >= GAME_FRAME_DT) t.acc = 0;                         // a backlog past 8 frames is dropped
    return t.state.q;
  }

  /**
   * INT-NET-2 (research 84 §19): the distance along the eye's unit `dir` to the nearest living body drawn, within `reach`,
   * or null -- the aim point `FUN_005aa6e0` takes on a body (`./fire` `FireSource.targetDistance`). Each body on the
   * room's bone boxes (BONE-BOXES, research 398 s1: the nearest box the line enters, any bone's; `./net/hitVolumes`
   * `bodyVolumes` / `rayBody`, its type's stance volumes as `Room.volumesOf` picks
   * them, from the page's own bodies as the loopback's are: `./teamBody` `hitBodiesOfPage`) at its drawn feet, yaw and
   * posture: the page converges on the shape the room judges the hit by. Ported from Chris's browser-beta-v5 (d578f347,
   * `remotePlayers.ts` `aimDistance`), whose raycast against the skinned meshes (skinned on the CPU every shot) is not
   * taken: the drawn mesh is not what decides the hit.
   */
  aimDistance(eye: Vec3, dir: Vec3, reach: number): number | null {
    let best: number | null = null;
    for (const r of this.remotes.values()) {
      const s = r.snap;
      if (!s?.alive || !r.view.group.visible) continue;
      const t = this.aimNearest(r, s, eye, dir, reach);           // PAGE-AIM-ALLOC: `rayBody(.., aimBody)`'s distance
      if (t !== null && (best === null || t < best)) best = t;
    }
    return best;
  }

  /**
   * FIX A (LATER 1619; research 458 s3): every living drawn body by id, as `aimDistance` casts it (the drawn body, else its
   * stance volumes at the snapshot's feet, yaw, posture, tilt and peek) -- what another's or the page's own hand grenade
   * bounces off in flight (`./grenadeCore` `GrenadeSource.bodies`; r0004 HandleBounce `FUN_003eb0e0`, the flight's query
   * testing characters, the DiIntersect ctor D4:L201043). A hostage's copy among them, as the room's `bodyCast` meets it.
   */
  grenadeBodies(): { id: number; body: HitBody }[] {
    const out: { id: number; body: HitBody }[] = [];
    for (const r of this.remotes.values()) {
      const s = r.snap;
      if (!s?.alive || !r.view.group.visible) continue;
      const body = this.aimBody(r) ?? bodyVolumes(s.feet, s.yaw, s.stance, this.aimVolumes(r), s.rootTilt, s.peek ?? 0);
      out.push({ id: r.id, body });
    }
    return out;
  }

  /**
   * The volumes `aimDistance`, `aimBodies` and `aimRecords` cast a body on: its bone boxes (BONE-BOXES, research 398 s1).
   * HIT-POSE (research 217 s3.6): a player's drawn skeleton's (`Play.drawnBody`: the copy's animator pose, as the room
   * hits its own live pose of the body, `../../match`
   * `Room.hitPose`), so the aim point converges on the body drawn; a hostage's too (LATER 831, research 237 s2.5: its
   * copy's No_weapon pose, as the room's hostage poser judges it, `Room.hostagePose`; the claim point LATER 1141 vouches
   * and the order's pick meet what the room meets). A body on a turret (`./net/hitPose` `HIT_POSE_MOUNT_READING` 'idle':
   * the room meets a mounted gunner on its idle set, its poser not fed the turret's clip), a copy not yet played, or a
   * stand-in without it: the
   * type's stance volumes at the snapshot's feet, yaw and posture -- PRONE-TILT; LEAN-HIT (issue #752): the snapshot's held
   * peek (the wire's -1 / 0 / 1) posing the lean set, as the room's idle path does. PAGE-AIM-ALLOC: the drawn body, or
   * null for the stance volumes' cast (`aimVolumes`, through `bodyNearest` / `bodyRecords`, built only past the cull).
   */
  private aimBody(r: Remote): HitBody | null {
    const mounted = HIT_POSE_MOUNT_READING === 'idle' && (this.mountPose?.(r.id) ?? null) !== null;
    return mounted ? null : r.play.drawnBody?.() ?? null;
  }

  /**
   * PAGE-AIM-ALLOC (a browser adaptation: no value of the game's changes): a body's stance volumes for the cast without a
   * drawn body (`aimBody` null), as `aimBody` took them -- a hostage's own, else its type's.
   */
  private aimVolumes(r: Remote): StanceVolumes | null {
    return typeof r.escortee === 'number' ? this.escorteeVolumesOf(r.escortee) : this.volumesOf(r.team, r.type);
  }

  /**
   * PAGE-AIM-ALLOC: the nearest record the ray makes on `r`'s aim body -- `rayBody`'s, on the drawn body `Play` keeps
   * (refreshed once a pose, `Play.drawnBody`), else on the stance volumes at the snapshot's feet, yaw, posture, tilt and
   * peek through `bodyNearest`, which culls before it builds a tilted matrix (as the room's `bodyRecords`). Null: none.
   */
  private aimNearest(r: Remote, s: NonNullable<Remote['snap']>, eye: Vec3, dir: Vec3, reach: number): number | null {
    const drawn = this.aimBody(r);
    if (drawn) return rayNearest(eye, dir, reach, drawn);
    return bodyNearest(eye, dir, reach, s.feet, s.yaw, s.stance, this.aimVolumes(r), s.rootTilt, s.peek ?? 0);
  }

  /** PAGE-AIM-ALLOC: every record the ray makes on `r`'s aim body, into `sink` (`aimNearest`'s two bodies). */
  private aimCast(r: Remote, s: NonNullable<Remote['snap']>, eye: Vec3, dir: Vec3, reach: number, sink: RecordSink): void {
    const drawn = this.aimBody(r);
    if (drawn) rayRecords(eye, dir, reach, drawn, sink);
    else bodyRecords(eye, dir, reach, s.feet, s.yaw, s.stance, this.aimVolumes(r), s.rootTilt, s.peek ?? 0, sink);
  }

  /**
   * HX-4a (research 239 s1; `./net/hostageOrder` `ORDER_PICK_READING`): every living drawn body the ray meets within
   * `reach`, by id, at the distance `aimDistance` measures it -- the hostage order's pick (`FUN_005aa6e0`: the nearest body
   * before a blocking surface, `crosshairPick`), a hostage's body among the others'. A hostage on its own character's
   * capsules (`escorteeVolumesOf`, as `aimDistance` and the room's `hostageVolumes` take it; HX-OBEY, research 239 s9.3:
   * it was cast on SEAL type 0's, a shape the room never judges a hostage by).
   */
  aimBodies(eye: Vec3, dir: Vec3, reach: number): { id: number; distance: number }[] {
    // PAGE-AIM-ALLOC: the list and its entries are this method's own, reused -- valid until the next call (every caller
    // reads it at once: `crosshairPick`, the firearm's `bodyDistances`); never kept or written by a caller.
    const out = this.aimBodiesOut, pool = this.aimBodiesPool;
    let n = 0;
    for (const r of this.remotes.values()) {
      const s = r.snap;
      if (!s?.alive || !r.view.group.visible) continue;
      // HIT-POSE; PRONE-TILT; LEAN-HIT: as `aimDistance` (a hostage's snapshot carries no peek: `escorteeSnapshot`)
      const t = this.aimNearest(r, s, eye, dir, reach);
      if (t === null) continue;
      const hit = pool[n] ?? (pool[n] = { id: 0, distance: 0 });
      hit.id = r.id; hit.distance = t;
      out[n++] = hit;
    }
    out.length = n;
    return out;
  }
  private readonly aimBodiesOut: { id: number; distance: number }[] = [];
  private readonly aimBodiesPool: { id: number; distance: number }[] = [];

  /**
   * BONE-BOXES (research 398 s1, s2): the distance of every record the line makes on every living drawn body within
   * `reach` -- one for each bone box it enters, the bodies' together, nearest first, a record at the distance of the one
   * before it dropped (the walk's strict test, `FUN_003c9b70` D:L319990) -- each a surface the page's own walk of its
   * round goes on past (`./fire` `FireSource.bodyDistances`), as the room's walk cuts its range at each. A prediction for
   * the page's marks only: the room decides the hit.
   */
  aimRecords(eye: Vec3, dir: Vec3, reach: number): number[] {
    // PAGE-AIM-ALLOC: the list is this method's own, reused -- valid until the next call (the firearm's walk copies it at
    // once: `../fire` `bodySurfaces`); the same records, sorted the same way, each one past the one before it kept.
    const out = this.aimRecordsOut;
    this.aimRecordsCount = 0;
    for (const r of this.remotes.values()) {
      const s = r.snap;
      if (!s?.alive || !r.view.group.visible) continue;
      this.aimCast(r, s, eye, dir, reach, this.aimRecordsSink);
    }
    out.length = this.aimRecordsCount;
    out.sort(ascending);
    let kept = 0, before = 0;
    for (let i = 0; i < out.length; i++) {
      const t = out[i]!;
      if (i === 0 || t > before) out[kept++] = t;
      before = t;
    }
    out.length = kept;
    return out;
  }
  private readonly aimRecordsOut: number[] = [];
  private aimRecordsCount = 0;

  /**
   * SHOT-LEDGER, an adaptation: a playtest instrument (B-16; it never changes the game). The first record the line makes
   * on any living drawn body within `reach` -- the same cast `aimRecords` makes (`aimCast`, on the drawn body or the
   * stance volumes) -- as the body's id, the bone box and its part (`./net/hitVolumes` `NO_PART` for a bone that takes
   * nothing) and the distance along the line; null, none. What the page expected of a round it sent, for the playtest
   * report's ledger (`./net/shotLedger` `PageShot`). Reads only: nothing drawn or sent changes.
   */
  aimFirst(eye: Vec3, dir: Vec3, reach: number): { id: number; bone: number; part: number; distance: number } | null {
    let best: { id: number; bone: number; part: number; distance: number } | null = null;
    for (const r of this.remotes.values()) {
      const s = r.snap;
      if (!s?.alive || !r.view.group.visible) continue;
      this.aimCast(r, s, eye, dir, reach, (part, t, bone) => {
        if (best === null || t < best.distance) best = { id: r.id, bone, part, distance: t };
      });
    }
    return best;
  }
  private readonly aimRecordsSink: RecordSink = (_part, t) => { this.aimRecordsOut[this.aimRecordsCount++] = t; };

  /** Each side's types' stance volumes, built once a map and its clips (`Room`'s rule: the type's, its side's first's, the SEAL's). */
  private volumes: Record<Team | 'escortees', (StanceVolumes | null)[]> | null = null;
  /** HX-2: a hostage's volumes, as `Room.volumesOf({ escortee })`: its own, the first hostage's, SEAL 1's. */
  private escorteeVolumesOf(index: number): StanceVolumes | null {
    this.volumesOf('seal', 0);
    const list = this.volumes!.escortees;
    return list[index] ?? list[0] ?? this.volumes!.seal[0] ?? null;
  }
  private volumesOf(team: Team, type: number): StanceVolumes | null {
    if (!this.volumes) {
      const bodies = this.map ? hitBodiesOfPage(this.map, this.clips) : { seal: [], terrorist: [], escortees: [] };
      const built = new Map<object, StanceVolumes>();
      const side = (list: readonly (HitBodyOfPage | null)[]): (StanceVolumes | null)[] => list.map((h) => {
        if (!h) return null;
        let v = built.get(h);
        if (!v) { v = stanceVolumes(h); built.set(h, v); }
        return v;
      });
      this.volumes = { seal: side(bodies.seal), terrorist: side(bodies.terrorist), escortees: side(bodies.escortees ?? []) };
    }
    const side = this.volumes[team];
    return side[type] ?? side[0] ?? this.volumes.seal[0] ?? null;
  }

  /** A player's team, from the server's `welcome` / `joined` / `promoted`. */
  setTeam(id: number, team: Team): void {
    this.teams.set(id, team);
    const r = this.remotes.get(id);
    if (r && r.team !== team) this.remove(id);
  }

  /** XR-06: a player's side as the room named it, or null (`./bombPage` `teamOf`: the carrier's side). */
  teamOf(id: number): Team | null {
    return this.teams.get(id) ?? null;
  }

  /**
   * XR-06 (research 214 s1; `./bodyView` `HIDDEN_AT_SPAWN`): a piece of a player's gear shown or hidden by its
   * `character.rdr` name -- the bomb carrier's "Satchel", shown on the pickup (`FUN_005bbf10` -> `FUN_0059df60(owner, 1)`)
   * and hidden on a drop or a plant. Kept by id, so a body built later (a respawn, a team change, a map) wears it too.
   */
  setGearVisible(id: number, name: string, on: boolean): void {
    const shown = this.gearShown.get(id) ?? new Set<string>();
    if (on) shown.add(name); else shown.delete(name);
    if (shown.size) this.gearShown.set(id, shown); else this.gearShown.delete(id);
    this.remotes.get(id)?.view.setGearVisible(name, on);
  }

  /**
   * HX-2 (web sprint 31; research 238 §1, §3): the room names `id` a hostage -- `which` its index among the map's
   * escortees (`chartype.rdr` order) or its `character.rdr` character (`mp_fem2`, as HX-1's welcome list names it). Its
   * body is that escortee's (`./teamBody` `escorteeBody`; none, and the id is not drawn, when the map has no such body),
   * played in the No_weapon set by its stance and speed (`escorteeSnapshot`), no weapon hung, no binoculars raised. A
   * drawn body of another kind is rebuilt on its next snapshot.
   */
  setEscortee(id: number, which: number | string): void {
    if (this.escortees.get(id) === which) return;
    this.escortees.set(id, which);
    this.remove(id);
  }

  /**
   * HX-2: a hostage's opacity, 0..1 (HX-1's `hostageState`: 1 shown, 0 hidden). `fading` (rescued: the AI's state 0x11)
   * runs it down from there at `HOSTAGE_FADE_READING` a second on this page (each console fades its own copy, 199 §12.3);
   * at 0 the body is hidden and leaves the aim (HOSTAGE_HIDDEN_READING). Kept by id: a body built later takes it.
   */
  setOpacity(id: number, opacity: number, fading = false): void {
    this.opacities.set(id, { opacity: Math.min(1, Math.max(0, opacity)), fading });
  }

  /** What a remote body's clips are doing (`Play.animStats`), or null with no body drawn for `id`. */
  animStats(id: number): AnimStats | null {
    return this.remotes.get(id)?.play.animStats() ?? null;
  }

  forget(id: number): void {
    this.escortees.delete(id);
    this.opacities.delete(id);
    this.teams.delete(id);
    this.gearShown.delete(id);
    this.kits.delete(id);
    this.types.delete(id);
    this.deathsHeard.delete(id);                                 // NU-11b H1: the seat left; a new seat of its id is first seen afresh
    this.characterKeys.delete(id);
    this.remove(id);
    this.keptDeaths.delete(id);                                  // LATER 939: the seat gone for good, its kept death with it
    this.heardQueue.delete(id);                                  // RELOAD-HITPOSE F1: the seat gone, what was heard for it
  }

  /**
   * A server-named regional appearance; changing it rebuilds the body alone through the native actor path on the next
   * snapshot. The seat's death goes with it (the area (c) review's finding 5): its clip and age into the pending pair the
   * rebuild reads, as a joiner's corpse's do (`hydrateCorpse`); its heard mark (NU-11b H1) is the seat's, kept by `remove`.
   */
  setCharacter(id: number, key: string | null): void {
    if ((this.characterKeys.get(id) ?? null) === key) return;
    if (key === null) this.characterKeys.delete(id); else this.characterKeys.set(id, key);
    const r = this.remotes.get(id);
    if (r?.snap && !r.snap.alive) {
      if (r.deathClip) this.pendingDeaths.set(id, r.deathClip); else this.pendingDeaths.delete(id);
      this.pendingAges.set(id, r.fadeAge);
    }
    this.remove(id);
  }

  /** Read-only copies of the bodies actually drawn, including native fallback when an appearance is unavailable. */
  appearances(): RemoteAppearance[] {
    return [...this.remotes.values()].map((r) => ({ id: r.id, ...r.appearance }));
  }

  /**
   * Protocol 9: a player's character type (its `spawn`, the welcome's players): a drawn body of another type is taken
   * away and built again as this one on its next snapshot, as a new side is (`setTeam`).
   */
  setType(id: number, type: number): void {
    if (!Number.isInteger(type) || type < 0) return;
    this.types.set(id, type);
    const r = this.remotes.get(id);
    if (r && r.type !== type) this.remove(id);
  }

  /** A player's character type as the page knows it (0, SEAL 1 / TERRORIST 1, until named). */
  playerType(id: number): number {
    return this.types.get(id) ?? 0;
  }

  /** ER-2: the bodies carry their owners' raise state (`BodyFlag.Raised`, protocol 14); false, a pre-14 replay's. */
  private raiseField = true;

  /**
   * ENEMY-RAISE ER-2 (protocol 14; reading, pending review): whether the bodies carry their owners' raise state -- the
   * welcome's protocol (`../netPage`: a live room's is this build's, a replay's its recording's). With it each copy's raise
   * replays its owner's state (`BodyFlag.Raised` -> `WeaponInput.raised`: `FUN_002be150` D:L162310-162312); without it (a
   * recording before 14) the copy infers from the trigger and aim (`./weaponRaise` `REMOTE_HAND_RAISE_READING`).
   */
  setRaiseField(on: boolean): void {
    this.raiseField = on;
  }

  /**
   * A player's kit (protocol 7: its `spawn`, the welcome's players): five item ids, or up to 30 -- a launcher claim
   * appends its round after the kit's last record (R4P-103 fresh review F2: `wireKit`; `FUN_005a4b70` D4:L499303-499309,
   * the reading agent/spc-atlas dcd314b4bd), so a taker's `taken.kit`, a resumed seat's `spawn`, the welcome's and a
   * replay's carry six; a drawn body whose kit changed has its two firearms hung again (REMOTE_KIT_APPLY_READING) -- a
   * `spawn`, the welcome's, and a pick-up's `taken.kit` at the accept, at once and with no action on the body (research
   * 324 §1.4: `FUN_0059f0c0` on every console).
   */
  setKit(id: number, kit: readonly number[]): void {
    if (!wireKit(kit)) return;
    this.kits.set(id, [...kit]);
    const r = this.remotes.get(id);
    if (r && !sameKit(r.kit, kit)) this.hang(r, [...kit]);
  }

  /** A player's kit as the page knows it, or null (its side's type's then). */
  playerKit(id: number): readonly number[] | null {
    return this.kits.get(id) ?? null;
  }

  /**
   * One frame: every body at its interpolated state, in its clip. PAR-34 (research 252 s3; ACT.R8): `real` is the frame's
   * real seconds (`./frameTime`, through `NetPage.frame`; default `dt`), which the timed fades count -- a corpse's rule
   * (`corpseShownS`, `fadeAge`; NU-4: none for another seat's, which lies until its seat is alive) and a rescued
   * hostage's (`fadeStep`, `HOSTAGE_FADE_READING`) -- so a body leaves the view
   * and the aim after the same real time at any frame rate, and each body's `Play` (its rifle's lowering countdown,
   * `WeaponRaise`). The clips (the death pose, the flinch, the hands, the
   * binoculars, a hostage's stance change, a victory) are animations and keep the clamped `dt`.
   *
   * RELOAD-HITPOSE F1 (ONE-CLOCK): `drawnTick` is the room's tick the bodies are drawn at (`NetClient.shownTick`); each
   * body's events heard under a mark (`reload`, `flinch`, `died`) are released in order once it passes the mark
   * (`releaseHeard`). Absent (a caller that names none), every one is released at once; null (no snapshot), none.
   * LATER 1883 fold 2: a flinch or door push released from a mark takes its phase from it every frame (`stepFlinch`'s
   * clock), and each event is released only onto the body of its life (the drawn body's `spawns`).
   * LATER 1709 (a browser adaptation, the player's view only: `./netPage` `povBodies`): `subject`, one body drawn on a tick
   * of its own -- the watched player's, today's entry while the others are drawn late by his lead -- whose events are
   * released (and whose spawn drops) at `subject.drawnTick` instead; absent, every body at `drawnTick`.
   */
  frame(
    dt: number, bodies: readonly SpawnedBodyState[], camera: PerspectiveCamera, real = dt, drawnTick?: number | null,
    subject?: { id: number; drawnTick: number | null | undefined },
  ): void {
    this.throwCalls = [];
    for (const p of this.pendingVictories.values()) p.elapsed += dt;
    const seen = this.seenThisFrame;                             // CPS bodies: one set, emptied each frame
    seen.clear();
    // PF-25: the cap's choice, once a frame, before any play runs; HX-2: a hostage takes no slot (research 238 s7: unread)
    this.heard = footfallsHeard(this.escortees.size ? bodies.filter((b) => !this.escortees.has(b.id)) : bodies, this.listener, this.bound);
    for (const b of bodies) {
      seen.add(b.id);
      const r = this.remotes.get(b.id) ?? this.add(b.id);
      if (!r) continue;
      r.povHid = false;                                                 // PV-5b: set again at the frame's end, once drawn
      const pending = this.pendingVictories.get(b.id);
      if (pending) { r.play.startVictory(pending.serial, pending.clip, pending.elapsed); this.pendingVictories.delete(b.id); }
      const wasDead = r.snap?.alive === false;
      const firstSight = r.snap === null;                              // NU-11b H1: this body's first frame on this page
      r.snap = snapshotOf(b);
      r.snap.action = remoteBodyAction(r.snap.action);            // NU-6 R1: every action drawn, the launcher's clips too (was PAR-84's drop)
      const hostage = typeof r.escortee === 'number';   // HX-2: a hostage's body (`setEscortee`)
      if (hostage) r.snap = escorteeSnapshot(r.snap, this.escorteeTransition(r, r.snap.stance, dt));
      if (r.snap.alive) this.ghosts.delete(b.id);                       // PF-28: a ghost drawn again once alive
      // NU-11b H1 (research 314 §4.3; GHOST_BODY_READING): a body first seen dead whose death this page never heard -- a seat
      // made the ghost of the round in play while this page was in it -- is drawn as nothing, as the welcome's ghosts are:
      // the ghost's actor is unseen on every console (`FUN_00543d50` D:L410440-410441, D:L410444-410445, D:L410457-410459).
      else if (firstSight && !hostage && !this.deathsHeard.has(b.id)) this.ghosts.add(b.id);
      // The `kill` event (reliable, no tick) arrives about INTERP_DELAY_MS (`./net/client`) before the body is drawn
      // dead, as the flinch's does (FLINCH_LAYER_PLACEHOLDER): an older alive snapshot keeps the clip `died()` set; only
      // a dead-to-alive change, a respawn, clears it (ported from Chris's browser-beta-v5, d578f347).
      if (r.snap.alive) { r.deadFor = 0; r.fadeAge = 0; if (wasDead || r.restored) r.deathClip = null; } else { r.deadFor += dt; r.fadeAge += real; }
      r.restored = false;                                         // LATER 939: only the rebuilt copy's first frame drops a kept death
      // NU-12 B2 (research 328 R328.1, §4.3 D5; the build brief's F3, F4): the original rebuilds every copy at the round's
      // reload and at its owner's respawn (`REMOTE_RESPAWN_REBUILD_READING`), its first play `Stand` with no blend. The
      // copy is rebuilt on the first body drawn past its seat's `spawn` (a survivor at a round's start, a living seat
      // re-placed by the room's `abandon` or `rebuildWaiting`, a respawn), and on a dead-to-alive change where no spawn is
      // counted: its play's animation dropped (`Play.respawn`; optional for the tests' stand-ins, as `setRifleStowed`)
      // and its binoculars stopped -- a survivor's otherwise lowers its old stance's raise backwards over the new body --
      // and its flinch and its hands' layer dropped (the review's F2: the new stack, `FUN_0028edd0` D:L419420, and the
      // pops, D:L447984, take both). Was: the copy's play kept across the spawn, the last pose eased into `seal_stand`
      // over 0.5 s.
      const counted = b.spawns !== undefined && r.spawns !== undefined && b.spawns !== r.spawns;
      const spawned = counted || (wasDead && r.snap.alive && REMOTE_RESPAWN_REBUILD_READING === 'rebuilt');
      r.spawns = b.spawns;
      if (spawned) { r.play.respawn?.(); r.binocs.stop(); r.flinch = null; r.hands.stop(); r.wake?.keeper.clear(); r.turretRefused = null; r.launcherVeto = false; }
      // NU-11b H1 (the gameplay seat's condition 1): the seat's spawn ends the death this page heard.
      if (spawned) this.deathsHeard.delete(b.id);
      // RELOAD-HITPOSE F1: what was heard for the life before the drawn spawn goes with it; the rest -- heard for the new
      // life, not drawn yet -- waits; then what the drawn tick has passed, in order. LATER 1883 fold 2: by each event's
      // life against the drawn body's `spawns` (`releaseHeard`); the mark decides for an event that names no life, and for
      // every event at a dead-to-alive change with no spawn counted (the review's B3: the life cannot tell it apart).
      // LATER 1709: the watched player's body on its own drawn tick (`subject`), the others on the frame's.
      const tick = subject !== undefined && b.id === subject.id ? subject.drawnTick : drawnTick;
      if (spawned) this.dropHeard(b.id, tick, counted);
      this.releaseHeard(r, tick, b.spawns);
      // The remote wake (`wade`): every SEAL body's, whether drawn or not (REMOTE_WAKE_HOSTAGE_READING: no hostage's).
      if (!hostage || REMOTE_WAKE_HOSTAGE_READING !== 'none') this.wade(r, r.snap);
      // LATER 512b (research 215 section 8.6, "The flinch at the take"): a body on its turret's pose has been taken,
      // and the take pops every play -- `FUN_0058c350`'s `FUN_0058a5e0(actor, 0, 1)` (D:L447984, its loop
      // D:L446796-446798) -- so its flinch, a door's push and the flinch under the push go there; drawn under the pose,
      // they could be drawn again after a short mount. Was: kept.
      const mount = r.snap.alive ? this.mountPose?.(b.id) ?? null : null;   // MAP-10b: the turret anim set's clip
      if (mount) { r.flinch = null; r.under = null; r.coverLand = null; }
      // The flinch (`flinch`) over the body's own play, while it runs (`stepFlinch`); a dead body's is dropped.
      stepFlinch(r, r.snap, dt, this.clips, tick);
      // PRONE-TILT: the root's tilt from this page's own floor under the body, on the walker's tick (`remoteTilt`): a living
      // SEAL's, off a turret; a hostage's while a knock owns its body (PRONE-TILT-2 (5), `escorteeTilts`; its own clips
      // have no window); a corpse's stays level (the page's death poses, CORPSE_TILT_READING), as the room's capsules do.
      if (r.snap.alive && !mount && (!hostage || escorteeTilts(r.snap))) r.snap.rootTilt = this.remoteTilt(r, r.snap, dt, hostage);
      else if (hostage) { r.tilt = undefined; r.snap.rootTilt = null; }
      // PF-28 (GHOST_BODY_READING): a ghost -- dead with no death, seated and never spawned -- is drawn as nothing.
      // HX-2: a hostage's opacity (the rescued fade, `setOpacity`); at 0 it is inactive: not drawn, not aimed at
      const fade = hostage ? this.opacities.get(b.id) : undefined;
      if (fade?.fading) fade.opacity = fadeStep(fade.opacity, real);   // PAR-34: the rescued fade in real time
      const opacity = fade?.opacity ?? 1;
      if (hostage && opacity !== r.opacityShown) { r.view.setOpacity(opacity); r.opacityShown = opacity; }
      // NU-4 (research 317 R317.1, R317.3, R317.4): a corpse until its seat is alive (`corpseShownS`, on PAR-34's real
      // seconds); B4, a hostage's at any age (`FUN_005714b0` writes no alpha: `DEAD_IN_FADE_READING`). Was: `BODY_FADE_S`.
      const corpse = hostage || r.fadeAge < corpseShownS(this.rules, 'other');
      const shown = !this.ghosts.has(b.id) && (r.snap.alive || corpse) && opacity > 0;
      r.view.group.visible = shown;
      if (!shown) continue;
      if (!r.snap.alive) r.play.stopVictory();
      if (!r.snap.alive && r.deathClip) r.snap.traversal = deathPose(r.deathClip, r.deadFor, this.clips);
      if (mount) r.snap.traversal = mount;                              // MAP-10b: drawn over the body's play
      if (!r.snap.alive) r.snap.dead = true;   // DEAD-HEAD-LOOK: no head look on a corpse, clip or none (FUN_00587b40)
      if (hostage) {
        // HX-2: no kit, no hands, no binoculars (HOSTAGE_HANDS_PLACEHOLDER): its own play only
        r.play.frame(dt, r.walk ??= remoteWalk(r), camera, real);   // PAR-34 (F2): the rifle's lowering in real time
        r.view.group.visible = true;
        continue;
      }
      // Protocol 7: the item in the hand by id; one the kit does not hold in that slot is hung at once -- a firearm's
      // only: NU-6 P3 (research 324 §6 P3), a raised rocket launcher (the item a launcher's, the slot left 0 or 1) is
      // drawn in the hand on its own node below and never written into the kit (was: hung into slot 0 / 1, drawn in the
      // firearm's grip, the stored kit changed until the lower).
      const held = r.snap.item, known = r.kit ?? this.typeKit?.(r.team, r.type) ?? null;
      // LATER 1668 (REMOTE_LAUNCHER_TURRET_READING): on the turret set (`mount`) a new launcher item raises nothing, and
      // the refused raise stands while the item does -- the launcher kept on its carry, never hung as a firearm.
      const inHand = r.launcher?.place === 'hand' ? r.launcher.id : null;
      r.turretRefused = turretRefusedLauncher(held, mount !== null, r.turretRefused ?? null, inHand);
      // The review's R1: no raise clip while refused, and no lower at the change back (`launcherClipsVetoed`).
      r.launcherVeto = launcherClipsVetoed(r.turretRefused, r.launcherVeto ?? false, held);
      if (r.launcherVeto && isLauncherClip(r.snap.action)) r.snap.action = null;
      const launcherHand = r.turretRefused !== null ? null : remoteLauncherInHand(held, r.snap.action, inHand);
      if (held !== NO_ITEM && launcherHand !== held && held !== r.turretRefused && known?.[r.snap.weapon] !== held) {
        const next = [...(known ?? [NO_ITEM, NO_ITEM, NO_ITEM, NO_ITEM, NO_ITEM])];
        next[r.snap.weapon] = held;
        this.kits.set(r.id, next);
        this.hang(r, next);
      }
      const kit = remoteKitOf(r.snap);                     // WEAPON: the replicated primary or sidearm in the hand
      if (kit.item !== r.item) { r.item = kit.item; r.play.setItem(kit.item); }
      r.play.setMounts(kit.mounts);
      // NU-6 P2, P3: the rocket launcher in the hand while raised and through the still lower, the firearm stowed
      // meanwhile (REMOTE_LAUNCHER_HAND_READING); else the kit's first launcher on its carry (REMOTE_LAUNCHER_MOUNT_READING).
      this.placeLauncher(r, launcherHand);
      r.play.setRifleStowed?.(launcherHand !== null);
      // The binoculars up (protocol: `BodyFlag.Binoculars`, additive): the stance's `*2binocular` clip, held; down, reversed.
      r.binocs.update(dt, r.snap.alive && r.snap.binoculars, r.snap.stance, kit.item);
      // A throw, a placing (research 85 s8.1); a dead body's is stopped at once, not run out over its death clip.
      if (r.snap.alive) r.hands.follow(r.snap.hold ?? null, kit.item === 'pistol', r.snap.holdSerial);
      else { r.hands.follow(null, false); r.hands.stop(); }
      // NU-7 G1 (REMOTE_THROW_GRUNT_READING): the clip's callbacks (`throw_whoosh`) at the body's drawn feet, for the match's
      // audio (`takeThrowCallbacks`); none for the hold the body was first drawn with (a joiner's catch-up).
      const hold = r.snap.alive && r.snap.hold ? `${r.snap.hold}:${r.snap.holdSerial ?? 0}` : null, first = this.caughtUp.get(r);
      this.caughtUp.set(r, first === undefined || first === hold ? hold : null);
      for (const name of r.hands.step(dt)) if (this.caughtUp.get(r) === null) this.throwCalls.push({ name, at: [r.snap.feet[0], r.snap.feet[1], r.snap.feet[2]] });
      r.play.frame(dt, r.walk ??= remoteWalk(r), camera, real);   // PAR-34 (F2): the rifle's lowering in real time
      // NU-4 B1 (research 317 s5, the review's F4): at a remote's death `FUN_00547af0` hides its item nodes
      // (D:L413122-413134, under `IsRemote`, D:L413120): the actor's +0x390 the rifle and +0x398 the pistol -- the nodes
      // `FUN_00553290` (slots 1-3, D:L419036-419056) keeps at +0x388 + 8 x slot (D:L419059), made for slots 1 and 2
      // (D:L419663-419664) -- and +0x3a8 the launcher, written by the set-up itself under `spinehi` +0x310 (D:L419676;
      // research 94's launcher). Not +0x3a0, the grenade. So a corpse draws no weapon, in its hands or on its mounts,
      // until its actor is rebuilt alive (its play hangs them again) -- its rocket launcher included (NU-6 P2, research
      // 324 §6 P2; was: "the page draws no launcher on a remote body").
      // (Was, until the NU-4 review's F2: "slot 1 the rifle, 2 the pistol" with +0x3a8 read as a slot of the same maker.)
      if (!r.snap.alive) for (const o of [r.weapon, r.sidearm]) if (o) o.visible = false;
      const launcher = r.launcher?.object;
      if (launcher) launcher.visible = r.snap.alive;
      r.povHid = b.id === this.povHidden;                               // PV-5b: the player's view's head view (`setPovHidden`)
      r.view.group.visible = !r.povHid;
    }
    for (const id of [...this.remotes.keys()]) if (!seen.has(id)) this.remove(id);   // LATER 939: a dead one's death kept (`remove`)
    this.clock += dt; this.realClock += real;                     // LATER 939: the kept deaths' clocks, after the frame's bodies
  }

  /**
   * NU-7 G1 (`REMOTE_THROW_GRUNT_READING`): the throw clips' callbacks the last `frame` crossed on the others' bodies, each
   * at its body's drawn feet, taken once -- the match's sound (`./matchSound` `frame`) plays them, as the page plays its
   * own pose's (`./matchThrow` `poseFrame`).
   */
  takeThrowCallbacks(): { name: string; at: [number, number, number] }[] {
    const calls = this.throwCalls;
    this.throwCalls = [];
    return calls;
  }
  private throwCalls: { name: string; at: [number, number, number] }[] = [];
  /** CPS bodies (a browser adaptation): the ids `frame` drew this frame, the one set emptied at each frame's start. */
  private readonly seenThisFrame = new Set<number>();
  /** NU-7 G1: each body's hold (clip and parity) as first drawn, until it changes -- a joiner's catch-up, unheard -- else null. */
  private readonly caughtUp = new WeakMap<Remote, string | null>();

  /** Where each body's muzzle is (the shots' tracers and flashes start there), or null. */
  muzzle(id: number): [number, number, number] | null {
    return this.remotes.get(id)?.play.muzzle() ?? null;
  }

  /**
   * Another player flinched (`flinch`, the room's clip: `./net/deaths` `flinchClip`; the owner, 2026-10-02): its body plays
   * the clip over its own play until it has run. With no mark, from now; a dead body or one not drawn yet plays none.
   * RELOAD-HITPOSE F1 (the delta review's G3) and LATER 1883 fold 1 (ONE-CLOCK): under a mark it is queued whether or not
   * the copy is drawn yet, behind a reload queued for it, and released once the drawn tick passes the mark -- its clip
   * started run on by the drawn ticks past it (so a copy first drawn inside the clip plays it at the room's phase) and its
   * end of a reload with it, as the room's poser lays both at the drawn tick. LATER 1883 fold 2: `life` the seat's
   * `spawn` events heard before it (`NetClient.spawnCount`): released only onto the body of that life (`releaseHeard`),
   * its phase derived from the drawn tick (FLINCH_LAYER_PLACEHOLDER).
   */
  flinch(id: number, clip: string, mark?: number | null, life?: number): void {
    // LATER 1883 fold 1 (ONE-CLOCK, FLINCH_LAYER_PLACEHOLDER): under its mark the whole flinch waits for the drawn tick --
    // its clip started then, its phase the drawn ticks past its origin (fold 2), and its end of a reload with it, behind
    // what was heard before it (`releaseHeard`, `applyHeard`); whether the drawn body is alive is asked then.
    if (this.queueHeard(id, mark, { kind: 'flinch', clip }, life)) return;
    const r = this.remotes.get(id);
    if (r && r.snap?.alive !== false) this.applyHeard(r, { kind: 'flinch', clip }, 0);   // no mark: at once, as before
  }

  /**
   * REMOTE-RELOAD (`./netPage` REMOTE_RELOAD_MOTION_READING; research 91 section 22.2): another body's reload, heard from
   * the room's `reloadSound` at the take, starts that body's reload clip (`Play.remoteReload`) -- the room's posture, the
   * clip's `seconds`, its `family` and whether it moved (the still clip of the posture, or the family's moving overlay).
   * An event without the room's seconds (an older room) or a body not drawn starts none: the sound alone, as before. A
   * flinch ends a crouched or prone still clip, a death any (`Play.stopRemoteReload`); a knock is not wired (LATER 811).
   * RELOAD-HITPOSE F1 (ONE-CLOCK; `./netPage` REMOTE_RELOAD_MOTION_READING): `mark` the newest snapshot tick in hand when
   * the event came (`NetClient.heardTick`) -- the reload waits until the drawn tick passes it (`frame`'s `releaseHeard`)
   * and starts run on by the drawn ticks past it, so the drawn clip's phase is the one the room's poser is judged at (the
   * drawn tick); whether the drawn body is alive is asked then. No mark: at once, as before. LATER 1883 fold 2: `life`, as
   * `flinch`'s (`releaseHeard`). Owed, not in fold 2 (the design read's A, "The reload"): the reload's clip is still SEEDED
   * at the release and then run on by the frame's `dt` (`weaponPose.ts` `startReload`'s `this.reload.t = startAt`, then
   * `Play.frame`), so it plays on through a snapshot gap and takes the release frame's dt -- its own row (number to come
   * from seat-merge), to derive it from the drawn tick as the flinch's is.
   */
  reload(id: number, take: { posture?: ReloadStance | null; seconds?: number; family?: ReloadItem | null; moving?: boolean }, mark?: number | null, life?: number): void {
    const seconds = take.seconds;
    if (typeof seconds !== 'number' || !(seconds > 0)) return;
    // A malformed posture or family off the wire is none (the play's own stance, the item's family): the network's bookkeeping.
    const posture = take.posture === 'stand' || take.posture === 'crouch' || take.posture === 'prone' ? take.posture : null;
    const family = take.family && RELOAD_FAMILIES.has(take.family) ? take.family : null;
    const e: HeardEvent = { kind: 'reload', posture, seconds, family, moving: take.moving === true };
    if (this.queueHeard(id, mark, e, life)) return;
    const r = this.remotes.get(id);
    if (r) this.applyHeard(r, e, 0);
  }

  /**
   * RELOAD-HITPOSE F1 (ONE-CLOCK): each body's events heard under a mark (`reload`, `flinch`'s reload stop, `died`'s), in
   * the order heard, until the drawn tick passes each mark (`frame`). Kept by id, through a rebuild of the copy (`remove`);
   * dropped by the seat's leaving (`forget`), another room (`clear`), a death heard with no mark (`died`) and, for the
   * life before it, a drawn spawn (`releaseHeard` by the event's life; `dropHeard` for an event that names none).
   */
  private readonly heardQueue = new Map<number, HeardEvent[]>();

  /** F1: `e` queued under `mark` (and, LATER 1883 fold 2, of `life`); false with no mark (the caller applies it at once). */
  private queueHeard(id: number, mark: number | null | undefined, e: HeardEvent, life?: number): boolean {
    if (typeof mark !== 'number' || !Number.isFinite(mark)) return false;
    const queued: HeardEvent = { ...e, mark, ...(typeof life === 'number' && Number.isFinite(life) ? { life } : {}) };
    const q = this.heardQueue.get(id);
    if (q) q.push(queued); else this.heardQueue.set(id, [queued]);
    return true;
  }

  /**
   * F1: body `r`'s queued events whose mark the drawn tick has passed (`drawn > mark`, as `NetClient.spawnsAt` counts a
   * spawn the drawn snapshot is past), in order; a reload run on by `(drawn - mark) / TICK_HZ` seconds. `drawn`
   * undefined: all of them, at once; null: none. LATER 1883 fold 2 (the design read's section B; Codex delta 2): first by
   * LIFE, against the drawn body's `spawns` (the same counter, `NetClient.spawnsAt` / `spawnCount`) -- an event of an
   * older life is dropped (its body is gone), one of a newer life stops the queue (its body is not drawn yet; arrival
   * order is life order, so what follows waits too), one of the drawn life (or naming none) is released past its mark;
   * a flinch or push released from a mark takes its origin there (`mark - FLINCH_DRAWN_ORIGIN_ADAPTATION`).
   */
  private releaseHeard(r: Remote, drawn: number | null | undefined, spawns?: number): void {
    const q = this.heardQueue.get(r.id);
    if (!q || drawn === null) return;
    let n = 0;
    while (n < q.length) {
      const e = q[n]!;
      if (e.life !== undefined && spawns !== undefined) {
        if (e.life < spawns) { n++; continue; }                  // a life already gone: dropped
        if (e.life > spawns) break;                              // its body not drawn yet
      }
      if (drawn !== undefined && !(drawn > e.mark!)) break;
      n++;
      this.applyHeard(r, e, drawn === undefined ? 0 : (drawn - e.mark!) / TICK_HZ, drawn === undefined ? undefined : e.mark! - FLINCH_DRAWN_ORIGIN_ADAPTATION);
    }
    if (n >= q.length) this.heardQueue.delete(r.id); else if (n) q.splice(0, n);
  }

  /**
   * F1: a drawn spawn's drop -- what was marked under the drawn tick was the life before it (all of it with no tick).
   * LATER 1883 fold 2: at a COUNTED spawn (`counted`: the drawn body's `spawns` changed) only for an event that names no
   * life (a caller without `NetClient.spawnCount`) -- one that names its life is kept here and judged by it in
   * `releaseHeard`; at a dead-to-alive change with no spawn counted (`REMOTE_RESPAWN_REBUILD_READING`'s branch: the
   * `spawns` unchanged, so the life rule cannot tell the lives apart; the design note's review B3) for every event, as fold 1.
   */
  private dropHeard(id: number, drawn: number | null | undefined, counted = false): void {
    const q = this.heardQueue.get(id);
    if (!q) return;
    const keep = q.filter((e) => (counted && e.life !== undefined) || (typeof drawn === 'number' && e.mark! >= drawn));
    if (keep.length) this.heardQueue.set(id, keep); else this.heardQueue.delete(id);
  }

  /**
   * F1: one heard event on body `r`'s play -- a reload started (`startAt` seconds on) on a living body; a death's stop of
   * a reload and (LATER 1883 fold 1) of the flinch it ends; and (LATER 1883 fold 1) a flinch on a living body: its clip
   * started `startAt` seconds on (the flinch a door push covered dropped: LATER 512, `FUN_0058a4d0` pops to the base
   * first), and its stop of a crouched or prone still reload clip (REMOTE-RELOAD F1, `Play.stopRemoteReload`). LATER 1883
   * fold 2: `origin`, the drawn tick a flinch's or a door push's phase is derived from (`stepFlinch`'s clock; undefined:
   * none, it runs on by `dt` from `startAt`); and a door's push (`pushOver`, its covered flinch frozen at its origin), the
   * landing it covers read off the DRAWN snapshot at its release, with no stop of a reload (as `pushMotion` at once).
   */
  private applyHeard(r: Remote, e: HeardEvent, startAt: number, origin?: number): void {
    if (e.kind === 'reload') {
      if (r.snap?.alive === false) return;
      // 0 (an event with no mark, or released at its mark): the four-argument call, as before the fold (the review's F1)
      if (startAt > 0) r.play.remoteReload?.(e.posture, e.seconds, e.family, e.moving, startAt);
      else r.play.remoteReload?.(e.posture, e.seconds, e.family, e.moving);
      return;
    }
    if (e.kind === 'push') {
      if (r.snap?.alive === false) return;
      const a = r.snap?.action;
      pushOver(r, e.clip, a && LANDING_CLIP_ACTIONS.has(a.name) ? a.serial : null, origin);
      return;
    }
    if (e.kind === 'flinch') {
      if (r.snap?.alive === false) return;                       // a drawn corpse plays none (as the event at once did)
      r.flinch = { clip: e.clip, t: startAt, ...(origin !== undefined ? { start: origin } : {}) }; r.under = null;
    } else { r.flinch = null; r.under = null; }
    r.play.stopRemoteReload?.(e.kind);
  }

  /**
   * A one-shot a map program pushed on another player's body (`motion`, the room's clip: a door's `Open door`, research
   * 92 section 2): played as a flinch's clip is, whole-body over its own play (FLINCH_LAYER_PLACEHOLDER's layering) until
   * it has run, without `FUN_005a2690`'s gate (`stepFlinch`, `pushed`). A dead body or one not drawn yet plays none.
   * LATER 1883 fold 2 (the design read's section C; Fable delta N1; a BROWSER ADAPTATION): under a `mark` (and `life`)
   * it is queued with the flinch, in the order heard, released once the drawn tick passes the mark onto the body of its
   * life, its phase derived from the drawn tick (`applyHeard`, `stepFlinch`) -- so a flinch heard before it is covered by
   * it, not laid over it (fold 1's inversion). With no mark, at once, as before.
   */
  pushMotion(id: number, clip: string, mark?: number | null, life?: number): void {
    if (this.queueHeard(id, mark, { kind: 'push', clip }, life)) return;
    const r = this.remotes.get(id);
    // LATER 512: a flinch under it kept; the landing clip playing at the push recorded (no new landing: the re-look).
    // With no mark, `coverLand` is read off the latest snapshot received: a push event that arrives before the snapshot
    // showing a landing begun just before the push counts that landing as new (the fix's re-look, (2)); under a mark
    // (fold 2) it is the drawn snapshot's at the release (`applyHeard`).
    const a = r?.snap?.action;
    if (r && r.snap?.alive !== false) pushOver(r, clip, a && LANDING_CLIP_ACTIONS.has(a.name) ? a.serial : null);
  }

  /** A kill: the victim's death clip (the server's choice), played from now; `mark` its reload stop's (RELOAD-HITPOSE F1, `reload`), `life` its life (fold 2). */
  died(id: number, clip: string | null, mark?: number | null, life?: number): void {
    this.ghosts.delete(id);
    this.deathsHeard.add(id);                                    // NU-11b H1: a death heard, so never a ghost at first sight
    this.keptDeaths.delete(id);                                  // LATER 939: this death, not one kept from an earlier rebuild
    const r = this.remotes.get(id);
    // RELOAD-HITPOSE F1: under its mark, the death's stop waits behind what was heard before it and cuts the reload at the
    // drawn death (`releaseHeard`); with no mark, at once, and nothing heard before it is started.
    const queued = this.queueHeard(id, mark, { kind: 'death' }, life);
    if (!queued) this.heardQueue.delete(id);
    if (r) {
      r.deathClip = clip; r.deadFor = 0; r.fadeAge = 0;
      // LATER 1883 fold 1: under its mark, the flinch it ends is ended at the drawn death (`applyHeard`), not at the event
      if (!queued) { r.flinch = null; r.under = null; r.play.stopRemoteReload?.('death'); }   // REMOTE-RELOAD: the body is gone, and its reload clip
    } else if (clip) this.pendingDeaths.set(id, clip);
  }
  private readonly pendingDeaths = new Map<number, string>();
  /**
   * LATER 939 (DEATH-PAGES; LATER 979's browser spec): a DEAD copy's death as `remove` took it away -- the room's clip
   * (null for a death without one), the pose's clock (`deadFor`) and the corpse rule's (`fadeAge`), and the page's clocks
   * then (`clock`, `realClock`) -- so the copy built again (`add`: a new side, type, hostage body or appearance, or a
   * frame without the body) lies on the same clip at the same age as a copy never rebuilt, where it lay (a corpse's root
   * travel is not applied, research 421 section 3: nothing moves it). No clip, list or timing changes: it restores what the
   * room chose. Dropped by the seat's leaving (`forget`), another room (`clear`), a new death heard (`died`,
   * `hydrateCorpse`) and, at the rebuilt copy's first frame, a snapshot alive (`restored`).
   */
  private readonly keptDeaths = new Map<number, { clip: string | null; deadFor: number; fadeAge: number; at: number; realAt: number }>();
  /** LATER 939: the frames' clamped and real seconds summed (`frame`), the kept deaths' clocks. */
  private clock = 0;
  private realClock = 0;
  /** LATER 939: a body's death as it is built (`add`, `addEscortee`): a kept one at its age now, else the pending pair. */
  private deathAtBuild(id: number): { deathClip: string | null; deadFor: number; fadeAge: number; restored: boolean } {
    const k = this.keptDeaths.get(id);
    this.keptDeaths.delete(id);
    if (k) return { deathClip: k.clip, deadFor: k.deadFor + (this.clock - k.at), fadeAge: k.fadeAge + (this.realClock - k.realAt), restored: true };
    const age = this.pendingAges.get(id) ?? 0;
    return { deathClip: this.pendingDeaths.get(id) ?? null, deadFor: age, fadeAge: age, restored: false };
  }
  /** PF-28: a joiner's corpse's age (seconds), for a body not drawn yet (its first snapshot follows the welcome). */
  private readonly pendingAges = new Map<number, number>();
  /** PF-28: the seats drawn as nothing until alive (`markGhost`). */
  private readonly ghosts = new Set<number>();
  /**
   * NU-11b H1: the seats whose death this page heard (`died`, `hydrateCorpse`) since their spawn: a body first seen dead
   * without one is a ghost. Kept across a rebuild of the copy (`remove`); dropped at the seat's spawn (`frame`), its
   * leaving (`forget`) and another room (`clear`).
   */
  private readonly deathsHeard = new Set<number>();

  /**
   * PF-28 (ruling PF.R47; research 231 s4; `CORPSE_HYDRATE_READING`): a late joiner's corpse from the welcome's envelope
   * -- its death clip (the room's choice; null for none) at `ageS` seconds since the death, so its pose is the clip's at
   * that age and the corpse rule (`corpseShownS`) counts from the death, not from the joiner's first sight (NU-4: it lies
   * until its seat is alive; was: "it fades at `BODY_FADE_S` from the death"). No kill line or sound: the page's `kill`
   * path is not run.
   */
  hydrateCorpse(id: number, clip: string | null, ageS: number): void {
    this.ghosts.delete(id);
    this.deathsHeard.add(id);                                    // NU-11b H1 (condition 2): the welcome's corpse is a heard death
    this.keptDeaths.delete(id);                                  // LATER 939: the envelope's corpse, not a kept one
    const r = this.remotes.get(id);
    if (r) { r.deathClip = clip; r.deadFor = ageS; r.fadeAge = ageS; r.flinch = null; return; }
    if (clip) this.pendingDeaths.set(id, clip); else this.pendingDeaths.delete(id);
    this.pendingAges.set(id, ageS);
  }

  /**
   * PF-28 (`GHOST_BODY_READING`): a seat dead with no death -- a ghost seated in a classic round in play, never spawned
   * in it (research 91 s12) -- drawn as nothing until a snapshot has it alive (a footfall slot it never takes: dead).
   */
  markGhost(id: number): void {
    this.ghosts.add(id);
  }

  /**
   * A body's weapon node itself and its `firepoint` (the muzzle animation's frame, research 89 section 4), or null: the node,
   * not a copy of its matrix, so another player's flash rides his gun as he runs (research 149; the effects read the node's
   * world matrix on every tick that places something at the caller).
   */
  weaponFrame(id: number): { node: Object3D; muzzle: [number, number, number] | null } | null {
    const r = this.remotes.get(id);
    const pistol = r?.item === 'pistol';
    const object = pistol ? r?.sidearm : r?.weapon;
    if (!r || !object || !(r.view.group.visible || r.povHid)) return null;   // PV-5b: a body hidden by the view alone keeps its flash
    const p = r.points[pistol ? 'pistol' : 'rifle'].find((q) => q.name === 'firepoint' || q.name === 'firepont');
    return { node: object, muzzle: p ? [p.at[0], p.at[1], p.at[2]] : null };
  }

  /** LATER 489: the ids of the bodies drawn here (a seat's, a hostage's), for the region gate's frame. */
  ids(): number[] {
    return [...this.remotes.keys()];
  }

  /**
   * LATER 489 (research 329 §1.2; `./regionCull`): the scene walk `FUN_003389c0` (D:L236069-236074, D:L236164) draws a
   * node only when `+0x5c` bit 0 holds and, when `+0x5f` bit 7 (the zone test's enable; set for a new node by `FUN_00317060`
   * D:L215962-215966) is set, `FUN_00290b80(camera, 1 << its zone index)` passes -- a clear bit draws the node untested.
   * `drawn` (`RegionCull.drawn`) false takes the body's objects off the render's layer 0, every child with it (the walk's
   * gate is the whole node's); null puts every body back. The group stays active -- the aim, the hostage order's pick, the
   * muzzle and the head read `group.visible` as before: no draw stamp is read on those paths, and a shot's grid query skips
   * no body by region (every queued query's mask is all ones, `FUN_0031dd90` D:L219893-219895: LATER 493). A remote body
   * has no character shadow to keep (the page's own body alone casts one, `./charShadow`). Called each frame after the
   * gate's frame and before the render (LATER 489's review, F1).
   * CPS bodies (a browser adaptation, the same layers): a body is walked only when its verdict or its tree (`TreeWatch`)
   * changed since its last walk -- the walk sets every object's layer 0 to the verdict and nothing else writes layer 0,
   * so a body whose verdict and tree are unchanged already holds what the walk would write. The verdict is still asked of
   * every body, every call.
   */
  applyZoneGate(drawn: ((id: number) => boolean) | null): void {
    for (const [id, r] of this.remotes) {
      const on = drawn ? drawn(id) : true;
      const tree = (r.watch ??= new TreeWatch(r.view.group)).version();
      if (r.gateOn === on && r.gateTree === tree) continue;
      r.view.group.traverse((o) => { if (on) o.layers.enable(0); else o.layers.disable(0); });
      r.gateOn = on;
      r.gateTree = tree;
    }
  }

  feet(id: number): [number, number, number] | null {
    const s = this.remotes.get(id)?.snap;
    return s ? [s.feet[0], s.feet[1], s.feet[2]] : null;
  }

  /**
   * NU-9 (c) T2 (research 329 §1.3, §5 T2): a drawn body's `head` bone in world space -- the over-head tag's anchor, the
   * actor's skeleton node named `head` (0x65c500, `FUN_00553ea0` D:L419621) put in world space by the actor's matrix
   * (`FUN_005a3070` D:L460118-460121); the bones carry their parts' names (`./bodyView` `buildBody`). Null for no body or
   * one not drawn (`group.visible` false: a ghost, a corpse past its rule, a rescued hostage at 0).
   * CPS bodies (a browser adaptation, the same point): the node the search finds is kept per body and searched for again
   * only when the body's tree (`TreeWatch`) changed -- the same first node named `head` in the tree's pre-order.
   */
  headAt(id: number): [number, number, number] | null {
    const r = this.remotes.get(id);
    if (!r || !r.view.group.visible) return null;
    const tree = (r.watch ??= new TreeWatch(r.view.group)).version();
    if (r.headTree !== tree) {
      r.headNode = r.view.group.getObjectByName('head') ?? null;
      r.headTree = tree;
    }
    const head = r.headNode;
    if (!head) return null;
    const p = head.getWorldPosition(_headAt);
    return [p.x, p.y, p.z];
  }

  /**
   * SIGHT-POINTS (LATER 793; research 321 s4.1.1 point 8, s7.5; reading, pending review): a drawn body's `neck` bone in
   * world space -- the perception sight query's end and the cone's test point, the target's slot +0x38 (`FUN_005a3160`,
   * D:L460155-460161): its node `neck` (body+0x30c; 0x65c508, `FUN_00553ea0` D:L419620-419623) carried up its parent
   * chain (`FUN_002869d0` D:L130737-130766) and put in the world by the body's matrix with its translation
   * (`FUN_00308640(body+0x28, p, 1)`). The bones carry their parts' names, posed as drawn (`./bodyView` `buildBody`),
   * as `headAt`'s. Null for no body or one not drawn (`group.visible` false: a ghost, a corpse past its rule, a rescued
   * hostage at 0) -- the page tests no point it does not hold.
   */
  neckAt(id: number): [number, number, number] | null {
    const r = this.remotes.get(id);
    if (!r || !r.view.group.visible) return null;
    const tree = (r.watch ??= new TreeWatch(r.view.group)).version();
    if (r.neckTree !== tree) {
      r.neckNode = r.view.group.getObjectByName('neck') ?? null;
      r.neckTree = tree;
    }
    const neck = r.neckNode;
    if (!neck) return null;
    const p = neck.getWorldPosition(_headAt);
    return [p.x, p.y, p.z];
  }

  /**
   * NU-9 (c) T1's fade clock (research 329 §1.5): the real seconds since the body was drawn dead (PAR-34's `fadeAge`; a
   * joiner's corpse from its age, `hydrateCorpse`), as `FUN_00548050` (D:L413162-413174) gives the game clock less the
   * death's stamp; null while it is drawn alive, or with no body.
   */
  deathAge(id: number): number | null {
    const r = this.remotes.get(id);
    return r?.snap && !r.snap.alive ? r.fadeAge : null;
  }

  count(): number {
    return this.remotes.size;
  }

  /** TARGET_TRACKING_ADAPTATION (`./targetTracking/glow`): a drawn body's node and the meshes it built, or null for none drawn. */
  bodyDraws(id: number): { group: Object3D; meshes: BodyView['meshes'] } | null {
    const view = this.remotes.get(id)?.view;
    return view?.group.visible ? { group: view.group, meshes: view.meshes } : null;
  }

  /** MENU-SIDE: the side whose body a player is drawn with (its team when the body was built), or null before it is. */
  bodySide(id: number): Team | null {
    return this.remotes.get(id)?.team ?? null;
  }

  /**
   * HX-2: the escortee's stand-to-crouch transition this frame (HOSTAGE_CROUCH_CLIP_READING): started when its stance
   * turns from stand to crouch, run `dt` on, ended once its one-shot has played (`oneShotSeconds` of the clip's playback
   * and keys) or the stance leaves crouch; a body first seen crouched starts crouched.
   */
  private escorteeTransition(r: Remote, stance: PlaySnapshot['stance'], dt: number): Remote['transition'] {
    const was = r.stanceWas;
    r.stanceWas = stance;
    if (stance !== 'crouch') r.transition = null;
    else if (was === 'stand') {
      const name = CIV_ANIM_SET.standToCrouch;
      const clip = this.clips?.clips.find((c) => c.name === name);
      const playback = this.clips?.table?.find(([n]) => n === name)?.[1]?.playback ?? null;
      const seconds = clip && playback !== null ? oneShotSeconds(playback, clip.frameCount) : 0;
      r.transition = seconds > 0 ? { serial: ((r.transition?.serial ?? 0) + 1) & 0xff, t: 0, seconds } : null;
    } else if (r.transition) {
      r.transition.t += dt;
      if (r.transition.t >= r.transition.seconds) r.transition = null;
    }
    return r.transition ? { ...r.transition } : null;
  }

  private add(id: number): Remote | null {
    const map = this.map, lighting = this.lighting;
    if (!map || !lighting) return null;
    const which = this.escortees.get(id);
    if (which !== undefined) return this.addEscortee(id, which, map, lighting);
    const team = this.teams.get(id) ?? 'seal', type = this.types.get(id) ?? 0;
    const key = this.characterKeys.get(id), available = map.characters?.bodies;
    const character = key && available && Object.hasOwn(available, key) ? available[key] : undefined;
    const loaded: LoadedBody | undefined = character ?? bodyForTeam(map, team, type) ?? undefined;
    if (!loaded) return null;
    const view = buildBody(loaded, map, lighting);
    for (const name of this.gearShown.get(id) ?? []) view.setGearVisible(name, true);   // XR-06: the satchel, if carried
    this.scene.add(view.group);
    const play = new Play();
    play.setBody(view, loaded);
    play.setFlyToggle(true);
    // GUARD-ANIM-SET (LATER 1024): drawn on its side's anim set, as the room poses it -- a Terrorist's walk, jog, crouch idle
    // and dive on the Guard set. A side change rebuilds the body (`setTeam`), so the set follows it.
    play.setAnimSet(animSetOf(team));
    play.setClips(this.clips);
    const r: Remote = {
      id, team, type, view, play, weapon: null, sidearm: null, item: 'rifle', snap: null, ...this.deathAtBuild(id), flinch: null,
      appearance: { key: key ?? null, definition: loaded.character, model: loaded.model },
      points: { rifle: [], pistol: [] }, kit: null, binocs: new BinocularPose(() => play.motionSource()),
      hands: new ThrowPose(() => play.motionSource()),
      escortee: null, stanceWas: null, transition: null, opacityShown: 1, launcher: null,
    };
    play.addPoseLayer(r.binocs.layer);
    play.addPoseLayer(r.hands.layer);
    // WEAPON (web sprint 4, M3/M9): the player's two firearms -- its own kit when named, else its side's type's -- each its
    // own model at its own grip, as the local kit hangs them.
    this.hang(r, this.kits.get(id) ?? null);
    this.pendingDeaths.delete(id);
    this.pendingAges.delete(id);
    play.setWeaponInput(() => ({
      trigger: r.snap?.trigger ?? false, aiming: r.snap?.aiming ?? false,
      ...(this.raiseField ? { raised: r.snap?.raised ?? false } : {}),   // ER-2: the owner's state (byte +0x7e)
    }));
    const steps = this.steps;
    if (steps) {
      play.onEvent((e) => {
        if (this.heard && !this.heard.has(id)) return;                // PF-25: not one of the three this frame
        const step = r.snap?.alive ? remoteFootfall(e, r.snap) : null;
        if (step) steps(id, step, r.snap!.feet, r.snap!.yaw);
      });
    }
    this.remotes.set(id, r);
    this.prepareBody(r);                                          // FLASH-GLOW-BODIES: compiled at its spawn (`setPrepare`)
    return r;
  }

  /**
   * HX-2: a hostage's body (`setEscortee`): the escortee's mesh (`escorteeBody`), its play in the No_weapon set
   * (`CIV_ANIM_SET`), no weapon, sidearm or binocular layer, no footfalls (the set's clips carry no step callbacks); its
   * pending death clip and age taken as a player's are.
   */
  private addEscortee(id: number, which: number | string, map: LoadedMap, lighting: Lighting): Remote | null {
    const loaded = escorteeBody(map, which);
    if (!loaded) return null;
    const index = typeof which === 'number' ? which : (map.types?.escortees ?? []).indexOf(loaded);
    const view = buildBody(loaded, map, lighting, { unmerged: true });   // R555: a hostage fades when rescued -- built unmerged, the fade exact
    this.scene.add(view.group);
    const play = new Play();
    play.setBody(view, loaded);
    play.setFlyToggle(true);
    play.setAnimSet(CIV_ANIM_SET);
    play.setClips(this.clips);
    const r: Remote = {
      id, team: this.teams.get(id) ?? 'seal', type: 0, view, play, weapon: null, sidearm: null, item: 'rifle', snap: null,
      ...this.deathAtBuild(id), flinch: null,
      appearance: { key: null, definition: loaded.character, model: loaded.model },
      points: { rifle: [], pistol: [] }, kit: null, binocs: new BinocularPose(() => null), hands: new ThrowPose(() => null),
      escortee: index, stanceWas: null, transition: null, opacityShown: 1, launcher: null,
    };
    this.pendingDeaths.delete(id);
    this.pendingAges.delete(id);
    this.remotes.set(id, r);
    this.prepareBody(r);                                          // FLASH-GLOW-BODIES: compiled at its spawn (`setPrepare`)
    return r;
  }

  /** A body's two firearms hung from a kit (null: its side's type's): the old models off, clones of the kit's on. */
  private hang(r: Remote, kit: number[] | null): void {
    const refs = this.kitOf?.(r.team, kit, r.type) ?? { rifle: null, pistol: null };
    r.play.setWeapon(null, []);
    r.play.setSidearm(null, []);
    r.weapon = refs.rifle ? cloneHeld(refs.rifle.object, refs.loadout ?? null, refs.ids?.[0] ?? null) : null;
    if (r.weapon && refs.rifle) r.play.setWeapon(r.weapon, refs.rifle.points);
    r.sidearm = refs.pistol ? cloneHeld(refs.pistol.object, refs.loadout ?? null, refs.ids?.[1] ?? null) : null;
    if (r.sidearm && refs.pistol) r.play.setSidearm(r.sidearm, refs.pistol.points);
    r.points = { rifle: refs.rifle?.points ?? [], pistol: refs.pistol?.points ?? [] };
    r.kit = kit;
    // NU-6 P2: the kit's rocket launcher on its node, hung again from the new kit (`taken.kit`, a `spawn`, the welcome).
    this.dropLauncher(r);
    this.placeLauncher(r, null);
    if (this.remotes.get(r.id) === r) this.prepareBody(r);       // FLASH-GLOW-BODIES: a drawn body's new models (`add`'s own prepares at its end)
  }

  /**
   * NU-6 P2 (research 324 §1.6, R324.7, §6 P2): the body's rocket launcher -- `hand`, the id raised in the hand, else
   * the kit's first launcher (`firstLauncher`; the kit the firearms were hung from, else the side's type's) carried on
   * the body's `launcher` node under `spinehi` at the `launcher` gear's offset (`REMOTE_LAUNCHER_MOUNT_READING`,
   * `./heldItem` `launcherCarryMatrix`) -- re-placed only when the id or the node changes. Its model is the kit
   * callback's own `launcher` (`SideKit`; the map builds every rocket launcher's model, `./loadMap` `heldWeapons`), asked
   * for the body's kit, or for one with the launcher in an equipment slot when the kit holds another (a raise the kit does
   * not hold). A copy, its scope nodes as the kit's (`./sights` `cloneHeld`). Was (until F2 of the review): the callback
   * asked for the kit with the launcher in the firearm's slot, its rifle's model taken -- a map without the tables drew
   * the baked rifle on `spinehi`.
   */
  private placeLauncher(r: Remote, hand: number | null): void {
    const id = hand ?? firstLauncher(r.kit ?? this.typeKit?.(r.team, r.type) ?? null);
    const place = hand !== null ? 'hand' : 'carry';
    const was = r.launcher;
    if (was && was.id === id && was.place === place) return;
    if (was && was.id !== id) this.dropLauncher(r);
    if (id === null) return;
    const node = place === 'hand' ? r.play.heldNode?.() ?? null : r.play.launcherNode?.() ?? null;
    let object = r.launcher?.object ?? null;
    if (!r.launcher) {
      const base = r.kit ?? this.typeKit?.(r.team, r.type) ?? [NO_ITEM, NO_ITEM, NO_ITEM, NO_ITEM, NO_ITEM];
      const kit = firstLauncher(base) === id ? base : [base[0] ?? NO_ITEM, base[1] ?? NO_ITEM, id, NO_ITEM, NO_ITEM];
      const ref = this.kitOf?.(r.team, kit, r.type)?.launcher ?? null;
      object = ref ? cloneHeld(ref.object, null, id) : null;
    }
    r.launcher = { id, object, place };
    if (!object) return;
    if (!node) { object.removeFromParent(); return; }
    node.add(object);
    (place === 'carry' ? new Matrix4().fromArray(launcherCarryMatrix()) : new Matrix4())
      .decompose(object.position, object.quaternion, object.scale);
  }

  /** NU-6 P2: the body's launcher taken off its node. */
  private dropLauncher(r: Remote): void {
    const object = r.launcher?.object ?? null;
    object?.removeFromParent();
    releaseRenderObjects(object);                                 // LATER 922: the copy's render objects go with it
    r.launcher = null;
  }

  private remove(id: number): void {
    const r = this.remotes.get(id);
    if (!r) return;
    // LATER 939: a dead copy's death kept for the copy built again (`keptDeaths`); `forget` and `clear` drop it after.
    if (r.snap && !r.snap.alive) this.keptDeaths.set(id, { clip: r.deathClip, deadFor: r.deadFor, fadeAge: r.fadeAge, at: this.clock, realAt: this.realClock });
    r.wake?.keeper.clear();                                       // its wake stopped and forgotten with it
    this.dropLauncher(r);
    this.scene.remove(r.view.group);
    r.play.setWeapon(null, []);
    r.play.setSidearm(null, []);
    r.view.dispose();
    this.remotes.delete(id);
    this.ghosts.delete(id);
  }

  clear(): void {
    this.pendingVictories.clear();
    this.characterKeys.clear();
    for (const id of [...this.remotes.keys()]) this.remove(id);
    // PF-28 (the integration review of sprint 29): and what a join envelope or a kill left for ids never drawn -- the
    // joiner's own id is always among the ghosts -- so another room's id is not hidden, aged or posed by this one's.
    this.ghosts.clear();
    this.povHidden = null;                                       // PV-5b: another room's id is not hidden by this one's view
    this.deathsHeard.clear();                                    // NU-11b H1: another room's deaths are not this one's
    this.pendingAges.clear();
    this.pendingDeaths.clear();
    this.keptDeaths.clear();                                     // LATER 939: another room's kept deaths are not this one's
    this.heardQueue.clear();                                     // RELOAD-HITPOSE F1: nor its heard events
  }
}

/** PAGE-AIM-ALLOC: `aimRecords`' order (was a comparator made per call): ascending, as `(a, b) => a - b`. */
function ascending(a: number, b: number): number {
  return a - b;
}

function sameKit(a: readonly number[] | null, b: readonly number[]): boolean {
  return a !== null && a.length === b.length && a.every((v, i) => v === b[i]);
}
