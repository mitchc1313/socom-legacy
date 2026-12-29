/**
 * The test room's target tracking: its panel, its overlay and its results screen (`./session` TARGET_TRACKING_ADAPTATION,
 * a browser addition with no original; product track). The stick lab's tracking drill (`../stickLab/mode`) with a person
 * in the ring's place: for 90 seconds the player keeps the crosshair on a moving SEAL or terrorist, who glows while it is
 * on them; five seconds on one is a point and brings the next. The player may fire all the while.
 *
 * Where it runs: the test room's own offline match, as the aim trainer does, never a networked match and never a replay
 * frame (`../main` mounts none of it there). The targets are the aim trainer's (`../aimTrainer/range` `TargetRange`, one
 * at a time on a drill of its own): seats of the room that move by the commands any seat sends. They never die because the
 * room holds a seat of their name deathless (`RoomOptions.deathlessSeat`, the cell tests' own option): every hit is
 * judged as any other and laid on a copy. The combat report tells which rounds hit and with what (`./session`).
 */
import type { Grid } from '@s2u/scene';
import type { PerspectiveCamera } from 'three';
import type { Room } from '../../../match/src/room';
import { RANGE_ORDER, RANGES, type RangeId, type V3 } from '../aimTrainer/drills';
import { RangeGround } from '../aimTrainer/ground';
import { TargetRange, TRAINEE_SEAT } from '../aimTrainer/range';
import type { PickBody, PickSurface } from '../net/hostageOrder';
import type { LoopbackOptions } from '../net/loopback';
import type { ServerEvent, Team } from '../net/protocol';
import { azElOf, wrapDeg } from '../stickLab/measure';
import { screenInput } from '../training/screenInput';
import { bodyUnder, type Look } from './aim';
import { TargetGlow, type GlowBody } from './glow';
import { CLEAR_SECONDS, SESSION_SECONDS, TARGET_TRACKING_ADAPTATION, TrackingSession, type TargetScore, type TrackingResults, type TrackingView } from './session';

export { TARGET_TRACKING_ADAPTATION };

/** The targets' name in the room, and so the one seat name the room holds deathless. */
export const TRACKING_TARGET_NAME = 'TRACKING TARGET';
export const TARGET_TRACKING_SETTINGS_KEY = 's2u.targetTracking.settings';
export const TARGET_TRACKING_IN_MATCH = 'Target tracking runs in the offline test room only. Leave the match first.';
export const TARGET_TRACKING_NEEDS_WALK = 'Target tracking starts on foot. Press Play, then open Training (F4).';
/** The results screen takes no press for this long after a session ends: the trigger may still be going, milliseconds. */
export const RESULTS_GUARD_MS = 700;

/** Past this angle from the crosshair, an arrow at the screen's middle points the way to the target, degrees. */
const ARROW_DEG = 20;
/** The height on a target the arrow points at, world units above its feet: the chest. */
const CHEST = 12;
const BANNER_S = 2.5;

export interface TrackingChoices { range: RangeId; unlimitedAmmo: boolean }
export const DEFAULT_TRACKING_CHOICES: Readonly<TrackingChoices> = { range: 'medium', unlimitedAmmo: true };

interface Store { get(key: string): string | null; set(key: string, value: string): unknown }

/** The kept choices; anything unreadable falls back to the default, field by field. */
export function readTrackingChoices(store: Pick<Store, 'get'>): TrackingChoices {
  type Kept = Partial<Record<keyof TrackingChoices, unknown>> | null;
  let raw: Kept = {};
  try { raw = JSON.parse(store.get(TARGET_TRACKING_SETTINGS_KEY) ?? '{}') as Kept; } catch { /* none */ }
  const range = RANGE_ORDER.find((r) => r === raw?.range);
  return {
    range: range ?? DEFAULT_TRACKING_CHOICES.range,
    unlimitedAmmo: typeof raw?.unlimitedAmmo === 'boolean' ? raw.unlimitedAmmo : DEFAULT_TRACKING_CHOICES.unlimitedAmmo,
  };
}

/** The room options the test room's practice modes share. */
export type RoomHooks = Pick<LoopbackOptions, 'combatReport' | 'beforeStep' | 'beforeRoundStart' | 'trainerKeepsRound' | 'deathlessSeat'>;

