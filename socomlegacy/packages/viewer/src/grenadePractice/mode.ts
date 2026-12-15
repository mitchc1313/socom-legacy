/**
 * Grenade practice for the test room (TEST_ROOM_GRENADE_PRACTICE_ADAPTATION; product track, a browser adaptation with no
 * original). The Training menu (`../training/menu`, F4) or the panel's button turns it on and off. On: the pouch stays full, each throw's camera follows the
 * grenade and stays where it went off, turning all the way round, until Fire, Space, Enter or a click sends it back to
 * the thrower; each throw's path, its blast's reach and a line of what it did are drawn. Mounted by the test room alone
 * (`../main`), never in a match or a replay frame; the session (`./session`) holds what it does and what it leaves alone.
 *
 * The input it takes is the camera-away time's only (`PracticeSession.holdsInput`): the page then counts practice as a
 * screen over the game, so the walker and its camera take no key, stick or look, and the keys below are practice's and
 * reach nothing else. Aiming, every key is the game's.
 */
import type { Scene } from 'three';
import { PRACTICE_CAMERA_ADAPTATION as CAM } from './camera';
import { PracticeHud, practiceHint } from './hud';
import { PracticeOverlay } from './overlay';
import { PracticeSession, throwReadout, type PracticeDeps } from './session';

/** Keys that send the camera back to the thrower; that turn it (held); that zoom it (held, a notch a second each). */
const BACK_KEYS = new Set(['Space', 'Enter', 'NumpadEnter']);
const TURN_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS']);
const ZOOM_IN_KEYS = new Set(['Equal', 'NumpadAdd']);
const ZOOM_OUT_KEYS = new Set(['Minus', 'NumpadSubtract']);
/** Zoom notches a second: a held W/S, the left stick pushed full. */
const ZOOM_HELD_PER_S = 4;
/** A press that moves less than this (pixels) before its release is a click, not a drag. */
const CLICK_SLOP_PX = 5;

const STATUS_IDLE = 'Grenade practice · the button or Training (F4) to start';
const STATUS_ON = 'Grenade practice on · unlimited grenades · the button or Training (F4) to leave';
/** Live over the target range (`./session` `start({ live: true })`): the range's room keeps the pouch full. */
const STATUS_LIVE = 'Grenade practice at the range · your pouch stays full · each throw says what it hit · Training (F4) to leave';

export interface GrenadePracticeDeps extends PracticeDeps {
  scene: Scene;
  /** The view's canvas: with the mouse not captured, a drag on it turns the orbit and a click goes back; its wheel zooms. */
  canvas: HTMLElement;
  /** The pad as the page merged it this frame: the right stick turns, the left stick's y zooms, a fresh Fire goes back. */
  pad?: () => { fire: boolean; lookX: number; lookY: number; moveY: number };
  /** A screen over practice is open (the Training menu, `../training/menu`): its keys are the screen's, not the orbit's. */
  screenOpen?: () => boolean;
  devtools?: boolean;
}

export interface GrenadePractice {
  readonly session: PracticeSession;
  /** On; `live` over the target range (the offline room left up). True, or why not (said in the panel too). */
  start(o?: { live?: boolean }): true | string;
  stop(o?: { restore?: boolean }): void;
  toggle(): void;
  holdsInput(): boolean;
  takeTrigger(down: boolean): boolean;
  /** The frame's first half: last frame's pose again, before the effects build their sprites (`PracticeSession.again`). */
  beforeEffects(): void;
  /** The frame's second half: after the grenades' step, before the draw. */
  frame(dt: number): void;
  dispose(): void;
}

const typing = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

