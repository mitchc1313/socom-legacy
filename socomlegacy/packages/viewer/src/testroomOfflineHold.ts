/**
 * The test room's offline loopback room, stood down by its modes (zombies, `./zombies/mode`; grenade practice,
 * `./grenadePractice/mode`) through one counted hold. TEST_ROOM_OFFLINE_HOLD_ADAPTATION: product track, a browser
 * adaptation with no original -- the original has neither mode nor this room. It changes nothing the room does: it only
 * decides who stands it down and who brings it back.
 *
 * Each mode reads the room through its own `lease` (the shape `ZombieDeps.offline` already reads). The room goes at the
 * first lease's `stop` and comes back at the `restore` of the last lease still holding it, so a mode that takes over
 * from another (practice started under a zombies run, or zombies under practice) never brings the room back under it,
 * and the one that ends last does. A map load makes its own room: `clear` lets every hold go and restores nothing.
 */
export const TEST_ROOM_OFFLINE_HOLD_ADAPTATION = 'the offline room down while any test-room mode holds it' as const;

/** The offline room as a mode reads it: whether it is up, its stand-down, its return. */
export interface OfflineRoom { active(): boolean; stop(): void; restore(): void }

export class OfflineHold {
  private readonly holders = new Set<object>();

  constructor(private readonly room: OfflineRoom) {}

  /**
   * One mode's view of the room. `active`: the room is up, or another mode holds it down (so this mode takes its share
   * of the hold and owes the room back). `stop`: this mode holds it, and the room stands down if it was up. `restore`:
   * this mode lets go, once; the room comes back when no mode holds it.
   */
  lease(): OfflineRoom {
    const me = {};
    return {
      active: () => this.room.active() || [...this.holders].some((h) => h !== me),
      stop: () => {
        const up = this.room.active();
        this.holders.add(me);
        if (up) this.room.stop();
      },
      restore: () => {
        if (!this.holders.delete(me)) return;
        if (this.holders.size === 0) this.room.restore();
      },
    };
  }

  /** Whether any mode holds the room down. */
  held(): boolean { return this.holders.size > 0; }

  /** A map load makes its own room: every hold let go, nothing restored. */
  clear(): void { this.holders.clear(); }
}