export interface TargetTrackingDeps {
  /** The page's offline room, or null when there is none. */
  room(): Room | null;
  /** The events of the page's client of that room, which carry the combat reports. */
  events(): { on(listener: (ev: ServerEvent) => void): () => void } | null;
  grid(): Grid | null;
  /** How many ARMORY outfits the map has for a side (`LoadedMap.types[side]`). */
  outfits(side: Team): number;
  /** The drawn reticle's ray (`../walk` `lookAim`); null off foot. */
  look(): Look | null;
  /** The drawn bodies a ray meets (`../remotePlayers` `aimBodies`), and the hull's surfaces along it (`pickSurfaces`). */
  bodies(eye: V3, dir: V3, reach: number): readonly PickBody[];
  surfaces(eye: V3, far: V3): readonly PickSurface[];
  /** A seat's drawn body (`../remotePlayers` `bodyDraws`), or null. */
  body(id: number): GlowBody | null;
  /** The camera the frame is drawn with. */
  camera(): PerspectiveCamera;
  /** On foot and alive. */
  ready(): boolean;
  /** A networked match (online, a replay). */
  inMatch(): boolean;
  /** A screen over the game (a menu holds the input). */
  paused?(): boolean;
  /** Another practice mode running (its name), or null. */
  busy?(): string | null;
  /** A session's start: the page's other practice modes let go first. */
  yieldOthers?(): void;
  /** Let go of the trigger: the results screen opens over a player still firing. */
  releaseTrigger?(): void;
  settings: Store;
  host?: Element | null;
  /** Standing points, sight and draws in place of the flood's, the hull's and `Math.random` (the tests'). */
  ground?: (origin: V3) => readonly V3[];
  sight?: (from: V3, to: V3) => boolean;
  random?: () => number;
}

export interface TargetTracking {
  readonly range: TargetRange;
  /** `base`, the aim trainer's hooks on the page's offline room, with this mode's own beside them. */
  roomOptions(base?: RoomHooks): RoomHooks;
  /** A session with the panel's choices; true, or why not. */
  start(): true | string;
  stop(): void;
  active(): boolean;
  /** One drawn frame, after the room's ticks and before the draw. */
  frame(dt: number): void;
  /** The pad's buttons down this frame; true while the results screen has the pad. */
  pad(down: ReadonlySet<string>): boolean;
  resultsOpen(): boolean;
  view(): TrackingView;
  /** A map load: the session ends. */
  reset(): void;
  dispose(): void;
}

const STYLE = `#target-tracking-hud{pointer-events:none;position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:24;color:#eee;
text-shadow:0 2px 4px #000;font:13px/1.4 system-ui;text-align:center;width:min(420px,92vw)}#target-tracking-hud[hidden]{display:none}
#target-tracking-hud .tt-title{letter-spacing:.14em;font-size:11px;color:#cfc6b0}#target-tracking-hud .tt-line{font-size:16px;font-variant-numeric:tabular-nums}
#target-tracking-hud .tt-bar{height:8px;margin:6px auto 2px;width:min(280px,80vw);background:#0009;border:1px solid #ffffff44;border-radius:5px;overflow:hidden}
#target-tracking-hud .tt-fill{height:100%;width:100%;transform-origin:left;transform:scaleX(0);background:#f3d27a}#target-tracking-hud .tt-bar.on{border-color:#6dff8c}
#target-tracking-hud .tt-bar.on .tt-fill{background:#6dff8c}#target-tracking-hud .tt-sub{font-size:12px;font-variant-numeric:tabular-nums}
#target-tracking-hud .tt-banner{margin-top:6px;font-size:15px;color:#9fe0a8;min-height:1.4em}
#target-tracking-arrow{pointer-events:none;position:fixed;left:50%;top:50%;z-index:24;color:#f3d27a;font:28px/1 system-ui;text-shadow:0 2px 4px #000}
#target-tracking-arrow[hidden]{display:none}#target-tracking{border-top:1px solid #ffffff22;margin-top:8px;padding-top:6px}#target-tracking h3{margin:4px 0}
#target-tracking label{display:block;margin:4px 0}#target-tracking .tt-note{font-size:11px;opacity:.8;margin:2px 0}
#target-tracking .tt-buttons{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
#target-tracking-results{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:#0009;font:13px/1.4 system-ui;color:#eee}
#target-tracking-results[hidden]{display:none}#target-tracking-results .tt-box{width:min(680px,94vw);max-height:90vh;overflow:auto;background:#16181c;
border:1px solid #ffffff2a;border-radius:8px;padding:16px 18px;box-shadow:0 8px 32px #000a}#target-tracking-results h2{margin:0;font-size:15px;letter-spacing:.16em}
#target-tracking-results .tt-sub,#target-tracking-results .tt-hint{font-size:11px;opacity:.7;margin:2px 0 10px}
#target-tracking-results .tt-scores{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px;margin:0}
#target-tracking-results .tt-scores div{background:#ffffff0a;border-radius:6px;padding:8px 10px}#target-tracking-results dt{font-size:11px;opacity:.8}
#target-tracking-results dd{margin:0;font-size:24px;font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums}#target-tracking-results dd small{font-size:13px;font-weight:400;opacity:.8}
#target-tracking-results .tt-share{margin:10px 0 6px}#target-tracking-results table{border-collapse:collapse;width:100%;font-size:12px}
#target-tracking-results th,#target-tracking-results td{padding:3px 6px;text-align:left;border-bottom:1px solid #ffffff14;font-variant-numeric:tabular-nums}
#target-tracking-results td.yes{color:#9fe0a8;font-weight:600}#target-tracking-results .tt-buttons{display:flex;gap:6px;margin-top:12px}
#target-tracking-results .tt-hint{margin:8px 0 0}#target-tracking-results button{background:#ffffff0a;color:inherit;border:1px solid #ffffff33;border-radius:6px;padding:6px 12px;font:inherit;cursor:pointer}
#target-tracking-results button:focus{outline:none;border-color:#f3d27a;background:#f3d27a1a}`;