export function installGrenadePractice(deps: GrenadePracticeDeps): GrenadePractice {
  const session = new PracticeSession(deps);
  const overlay = new PracticeOverlay(deps.scene);
  const hud = new PracticeHud();

  const host = document.querySelector('#panel-body') ?? document.body;
  const panel = document.createElement('div');
  panel.id = 'grenade-practice';
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'grenade-practice-start';
  const label = document.createElement('label');
  const follow = document.createElement('input');
  follow.type = 'checkbox';
  follow.id = 'grenade-practice-follow';
  follow.checked = session.following();
  label.append(follow, ' Camera follows the grenade');
  const status = document.createElement('output');
  status.id = 'grenade-practice-status';
  status.setAttribute('aria-live', 'polite');
  panel.append(button, label, status);
  host.append(panel);

  const say = (s: string): void => { if (status.textContent !== s) status.textContent = s; };
  const showOn = (on: boolean): void => {
    button.textContent = on ? 'Stop grenade practice' : 'Grenade practice';
    hud.show(on);
  };
  showOn(false);
  say(STATUS_IDLE);

  // The input the camera-away time takes: keys held, the mouse's turn since the last frame, a drag, the pad's fire.
  const held = new Set<string>();
  const swallowed = new Set<string>();
  let turnYaw = 0, turnPitch = 0;
  let drag: { id: number; x: number; y: number; moved: number } | null = null;
  let padFire = false, wasHolding = false;

  const start = (o: { live?: boolean } = {}): true | string => {
    const r = session.start(o);
    if (r !== true) { say(r); return r; }
    say(session.live() ? STATUS_LIVE : STATUS_ON);
    showOn(true);
    return true;
  };
  const stop = (o?: { restore?: boolean }): void => {
    session.stop(o);
    overlay.clear();
    held.clear();
    drag = null;
    turnYaw = turnPitch = 0;
    showOn(false);
    say(STATUS_IDLE);
  };
  const toggle = (): void => { if (session.phase() === 'off') start(); else stop(); };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || deps.screenOpen?.()) return;
    if (!session.holdsInput()) return;
    const back = BACK_KEYS.has(e.code), turn = TURN_KEYS.has(e.code);
    const zoom = ZOOM_IN_KEYS.has(e.code) ? -1 : ZOOM_OUT_KEYS.has(e.code) ? 1 : 0;
    if (!back && !turn && !zoom) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    swallowed.add(e.code);
    if (back && !e.repeat) session.back();
    if (turn) held.add(e.code);
    if (zoom) session.zoom(zoom);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    held.delete(e.code);
    if (swallowed.delete(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  const onBlur = (): void => { held.clear(); drag = null; };
  const onMouseMove = (e: MouseEvent): void => {
    if (session.phase() !== 'orbit' || document.pointerLockElement !== deps.canvas) return;
    turnYaw -= (e.movementX || 0) * CAM.mouseRadPerPx;
    turnPitch -= (e.movementY || 0) * CAM.mouseRadPerPx;
  };
  const onPointerDown = (e: PointerEvent): void => {
    if (!session.holdsInput() || document.pointerLockElement || e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (session.phase() === 'orbit') { turnYaw -= dx * CAM.mouseRadPerPx; turnPitch -= dy * CAM.mouseRadPerPx; }
  };
  const onPointerUp = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    const click = drag.moved < CLICK_SLOP_PX;
    drag = null;
    if (click) session.back();
  };
  const onPointerCancel = (): void => { drag = null; };
  const onWheel = (e: WheelEvent): void => {
    if (session.phase() === 'orbit' && e.deltaY !== 0) session.zoom(Math.sign(e.deltaY));
  };
  const onFollow = (): void => { session.setFollow(follow.checked); };
  const onButton = (): void => { toggle(); };

  // The capture phase on the window: before any of the page's own key listeners, so an orbit key reaches none of them.
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);
  document.addEventListener('mousemove', onMouseMove);
  deps.canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  deps.canvas.addEventListener('wheel', onWheel, { passive: true });
  follow.addEventListener('change', onFollow);
  button.addEventListener('click', onButton);

  const steer = (dt: number): void => {
    const pad = deps.pad?.() ?? null;
    const holding = session.holdsInput();
    // A fresh Fire only: one held from before the camera left the thrower is no press (`wasHolding`).
    if (pad && holding && wasHolding && pad.fire && !padFire) session.back();
    padFire = pad?.fire ?? false;
    wasHolding = session.holdsInput();
    if (session.phase() !== 'orbit') { turnYaw = turnPitch = 0; return; }
    const k = CAM.keyRadPerS * dt;
    let yaw = turnYaw, pitch = turnPitch, zoom = 0;
    turnYaw = turnPitch = 0;
    if (held.has('ArrowLeft') || held.has('KeyA')) yaw += k;
    if (held.has('ArrowRight') || held.has('KeyD')) yaw -= k;
    if (held.has('ArrowUp')) pitch += k;
    if (held.has('ArrowDown')) pitch -= k;
    if (held.has('KeyW')) zoom -= ZOOM_HELD_PER_S * dt;
    if (held.has('KeyS')) zoom += ZOOM_HELD_PER_S * dt;
    if (pad) {
      yaw -= pad.lookX * CAM.padRadPerS * dt;
      pitch += pad.lookY * CAM.padRadPerS * dt;
      zoom -= pad.moveY * ZOOM_HELD_PER_S * dt;
    }
    session.turn(yaw, pitch);
    if (zoom) session.zoom(zoom);
  };

  const frame = (dt: number): void => {
    if (session.phase() === 'off') { wasHolding = false; return; }
    // A room made while on (the test room's online join): practice ends that frame, as zombies' run does, its input let
    // go and the offline room left down -- the room made is the room (`restore: false`).
    if (deps.inMatch()) { deps.release(); stop({ restore: false }); wasHolding = false; return; }
    steer(dt);
    session.frame(dt);
    overlay.frame(session);
    const last = session.stats().last;
    hud.set(last ? throwReadout(last, deps.metresPerUnit?.() ?? null) : 'Throw a grenade', practiceHint(session.phase(), session.following()));
  };

  const api: GrenadePractice = {
    session, start, stop, toggle,
    holdsInput: () => session.holdsInput(),
    takeTrigger: (down) => session.takeTrigger(down),
    beforeEffects: () => { session.again(); },
    frame,
    dispose: () => {
      stop({ restore: false });
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('mousemove', onMouseMove);
      deps.canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      deps.canvas.removeEventListener('wheel', onWheel);
      overlay.dispose();
      hud.dispose();
      panel.remove();
      if (hook.__grenadePractice === devApi) delete hook.__grenadePractice;
    },
  };
  /** A development build's hook (`?devtools`), as zombies' `__zombies`. */
  const devApi = {
    start, stop, toggle, back: () => session.back(), turn: (y: number, p: number) => session.turn(y, p),
    zoom: (n: number) => session.zoom(n), setFollow: (on: boolean) => { follow.checked = on; session.setFollow(on); },
    stats: () => session.stats(),
  };
  const hook = window as Window & { __grenadePractice?: typeof devApi };
  if (deps.devtools) hook.__grenadePractice = devApi;
  return api;
}
