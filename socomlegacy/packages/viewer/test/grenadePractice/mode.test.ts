// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { Scene } from 'three';
import { M67 } from '@s2u/scene';
import { GrenadeCore } from '../../src/grenadeCore';
import type { PlaySnapshot } from '../../src/walk';
import { installGrenadePractice, type GrenadePracticeDeps } from '../../src/grenadePractice/mode';
import { PRACTICE_KEY, PRACTICE_NEEDS_WALK } from '../../src/grenadePractice/session';

// TEST_ROOM_GRENADE_PRACTICE_ADAPTATION: the mode as the test room mounts it -- its panel, its key, its readout and the
// input it takes while the camera is away (and only then).

let disposers: (() => void)[] = [];
afterEach(() => { for (const d of disposers) d(); disposers = []; document.body.innerHTML = ''; delete (window as { __grenadePractice?: unknown }).__grenadePractice; });

function mount(over: Partial<GrenadePracticeDeps> = {}) {
  const host = document.createElement('div');
  host.id = 'panel-body';
  const canvas = document.createElement('canvas');
  document.body.append(host, canvas);
  const grenade = new GrenadeCore({
    grid: () => null,
    snapshot: (): PlaySnapshot => ({ feet: [0, 0, 0], yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, airborne: false, crouched: false,
      stance: 'stand', landing: null, jumps: 0 } as PlaySnapshot),
    view: () => 'third' as const,
  });
  const pad = { fire: false, lookX: 0, lookY: 0, moveY: 0 };
  const practice = installGrenadePractice({
    scene: new Scene(), canvas, grenade, ready: () => true, inMatch: () => false, grid: () => null, eye: () => [0, 17, 30],
    place: () => {}, release: () => {}, metresPerUnit: () => 0.1, pad: () => pad, ...over,
  });
  disposers.push(() => practice.dispose());
  const tick = (seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) { grenade.update(1 / 60); practice.frame(1 / 60); } };
  const toOrbit = () => { grenade.throwNow(0.6); tick(M67.fuse + 0.3); };
  return { practice, grenade, tick, toOrbit, pad, canvas };
}
const key = (type: 'keydown' | 'keyup', code: string, target: EventTarget = document.body) => {
  const e = new KeyboardEvent(type, { code, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
};

it('mounts its panel in the test room\'s panel, and F4 starts and stops it', () => {
  const { practice } = mount();
  const button = document.querySelector<HTMLButtonElement>('#panel-body #grenade-practice-start')!;
  expect(button.textContent).toContain(PRACTICE_KEY);
  expect(document.querySelector('#grenade-practice-follow')).not.toBeNull();
  key('keydown', PRACTICE_KEY);
  expect(practice.session.phase()).toBe('aim');
  expect(document.querySelector<HTMLElement>('#grenade-practice-hud')!.hidden).toBe(false);
  key('keyup', PRACTICE_KEY);
  key('keydown', PRACTICE_KEY);
  expect(practice.session.phase()).toBe('off');
  expect(document.querySelector<HTMLElement>('#grenade-practice-hud')!.hidden).toBe(true);
  button.click();
  expect(practice.session.phase()).toBe('aim');
});

it('says why it does not start, and ignores F4 typed into a field', () => {
  const { practice } = mount({ ready: () => false });
  key('keydown', PRACTICE_KEY);
  expect(practice.session.phase()).toBe('off');
  expect(document.querySelector('#grenade-practice-status')!.textContent).toBe(PRACTICE_NEEDS_WALK);
  const field = document.createElement('input');
  document.body.append(field);
  const other = mount();
  key('keydown', PRACTICE_KEY, field);
  expect(other.practice.session.phase()).toBe('off');
});

it('takes Space, the arrows, W/S and +/- only while the camera is away, and none of them reach the page then', () => {
  const { practice, toOrbit, tick } = mount();
  const seen: string[] = [];
  const page = (e: KeyboardEvent) => { seen.push(e.code); };
  window.addEventListener('keydown', page);
  disposers.push(() => window.removeEventListener('keydown', page));
  practice.start();
  key('keydown', 'Space');
  expect(seen).toEqual(['Space']);                       // aiming: the page's
  toOrbit();
  expect(practice.session.phase()).toBe('orbit');
  const yaw = practice.session.stats().orbit!.yaw;
  key('keydown', 'ArrowLeft');
  tick(0.5);
  key('keyup', 'ArrowLeft');
  expect(practice.session.stats().orbit!.yaw).not.toBeCloseTo(yaw, 3);
  const distance = practice.session.stats().orbit!.distance;
  key('keydown', 'Equal');
  expect(practice.session.stats().orbit!.distance).toBeLessThan(distance);
  key('keydown', 'Space');
  expect(practice.session.phase()).toBe('aim');
  expect(seen).toEqual(['Space']);                       // none of the orbit's keys reached the page
});

it('turns with a drag when the mouse is not captured, goes back on a click, and zooms with the wheel', () => {
  const { practice, toOrbit, canvas } = mount();
  practice.start();
  toOrbit();
  const yaw = practice.session.stats().orbit!.yaw, distance = practice.session.stats().orbit!.distance;
  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true }));
  expect(practice.session.stats().orbit!.distance).toBeGreaterThan(distance);
  const at = (type: string, x: number) => new MouseEvent(type, { clientX: x, clientY: 0, button: 0, bubbles: true });
  canvas.dispatchEvent(Object.assign(at('pointerdown', 100), { pointerId: 1 }));
  window.dispatchEvent(Object.assign(at('pointermove', 200), { pointerId: 1 }));
  window.dispatchEvent(Object.assign(at('pointerup', 200), { pointerId: 1 }));
  practice.frame(1 / 60);
  expect(practice.session.stats().orbit!.yaw).not.toBeCloseTo(yaw, 3);
  expect(practice.session.phase()).toBe('orbit');        // a drag is no click
  canvas.dispatchEvent(Object.assign(at('pointerdown', 50), { pointerId: 2 }));
  window.dispatchEvent(Object.assign(at('pointerup', 51), { pointerId: 2 }));
  expect(practice.session.phase()).toBe('aim');
});