const pct = (x: number | null): string => (x === null ? '-' : `${Math.round(x * 100)}%`);
const clock = (s: number): string => { const n = Math.ceil(s - 1e-6); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
/** Health left, never "0%" for a target still standing. */
const health = (s: TargetScore): string => `${Math.max(1, Math.round(s.health * 100))}% health left`;
/** What the rounds would have done to a target. */
const fate = (s: TargetScore): string => (s.killed ? 'would have been killed' : s.hits ? `would have lived, ${health(s)}` : 'never hit');
const write = (el: Element, text: string): void => { if (el.textContent !== text) el.textContent = text; };

export function installTargetTracking(deps: TargetTrackingDeps): TargetTracking {
  if (!document.getElementById('target-tracking-style')) {
    const style = document.createElement('style');
    style.id = 'target-tracking-style';
    style.textContent = STYLE;
    document.head.append(style);
  }
  let choices = readTrackingChoices(deps.settings);
  let note = '';
  let banner = '', bannerLeft = 0;
  /** The last session finished, and the distance it ran at. */
  let last: { results: TrackingResults; range: RangeId } | null = null;
  let ranAt: RangeId = choices.range;
  const session = new TrackingSession(TRAINEE_SEAT);
  const glow = new TargetGlow();
  const ground = new RangeGround(() => deps.grid());
  const range = new TargetRange({
    name: TRACKING_TARGET_NAME,
    room: () => deps.room(), outfits: (side) => deps.outfits(side),
    sight: deps.sight ?? ((a, b) => ground.sight(a, b)), ground: deps.ground ?? ((origin) => ground.points(origin)),
    ...(deps.random ? { random: deps.random } : {}),
    onShown: (seat, tick) => session.shown(seat, tick),
  });

  // ---- the panel
  const host = deps.host ?? document.querySelector('#panel-body') ?? document.body;
  const panel = document.createElement('section');
  panel.id = 'target-tracking';
  panel.innerHTML = `<h3>Target tracking</h3>
<p class="tt-note">Keep your crosshair on a moving person for ${SESSION_SECONDS} seconds. They glow while you are on them; ${CLEAR_SECONDS} seconds on one is a point and brings the next. Fire as much as you like: targets never die, and the results say who you would have killed. Not part of the original game.</p>
<label>Distance <select id="target-tracking-range">${RANGE_ORDER.map((r) => `<option value="${r}">${RANGES[r].name}</option>`).join('')}</select></label>
<label><input type="checkbox" id="target-tracking-ammo"> Unlimited ammo</label>
<div class="tt-buttons"><button type="button" id="target-tracking-start">Start</button><button type="button" id="target-tracking-show">Last results</button></div>
<output id="target-tracking-status" aria-live="polite"></output>`;
  host.append(panel);
  const $ = <T extends Element>(sel: string): T => panel.querySelector(sel) as T;
  const rangeSel = $<HTMLSelectElement>('#target-tracking-range'), ammo = $<HTMLInputElement>('#target-tracking-ammo');
  const startBtn = $<HTMLButtonElement>('#target-tracking-start'), showBtn = $<HTMLButtonElement>('#target-tracking-show');
  const status = $<HTMLOutputElement>('#target-tracking-status');

  // ---- the overlay
  const hud = document.createElement('div');
  hud.id = 'target-tracking-hud';
  hud.hidden = true;
  hud.innerHTML = '<div class="tt-title"></div><div class="tt-line"></div><div class="tt-bar"><div class="tt-fill"></div></div><div class="tt-sub"></div><div class="tt-banner"></div>';
  document.body.append(hud);
  const h = (cls: string): HTMLElement => hud.querySelector(`.${cls}`) as HTMLElement;
  const hudTitle = h('tt-title'), hudLine = h('tt-line'), hudBar = h('tt-bar'), hudFill = h('tt-fill'), hudSub = h('tt-sub'), hudBanner = h('tt-banner');
  const arrow = document.createElement('div');
  arrow.id = 'target-tracking-arrow';
  arrow.hidden = true;
  arrow.textContent = '➤';
  document.body.append(arrow);

  // ---- the results screen
  const screen = document.createElement('div');
  screen.id = 'target-tracking-results';
  screen.hidden = true;
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-label', 'Target tracking results');
  screen.innerHTML = `<div class="tt-box"><h2>TARGET TRACKING · RESULTS</h2><p class="tt-sub"></p><dl class="tt-scores"></dl><p class="tt-share"></p>
<table></table><div class="tt-buttons"><button type="button" class="target-tracking-again">Run again</button><button type="button" class="target-tracking-close">Close</button></div>
<p class="tt-hint">Pad: d-pad, Cross, Circle closes · Keys: arrows, Enter, Esc closes · Not part of the original game.</p></div>`;
  document.body.append(screen);
  const scrSub = screen.querySelector('.tt-sub') as HTMLElement, scrScores = screen.querySelector('.tt-scores') as HTMLElement;
  const scrShare = screen.querySelector('.tt-share') as HTMLElement, scrTable = screen.querySelector('table') as HTMLTableElement;
  /** Until then the screen takes no press (`RESULTS_GUARD_MS`). */
  let guardUntil = 0;
  const guarded = (act: () => void) => (): void => { if (performance.now() >= guardUntil) act(); };
  const close = (): void => {
    if (screen.hidden) return;
    screen.hidden = true;
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  const input = screenInput({ open: () => !screen.hidden, buttons: () => [...screen.querySelectorAll('button')], close: guarded(close) });
  screen.querySelector('.target-tracking-again')!.addEventListener('click', guarded(() => { close(); start(); }));
  screen.querySelector('.target-tracking-close')!.addEventListener('click', guarded(close));
  screen.addEventListener('click', (e) => { if (e.target === screen) guarded(close)(); });

  const score = (name: string, value: string, of = ''): HTMLElement => {
    const box = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = name;
    dd.textContent = value;
    if (of) { const small = document.createElement('small'); small.textContent = ` ${of}`; dd.append(small); }
    box.append(dt, dd);
    return box;
  };
  const openResults = (): void => {
    if (!last) return;
    const { results: r } = last;
    document.exitPointerLock?.();
    scrSub.textContent = `${SESSION_SECONDS} seconds · ${RANGES[last.range].name}`;
    scrScores.replaceChildren(
      score('Targets cleared', String(r.cleared)), score('Shots hit', String(r.hits), `of ${r.shots}`),
      score('Hit %', pct(r.accuracy)), score('Would have been killed', String(r.kills), `of ${r.cleared} cleared`),
    );
    scrShare.textContent = `Your crosshair was on the target ${pct(r.onShare)} of the time.`;
    scrTable.replaceChildren();
    const head = scrTable.createTHead().insertRow();
    for (const t of ['Target', 'Crosshair on it', 'Shots hit', 'Enough damage to kill?']) { const th = document.createElement('th'); th.textContent = t; head.append(th); }
    const body = scrTable.createTBody();
    for (const t of r.targets) {
      const row = body.insertRow();
      row.insertCell().textContent = `${t.n}${t.cleared ? '' : ' (not cleared)'}`;
      row.insertCell().textContent = `${t.onS.toFixed(1)} of ${t.upS.toFixed(1)} s`;
      row.insertCell().textContent = t.shots ? `${t.hits} of ${t.shots} (${pct(t.hits / t.shots)})` : 'no shots';
      const died = row.insertCell();
      died.textContent = t.killed ? 'Yes' : t.hits ? `No, ${health(t)}` : 'No, never hit';
      if (t.killed) died.className = 'yes';
    }
    screen.hidden = false;
    input.focus(0);
  };

  // ---- drawing
  const renderPanel = (): void => {
    rangeSel.value = choices.range;
    ammo.checked = choices.unlimitedAmmo;
    startBtn.textContent = session.active() ? 'Stop' : 'Start';
    showBtn.disabled = last === null;
    write(status, note);
  };
  const render = (v: TrackingView): void => {
    hud.hidden = !session.active();
    if (hud.hidden) { arrow.hidden = true; return; }
    write(hudTitle, `TARGET TRACKING · ${RANGES[ranAt].name.toUpperCase()}`);
    const t = v.current;
    hudBar.classList.toggle('on', v.onTarget);
    hudFill.style.transform = `scaleX(${v.phase === 'live' && t ? (t.onS / CLEAR_SECONDS).toFixed(3) : 0})`;
    if (v.paused) {
      write(hudLine, 'Paused');
      write(hudSub, '');
      write(hudBanner, range.status() ?? 'The clock waits: close the menu, or get back on your feet.');
      return;
    }
    if (v.phase === 'ready') {
      write(hudLine, `Get ready: ${Math.ceil(v.readyLeft)}`);
      write(hudSub, '');
      write(hudBanner, `Keep your crosshair on the target. ${CLEAR_SECONDS} seconds clears it.`);
      return;
    }
    write(hudLine, `${clock(v.left)} · Targets ${v.cleared} · Hits ${v.hits}/${v.shots} (${pct(v.accuracy)})`);
    write(hudSub, t ? `${t.onS.toFixed(1)} / ${CLEAR_SECONDS} s${t.killed ? ' · enough damage to kill' : t.hits ? ` · ${health(t)}` : ''}` : '');
    write(hudBanner, bannerLeft > 0 ? banner : '');
  };
  /** The arrow to a target out of view, off the reticle's own ray. */
  const pointTo = (look: Look | null, feet: V3 | null): void => {
    arrow.hidden = true;
    if (!look || !feet) return;
    const to = (p: readonly number[]): [number, number, number] => [p[0]! - look.eye[0]!, p[1]! - look.eye[1]!, p[2]! - look.eye[2]!];
    const aim = azElOf(to(look.far)), at = azElOf(to([feet[0], feet[1] + CHEST, feet[2]]));
    if (!aim || !at) return;
    const daz = wrapDeg(at[0] - aim[0]), del = at[1] - aim[1];
    if (Math.hypot(daz, del) <= ARROW_DEG) return;
    const a = Math.atan2(-del, daz), r = 120;
    arrow.style.transform = `translate(-50%, -50%) translate(${(Math.cos(a) * r).toFixed(0)}px, ${(Math.sin(a) * r).toFixed(0)}px) rotate(${a.toFixed(3)}rad)`;
    arrow.hidden = false;
  };

  // ---- the room's events
  let subscribed: ReturnType<TargetTrackingDeps['events']> = null;
  let unsubscribe: (() => void) | null = null;
  const onEvent = (ev: ServerEvent): void => {
    if (ev.type !== 'combat') return;
    const gun = deps.room()?.player(TRAINEE_SEAT)?.records.find((r) => r.id === ev.weapon);
    session.report(ev, gun?.piercing ?? 0);
  };
  /** The client's events, heard only while a session runs. */
  const follow = (): void => {
    const client = session.active() ? deps.events() : null;
    if (client === subscribed) return;
    unsubscribe?.();
    subscribed = client;
    unsubscribe = client ? client.on(onEvent) : null;
  };

  // ---- running
  const end = (why: string): void => {
    range.stop();
    follow();
    glow.frame(0, null, false, deps.camera(), innerHeight);
    note = why;
    render(session.view());
    renderPanel();
  };
  const start = (): true | string => {
    const refuse = (why: string): string => { note = why; renderPanel(); return why; };
    if (deps.inMatch()) return refuse(TARGET_TRACKING_IN_MATCH);
    if (!deps.ready()) return refuse(TARGET_TRACKING_NEEDS_WALK);
    close();
    deps.yieldOthers?.();
    banner = ''; bannerLeft = 0;
    ranAt = choices.range;
    session.start();
    range.start({ drill: 'tracking', range: choices.range, outfit: 'random', unlimitedAmmo: choices.unlimitedAmmo });
    note = 'Running.';
    follow();
    render(session.view());
    renderPanel();
    return true;
  };
  const stop = (why = 'Stopped.'): void => {
    if (!session.active()) return;
    session.stop();
    end(why);
  };
  const finish = (): void => {
    const results = session.results()!;
    last = { results, range: ranAt };
    deps.releaseTrigger?.();
    end(`Done: ${results.cleared} target${results.cleared === 1 ? '' : 's'} cleared, ${results.hits} of ${results.shots} shots hit (${pct(results.accuracy)}), ${results.kills} would have been killed.`);
    guardUntil = performance.now() + RESULTS_GUARD_MS;
    openResults();
  };

  const frame = (dt: number): void => {
    if (!session.active()) return;
    const other = deps.busy?.() ?? null;
    if (other) { stop(`Target tracking stopped: ${other} started.`); return; }
    follow();
    ground.advance();
    bannerLeft = Math.max(0, bannerLeft - dt);
    const room = deps.room(), ready = deps.ready() && room !== null;
    const target = range.list()[0] ?? null;
    const look = ready ? deps.look() : null;
    const on = target !== null && bodyUnder(look, deps.bodies, deps.surfaces) === target.id;
    const before = session.view().current;
    const cleared = session.frame(dt, { on, live: ready && deps.paused?.() !== true && range.status() === null, tick: room?.tick ?? 0 });
    if (cleared !== null) {
      range.replace(cleared);
      const done = { ...before!, cleared: true };
      banner = `Target ${done.n} cleared: ${fate(done)}`;
      bannerLeft = BANNER_S;
    }
    if (!session.active()) { finish(); return; }
    glow.frame(dt, target && cleared === null ? deps.body(target.id) : null, on, deps.camera(), innerHeight);
    render(session.view());
    pointTo(look, cleared === null ? target?.feet ?? null : null);
  };

  const choose = (patch: Partial<TrackingChoices>): void => {
    choices = { ...choices, ...patch };
    deps.settings.set(TARGET_TRACKING_SETTINGS_KEY, JSON.stringify(choices));
    if (session.active()) start();                             // a new setting is a new session
    else renderPanel();
  };
  rangeSel.addEventListener('change', () => choose({ range: rangeSel.value as RangeId }));
  ammo.addEventListener('change', () => choose({ unlimitedAmmo: ammo.checked }));
  startBtn.addEventListener('click', () => { if (session.active()) stop(); else start(); });
  showBtn.addEventListener('click', openResults);
  renderPanel();

  return {
    range,
    roomOptions: (base = {}) => ({
      ...base,
      combatReport: true,
      deathlessSeat: TRACKING_TARGET_NAME,
      beforeStep: () => { base.beforeStep?.(); range.step(); },
      beforeRoundStart: (newMatch) => { base.beforeRoundStart?.(newMatch); range.beforeRound(); },
      trainerKeepsRound: () => base.trainerKeepsRound?.() === true || range.active,
    }),
    start, stop: () => stop(), active: () => session.active(), frame,
    pad: (down) => input.pad(down),
    resultsOpen: () => !screen.hidden,
    view: () => session.view(),
    reset: () => { stop('Stopped: a new map.'); ground.reset(); },
    dispose: () => {
      stop();
      input.dispose();
      glow.dispose();
      for (const el of [panel, hud, arrow, screen]) el.remove();
    },
  };
}
