import { expect, it } from 'vitest';
import { OfflineHold } from '../src/testroomOfflineHold';

// TEST_ROOM_OFFLINE_HOLD_ADAPTATION: the test room's modes (zombies, grenade practice) stand the offline loopback room down
// through one counted hold, so one mode never brings the room back under another.

function room() {
  let up = true;
  const calls: string[] = [];
  return {
    calls,
    up: () => up,
    room: {
      active: () => up,
      stop: () => { calls.push('stop'); up = false; },
      restore: () => { calls.push('restore'); up = true; },
    },
  };
}

it('one mode alone: stood down at its stop, back at its restore', () => {
  const r = room(), hold = new OfflineHold(r.room), a = hold.lease();
  expect(a.active()).toBe(true);
  a.stop();
  expect(r.up()).toBe(false);
  expect(a.active()).toBe(false);          // its own hold is not another's room
  a.restore();
  expect(r.calls).toEqual(['stop', 'restore']);
});

it('a second mode taking over keeps the room down; the last to let go brings it back', () => {
  const r = room(), hold = new OfflineHold(r.room), practice = hold.lease(), zombies = hold.lease();
  practice.stop();
  expect(zombies.active()).toBe(true);     // held down by practice: zombies stands it down too, and owes it back
  zombies.stop();
  practice.restore();                       // practice stops as zombies starts: the room stays down under zombies
  expect(r.up()).toBe(false);
  zombies.restore();
  expect(r.calls).toEqual(['stop', 'restore']);
});

it('a lease that never stood the room down restores nothing', () => {
  const r = room(), hold = new OfflineHold(r.room), a = hold.lease(), b = hold.lease();
  a.stop();
  b.restore();
  expect(r.calls).toEqual(['stop']);
  a.restore();
  a.restore();                              // twice: once only
  expect(r.calls).toEqual(['stop', 'restore']);
});

it('a stop with no room up holds without calling the room', () => {
  const r = room(), hold = new OfflineHold(r.room), a = hold.lease();
  r.room.stop();
  r.calls.length = 0;
  a.stop();
  expect(r.calls).toEqual([]);
  expect(hold.held()).toBe(true);
  a.restore();
  expect(r.calls).toEqual(['restore']);
});

it('a map load lets every hold go and restores nothing (the load makes its own room)', () => {
  const r = room(), hold = new OfflineHold(r.room), a = hold.lease(), b = hold.lease();
  a.stop(); b.stop();
  hold.clear();
  expect(hold.held()).toBe(false);
  a.restore(); b.restore();
  expect(r.calls).toEqual(['stop']);
});