it('the pad: its right stick turns the orbit and a fresh press of its fire goes back', () => {
  const { practice, toOrbit, tick, pad } = mount();
  practice.start();
  toOrbit();
  const yaw = practice.session.stats().orbit!.yaw;
  pad.lookX = 1;
  tick(0.25);
  pad.lookX = 0;
  expect(practice.session.stats().orbit!.yaw).not.toBeCloseTo(yaw, 3);
  pad.fire = true;
  tick(1 / 60);
  expect(practice.session.phase()).toBe('aim');
});

it('a fire held through the follow into the orbit is no fresh press', () => {
  const { practice, grenade, tick, pad } = mount();
  practice.start();
  grenade.throwNow(0.6);
  pad.fire = true;
  tick(M67.fuse + 0.3);
  expect(practice.session.phase()).toBe('orbit');        // held from before the follow: no press
  pad.fire = false;
  tick(1 / 60);
  pad.fire = true;
  tick(1 / 60);
  expect(practice.session.phase()).toBe('aim');
});

it('shows the last throw and what the keys do, and the follow switch', () => {
  const { practice, toOrbit, grenade } = mount();
  practice.start();
  const hud = () => document.querySelector('#grenade-practice-hud')!.textContent ?? '';
  practice.frame(1 / 60);
  expect(hud()).toContain('Throw a grenade');
  toOrbit();
  expect(hud()).toContain('M67 · power');
  expect(hud()).toContain('throw again');
  const follow = document.querySelector<HTMLInputElement>('#grenade-practice-follow')!;
  follow.checked = false;
  follow.dispatchEvent(new Event('change'));
  expect(practice.session.following()).toBe(false);
  expect(practice.session.phase()).toBe('aim');          // turned off under the orbit: back to the thrower
  grenade.throwNow(0.6);
  practice.frame(1 / 60);
  expect(practice.session.phase()).toBe('aim');
  expect(hud()).toContain('Camera follow is off');
});

it('stands down the frame a room is made, its input let go and the offline room left to the room made', () => {
  let room = false, released = 0, restored = 0;
  const { practice, grenade, tick } = mount({
    inMatch: () => room,
    release: () => { released++; },
    offline: { active: () => true, stop: () => {}, restore: () => { restored++; } },
  });
  practice.start();
  grenade.throwNow(0.6);
  tick(0.2);
  expect(practice.holdsInput()).toBe(true);
  const before = released;
  room = true;
  practice.frame(1 / 60);
  expect(practice.session.phase()).toBe('off');
  expect(practice.holdsInput()).toBe(false);
  expect(released).toBeGreaterThan(before);
  expect(restored).toBe(0);                              // the room made is the room: the offline one never comes back over it
  expect(document.querySelector<HTMLElement>('#grenade-practice-hud')!.hidden).toBe(true);
});

it('a development build alone carries the hook', () => {
  mount();
  expect((window as { __grenadePractice?: unknown }).__grenadePractice).toBeUndefined();
  mount({ devtools: true });
  expect((window as { __grenadePractice?: { stats(): unknown } }).__grenadePractice?.stats()).toMatchObject({ phase: 'off' });
});
