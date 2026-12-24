/**
 * The test room's stick lab: its panel, its overlay, its rings in the scene and its results screen (STICK_LAB_ADAPTATION,
 * a browser addition with no original; product track). It helps a player choose a look-stick setting from the game's
 * own: for each setting under test it puts that CONTROLLER OPTIONS preset on the look stick (`../look` `lookStickOf`, the
 * same words the options' own choice writes), runs fixed flick and tracking drills against rings drawn off the reticle's
 * aim, measures what the view did (`./measure`), and gives the player's own stick back at the end. A setting the player
 * chooses on the results screen is saved through the options' own `setStickPreset`.
 *
 * Where it runs: the test room, on foot, never in a networked match and never in a replay frame (`../main` mounts none of
 * it there). What it never does: move the view, change the look law, add a curve, a speed or a zone the original does
 * not have, or touch the game's HUD. The rings are its own drawing, over the world; the numbers its own reading.
 */
import { STICK_PRESET_CUSTOM, stickTunersOfPreset } from '@s2u/ui';
import { CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, RingGeometry, type Object3D } from 'three';
import { RIGHT_STICK, type StickConfig } from '../look';
import { adviceOf, recommend, recommendDeadZone, type LabResult } from './advice';
import { TARGET_RADIUS_DEG, TARGET_SIZE_ORDER, TRACK_SECONDS, TRACK_SPEED_DEG, TRACK_SPEED_ORDER, type TargetSize, type TrackSpeed, type Vec2 } from './drills';
import { azElOf, dirOf, wrapDeg, type FlickResult } from './measure';
import { LabSession, type LabView } from './session';
import {
  LAB_SETTING_ORDER, LAB_SETTINGS, presetOfStick, resolveSetting, sameStick, sliderOfDeadZone, stickFacts, stickOfSetting, SWEEP_SLIDERS,
  deadZoneOfSlider, sweepSticks, turnOfPush, type LabSettingId,
} from './settings';
import {
  clearResults, keepResults, keepSweep, LAB_RUN_NAMES, LAB_RUN_ORDER, readLabChoices, readResults, readSweep, writeLabChoices,
  type LabChoices, type SweepRecord,
} from './store';

export const STICK_LAB_ADAPTATION =
  'A browser addition with no original: the stick lab puts the game\'s own look-stick presets on the stick in turn while it ' +
  'runs fixed flick and tracking drills, measures the view, and gives the player\'s own stick back.';

export const STICK_LAB_IN_MATCH = 'The stick lab runs in the offline test room only. Leave the match first.';
export const STICK_LAB_NEEDS_WALK = 'The stick lab starts on foot. Press Play, then open Training (F4).';
export const STICK_LAB_SWEEP_NEEDS_PAD = 'The dead-zone sweep needs a controller: the dead zone only acts on a stick. Connect one and move a stick, then start again.';
/** The page's own drift-guard row, in the button mapping screen (`../console/render/remap` `PAD_DEAD_ZONE_LABELS`). */
const GUARD_ROW = '"Right stick dead zone (this browser)" in the button mapping screen';
/** A sweep refused: the drift guard is above every rung of the ladder. */
export function stickLabSweepBelowGuard(guard: number): string {
  return `Your browser drift guard (${Math.round(guard * 100)}%) is above every dead zone the sweep tries: lower ${GUARD_ROW} first.`;
}

/** The options' store as `keepCustomStick` uses it (`../modern/settings/store` `cardOptionStore`). */
export interface CustomStickStore {
  setTuner(name: string, value: number): boolean;
  setStickPreset?(value: number): boolean;
}

/**
 * A CUSTOM look stick saved the way CONTROLLER OPTIONS' own sliders save it: each slider given written to its tuner
 * (`STICK_SENSITIVITY`, `STICK_INERTIA`, `STICK_DEADZONE`, 0..1), then `stick_preset` CUSTOM -- whose apply keeps the
 * stored sliders (`setStickPreset`, `FUN_0027b790` under CUSTOM writes none). A write refused stops it before CUSTOM.
 */
export function keepCustomStick(store: CustomStickStore, sliders: { sensitivity?: number; inertia?: number; deadZone: number }): boolean {
  if (!store.setStickPreset) return false;
  const writes: [string, number | undefined][] = [['STICK_SENSITIVITY', sliders.sensitivity], ['STICK_INERTIA', sliders.inertia], ['STICK_DEADZONE', sliders.deadZone]];
  for (const [tuner, value] of writes) if (value !== undefined && !store.setTuner(tuner, value)) return false;
  return store.setStickPreset(STICK_PRESET_CUSTOM);
}

type V3 = readonly [number, number, number];
interface Store { get(key: string): string | null; set(key: string, value: string): unknown }

export interface StickLabDeps {
  /** The reticle's ray: the drawn camera's place and the point the reticle sits on (`../walk` `aim`); null off foot. */
  aim(): { eye: V3; at: V3 } | null;
  /** The look stick as the pad gave it, x right and y up (null with no pad). */
  push(): readonly [number, number] | null;
  stick: {
    /** The look stick the camera has now. */
    current(): StickConfig;
    /** Put a stick on the look (null: the player's own, as stored). */
    set(stick: StickConfig | null): void;
    /** The player's own look stick, as stored. */
    yours(): StickConfig;
  };
  /** Save a `stick_preset` (0..2) as the options' own choice does; false if refused. */
  keepPreset?(preset: number): boolean;
  /**
   * Save a CUSTOM stick as CONTROLLER OPTIONS' own sliders do: each slider given (0..1: `STICK_SENSITIVITY`,
   * `STICK_INERTIA`, `STICK_DEADZONE`) written, then `stick_preset` CUSTOM; false if refused.
   */
  keepCustom?(sliders: { sensitivity?: number; inertia?: number; deadZone: number }): boolean;
  /** The page's drift guard on the look stick (0..1: the pad's own browser dead zone), null with no pad read. */
  driftGuard?(): number | null;
  /** On foot and alive. */
  ready(): boolean;
  /** A networked match (online, a replay). */
  inMatch(): boolean;
  /** A screen over the game (a menu holds the input). */
  paused?(): boolean;
  /** Another practice mode running (its name), or null. */
  busy?(): string | null;
  /** A run's start: the page's other practice modes let go first. */
  yieldOthers?(): void;
  settings: Store;
  scene?(): { add(o: Object3D): unknown } | null;
  camera?(): { near: number; far: number } | null;
  host?: Element | null;
}

export interface StickLab {
  /** A run with the panel's choices, `patch` laid over them first (kept); true, or why not. */
  start(patch?: Partial<LabChoices>): true | string;
  stop(): void;
  active(): boolean;
  /** One drawn frame, before the draw: the aim read, the rings placed, the overlay drawn. */
  frame(dt: number): void;
  /**
   * The pad's buttons down this frame: the results screen's d-pad, Cross and Circle. True while the screen has the pad
   * (open, or a button it took still held): the page then holds the game's input.
   */
  pad(down: ReadonlySet<string>): boolean;
  resultsOpen(): boolean;
  view(): LabView;
  /** A map load: the run ends, the player's own stick back. */
  reset(): void;
  dispose(): void;
}

const STYLE = `#stick-lab-hud{pointer-events:none;position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:24;color:#eee;
text-shadow:0 2px 4px #000;font:13px/1.4 system-ui;text-align:center;min-width:340px;max-width:min(640px,92vw)}#stick-lab-hud[hidden]{display:none}
#stick-lab-hud .sl-title{letter-spacing:.14em;font-size:11px;color:#cfc6b0}#stick-lab-hud .sl-line{font-size:15px;font-variant-numeric:tabular-nums}
#stick-lab-hud .sl-banner{margin-top:6px;font-size:14px;color:#f3d27a}#stick-lab-side{pointer-events:none;position:fixed;left:14px;bottom:14px;z-index:24;
width:190px;color:#eee;font:11px/1.35 system-ui;text-shadow:0 1px 3px #000}#stick-lab-side[hidden]{display:none}#stick-lab-side svg{display:block;
background:#0008;border:1px solid #ffffff33;border-radius:6px;margin-top:4px}#stick-lab-arrow{pointer-events:none;position:fixed;left:50%;top:50%;
z-index:24;color:#f3d27a;font:28px/1 system-ui;text-shadow:0 2px 4px #000}#stick-lab-arrow[hidden]{display:none}
#stick-lab{border-top:1px solid #ffffff22;margin-top:8px;padding-top:6px}#stick-lab h3{margin:4px 0}#stick-lab label{display:block;margin:4px 0}
#stick-lab .sl-note{font-size:11px;opacity:.8;margin:2px 0}#stick-lab table{font-size:11px;border-collapse:collapse;margin-top:4px}
#stick-lab td,#stick-lab th{padding:1px 6px 1px 0;text-align:left}#stick-lab .sl-buttons{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
#stick-lab-results{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:#0009;font:13px/1.4 system-ui;color:#eee}
#stick-lab-results[hidden]{display:none}#stick-lab-results .sl-box{width:min(820px,94vw);max-height:90vh;overflow:auto;background:#16181c;
border:1px solid #ffffff2a;border-radius:8px;padding:14px 16px;box-shadow:0 8px 32px #000a}#stick-lab-results h2{margin:0;font-size:15px;letter-spacing:.16em}
#stick-lab-results .sl-sub,#stick-lab-results .sl-hint{font-size:11px;opacity:.7;margin:2px 0 8px}#stick-lab-results table{border-collapse:collapse;width:100%;font-size:12px}
#stick-lab-results th,#stick-lab-results td{padding:3px 6px;text-align:left;border-bottom:1px solid #ffffff14;font-variant-numeric:tabular-nums}
#stick-lab-results td.best{color:#9fe0a8;font-weight:600}#stick-lab-results h4{margin:10px 0 2px;font-size:12px}#stick-lab-results ul{margin:0;padding-left:18px}
#stick-lab-results .sl-rec{margin-top:10px;font-size:14px;color:#f3d27a}#stick-lab-results .sl-buttons{display:flex;gap:6px;margin-top:10px}
#stick-lab-results button{background:#ffffff0a;color:inherit;border:1px solid #ffffff33;border-radius:6px;padding:6px 12px;font:inherit;cursor:pointer}
#stick-lab-results button:focus{outline:none;border-color:#f3d27a;background:#f3d27a1a}#stick-lab-results .sl-note{display:block;min-height:1.2em;color:#9fe0a8;margin-top:6px}`;

const COLOURS = { live: 0xf3d27a, on: 0x9fe0a8, hit: 0x6fe08a, miss: 0xff8a65 } as const;
/** Past this angle from the reticle, an arrow at the screen's middle points the way to the ring, degrees. */
const ARROW_DEG = 20;
const SVG = 'http://www.w3.org/2000/svg';

const pct = (x: number | null): string => (x === null ? '-' : `${Math.round(x * 100)}%`);
const secs = (x: number | null): string => (x === null ? '-' : `${x.toFixed(2)} s`);
const deg = (x: number): string => `${Math.round(x)}°`;
const name = (id: LabSettingId): string => LAB_SETTINGS[id].name;
const typing = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

export function installStickLab(deps: StickLabDeps): StickLab {
  if (!document.getElementById('stick-lab-style')) {
    const style = document.createElement('style');
    style.id = 'stick-lab-style';
    style.textContent = STYLE;
    document.head.append(style);
  }
  let choices = readLabChoices(deps.settings);
  let note = '';
  let ended = false;
  const session = new LabSession({
    applyStick: (s) => deps.stick.set(s),
    restore: () => deps.stick.set(null),
  });

  // ---- the panel
  const host = deps.host ?? document.querySelector('#panel-body') ?? document.body;
  const panel = document.createElement('section');
  panel.id = 'stick-lab';
  const options = <T extends string>(list: readonly T[], label: (v: T) => string): string => list.map((v) => `<option value="${v}">${label(v)}</option>`).join('');
  panel.innerHTML = `<h3>Stick lab</h3>
<p class="sl-note">Find your look-stick setting. While it runs it puts the game's own stick presets (CONTROLLER OPTIONS) on the stick in turn, measures what your view does on fixed drills, then gives yours back. Not part of the original game.</p>
<label>Run <select id="stick-lab-run">${options(LAB_RUN_ORDER, (r) => LAB_RUN_NAMES[r])}</select></label>
<label>Setting (check, sweep, one drill) <select id="stick-lab-setting">${options(LAB_SETTING_ORDER, (s) => (s === 'yours' ? 'Yours (as stored)' : name(s)))}</select></label>
<label>Ring size <select id="stick-lab-size">${options(TARGET_SIZE_ORDER, (s) => `${s[0]!.toUpperCase()}${s.slice(1)} (${TARGET_RADIUS_DEG[s]}°)`)}</select></label>
<label>Tracking speed <select id="stick-lab-speed">${options(TRACK_SPEED_ORDER, (s) => `${s[0]!.toUpperCase()}${s.slice(1)} (${TRACK_SPEED_DEG[s]}°/s)`)}</select></label>
<p class="sl-note sl-sweep"></p>
<div class="sl-buttons"><button type="button" id="stick-lab-start">Start</button><button type="button" id="stick-lab-show">Results</button><button type="button" id="stick-lab-clear">Clear results</button></div>
<output id="stick-lab-status" aria-live="polite"></output>
<p class="sl-note">What each preset does to the look stick:</p>
<table id="stick-lab-facts"></table><p class="sl-note sl-yours"></p>`;
  host.append(panel);
  const $ = <T extends Element>(sel: string): T => panel.querySelector(sel) as T;
  const runSel = $<HTMLSelectElement>('#stick-lab-run'), settingSel = $<HTMLSelectElement>('#stick-lab-setting');
  const sizeSel = $<HTMLSelectElement>('#stick-lab-size'), speedSel = $<HTMLSelectElement>('#stick-lab-speed');
  const startBtn = $<HTMLButtonElement>('#stick-lab-start'), status = $<HTMLOutputElement>('#stick-lab-status');
  const yoursLine = $<HTMLElement>('.sl-yours'), sweepLine = $<HTMLElement>('.sl-sweep');
  {
    const facts = $<HTMLTableElement>('#stick-lab-facts');
    const head = facts.insertRow();
    for (const h of ['Preset', 'Dead zone', 'Top turn', 'Half push', 'Wind-up']) { const th = document.createElement('th'); th.textContent = h; head.append(th); }
    for (const id of ['recruit', 'sailor', 'seal'] as const) {
      const f = stickFacts(stickOfSetting(id, RIGHT_STICK));   // a preset's words: the player's own not read
      const row = facts.insertRow();
      for (const c of [name(id), pct(f.deadZone), `${deg(f.topTurnDeg)}/s`, `${deg(f.halfPushTurnDeg)}/s`, secs(f.windUpS)]) row.insertCell().textContent = c;
    }
  }

  // ---- the overlay
  const hud = document.createElement('div');
  hud.id = 'stick-lab-hud';
  hud.hidden = true;
  hud.innerHTML = '<div class="sl-title"></div><div class="sl-line"></div><div class="sl-banner"></div>';
  document.body.append(hud);
  const hudTitle = hud.querySelector('.sl-title') as HTMLElement, hudLine = hud.querySelector('.sl-line') as HTMLElement;
  const hudBanner = hud.querySelector('.sl-banner') as HTMLElement;
  const side = document.createElement('div');
  side.id = 'stick-lab-side';
  side.hidden = true;
  side.innerHTML = `<div class="sl-graph-line"></div><svg class="sl-graph" width="190" height="96" viewBox="0 0 190 96" aria-label="Last flick"></svg>
<div class="sl-check-line"></div><svg class="sl-check" width="96" height="96" viewBox="-50 -50 100 100" aria-label="Stick check"></svg>`;
  document.body.append(side);
  const graph = side.querySelector('.sl-graph') as SVGSVGElement, graphLine = side.querySelector('.sl-graph-line') as HTMLElement;
  const check = side.querySelector('.sl-check') as SVGSVGElement, checkLine = side.querySelector('.sl-check-line') as HTMLElement;
  graph.style.display = 'none';                       // no box until a flick is done
  const arrow = document.createElement('div');
  arrow.id = 'stick-lab-arrow';
  arrow.hidden = true;
  arrow.textContent = '➤';
  document.body.append(arrow);

  const svg = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  };

  // ---- the stick check: the push as the pad gives it, and the game's own per-axis dead zone of the setting on the stick
  const checkBands = svg('g', {});
  const checkDot = svg('circle', { cx: 0, cy: 0, r: 4, fill: '#f3d27a' });
  check.append(svg('rect', { x: -45, y: -45, width: 90, height: 90, fill: 'none', stroke: '#ffffff44', 'stroke-width': 0.8 }), checkBands, checkDot);
  let bandsFor: StickConfig | null = null;
  const drawCheck = (stick: StickConfig, push: readonly [number, number] | null): void => {
    if (!bandsFor || !sameStick(bandsFor, stick)) {
      bandsFor = stick;
      const z = stick.deadZone * 45;
      checkBands.replaceChildren(
        svg('rect', { x: -z, y: -45, width: 2 * z, height: 90, fill: '#ff8a6533' }),
        svg('rect', { x: -45, y: -z, width: 90, height: 2 * z, fill: '#ff8a6522' }),
      );
    }
    const [x, y] = push ?? [0, 0];
    checkDot.setAttribute('cx', (x * 45).toFixed(1));
    checkDot.setAttribute('cy', (-y * 45).toFixed(1));
    checkLine.textContent = push
      ? `Stick check: this push turns ${deg(turnOfPush(x, y, stick))}/s · the red band turns nothing (dead zone ${pct(stick.deadZone)})`
      : 'Stick check: no pad read';
  };

  // ---- the last flick's graph: degrees along the turn against time, the ring's band shaded
  let drawnFlick: FlickResult | null = null;
  const drawGraph = (r: FlickResult | null, radius: number): void => {
    if (r === drawnFlick) return;
    drawnFlick = r;
    graph.style.display = r && r.trace.length >= 2 ? '' : 'none';
    if (!r || r.trace.length < 2) { graph.replaceChildren(); graphLine.textContent = ''; return; }
    const tMax = Math.max(r.trace[r.trace.length - 1]![0], 0.5);
    const pMax = Math.max(r.distance + radius, ...r.trace.map((p) => p[1])) * 1.1;
    const pMin = Math.min(0, ...r.trace.map((p) => p[1]));
    const X = (t: number): number => 6 + (t / tMax) * 178, Y = (p: number): number => 90 - ((p - pMin) / (pMax - pMin)) * 84;
    const parts: SVGElement[] = [
      svg('rect', { x: 6, y: Y(r.distance + radius), width: 178, height: Math.max(1, Y(r.distance - radius) - Y(r.distance + radius)), fill: '#9fe0a833' }),
      svg('line', { x1: 6, y1: Y(r.distance), x2: 184, y2: Y(r.distance), stroke: '#9fe0a8', 'stroke-width': 0.8, 'stroke-dasharray': '3 2' }),
      svg('polyline', { points: r.trace.map(([t, p]) => `${X(t).toFixed(1)},${Y(p).toFixed(1)}`).join(' '), fill: 'none', stroke: '#f3d27a', 'stroke-width': 1.4 }),
    ];
    if (r.acquireS !== null) parts.push(svg('line', { x1: X(r.acquireS), y1: 6, x2: X(r.acquireS), y2: 90, stroke: '#ffffff66', 'stroke-width': 0.8 }));
    graph.replaceChildren(...parts);
    graphLine.textContent = `Last flick ${deg(r.distance)}: ${r.acquired ? secs(r.acquireS) : 'missed'} · past the ring ${pct(r.overshootPct)} · ${r.reversals} correction${r.reversals === 1 ? '' : 's'}`;
  };

  // ---- the rings in the scene
  let rings: Group | null = null;
  const ringParts: { group: Group; fill: MeshBasicMaterial; edge: MeshBasicMaterial }[] = [];
  const material = (opacity: number): MeshBasicMaterial =>
    new MeshBasicMaterial({ color: COLOURS.live, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: DoubleSide });
  const ensureRings = (): Group | null => {
    const scene = deps.scene?.() ?? null;
    if (!scene) return null;
    if (!rings) {
      rings = new Group();
      rings.name = 'stick-lab-targets';
      const fill = material(0.22), edge = material(0.95);
      const g = new Group();
      const disc = new Mesh(new CircleGeometry(1, 40), fill), ring = new Mesh(new RingGeometry(0.82, 1, 48), edge);
      for (const m of [disc, ring]) { m.renderOrder = 999; m.frustumCulled = false; g.add(m); }
      rings.add(g);
      ringParts.push({ group: g, fill, edge });
    }
    if ((rings.parent as unknown) !== scene) scene.add(rings);
    return rings;
  };
  const hideRings = (): void => { if (rings) rings.visible = false; };
  const placeRings = (v: LabView, eye: V3 | null): void => {
    if (!v.targets.length || !eye) { hideRings(); return; }
    const group = ensureRings();
    if (!group) return;
    group.visible = true;
    const cam = deps.camera?.() ?? null;
    const d = cam ? Math.min(cam.far * 0.5, Math.max(cam.near * 100, 1)) : 100;
    ringParts.forEach((part, i) => {
      const t = v.targets[i];
      part.group.visible = !!t;
      if (!t) return;
      const dir = dirOf(t.at[0], t.at[1]);
      part.group.position.set(eye[0] + dir[0] * d, eye[1] + dir[1] * d, eye[2] + dir[2] * d);
      part.group.scale.setScalar(d * Math.tan((t.radius * Math.PI) / 180));
      part.group.lookAt(eye[0], eye[1], eye[2]);
      part.fill.color.setHex(COLOURS[t.state]);
      part.edge.color.setHex(COLOURS[t.state]);
    });
  };

  // ---- the results screen
  const screen = document.createElement('div');
  screen.id = 'stick-lab-results';
  screen.hidden = true;
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-label', 'Stick lab results');
  screen.innerHTML = `<div class="sl-box"><h2>STICK LAB · RESULTS</h2><p class="sl-sub"></p><div class="sl-table"></div><div class="sl-advice"></div>
<p class="sl-rec"></p><div class="sl-extra"></div><div class="sl-buttons"></div><output class="sl-note" aria-live="polite"></output>
<p class="sl-hint">Pad: d-pad, Cross, Circle closes · Keys: arrows, Enter, Esc closes · Not part of the original game.</p></div>`;
  document.body.append(screen);
  const scrSub = screen.querySelector('.sl-sub') as HTMLElement, scrTable = screen.querySelector('.sl-table') as HTMLElement;
  const scrAdvice = screen.querySelector('.sl-advice') as HTMLElement, scrRec = screen.querySelector('.sl-rec') as HTMLElement;
  const scrButtons = screen.querySelector('.sl-buttons') as HTMLElement, scrNote = screen.querySelector('.sl-note') as HTMLElement;
  const scrTitle = screen.querySelector('h2') as HTMLElement, scrExtra = screen.querySelector('.sl-extra') as HTMLElement;
  screen.addEventListener('click', (e) => { if (e.target === screen) closeResults(); });
  let focusAt = 0;
  const buttons = (): HTMLButtonElement[] => [...scrButtons.querySelectorAll('button')];
  const focus = (i: number): void => {
    const bs = buttons();
    if (!bs.length) return;
    focusAt = (i + bs.length) % bs.length;
    bs[focusAt]!.focus();
  };

  /** A row of a results table: its name, its numbers, and (a sweep's) the DEAD ZONE slider's position for its dead zone. */
  interface Row { label: string; r: LabResult; slider?: number }
  const resultsTable = (rows: readonly Row[]): HTMLTableElement => {
    const sweep = rows.some((x) => x.slider !== undefined);
    type Col = { head: string; value: (r: LabResult) => number | null; text: (x: Row) => string; better?: 'low' | 'high' };
    const cols: Col[] = [
      ...(sweep ? [{ head: 'Dead zone slider', value: () => null, text: (x: Row) => `${x.slider}%` }] : [
        { head: 'Top turn', value: () => null, text: (x: Row) => `${deg(stickFacts(x.r.stick).topTurnDeg)}/s` },
        { head: 'Dead zone', value: () => null, text: (x: Row) => pct(x.r.stick.deadZone) },
      ]),
      { head: 'Flick time', value: (r) => r.flick?.meanAcquireS ?? null, text: ({ r }) => (r.flick ? `${secs(r.flick.meanAcquireS)} (${r.flick.acquired}/${r.flick.trials})` : '-'), better: 'low' },
      { head: 'Big turns', value: (r) => r.flick?.bands.large.meanAcquireS ?? null, text: ({ r }) => secs(r.flick?.bands.large.meanAcquireS ?? null), better: 'low' },
      { head: 'Small: past ring', value: (r) => r.flick?.bands.small.meanOvershootPct ?? null, text: ({ r }) => pct(r.flick?.bands.small.meanOvershootPct ?? null), better: 'low' },
      { head: 'Corrections', value: (r) => r.flick?.bands.small.meanReversals ?? null, text: ({ r }) => (r.flick?.bands.small.meanReversals ?? null)?.toFixed(1) ?? '-', better: 'low' },
      { head: 'Stick→view', value: (r) => r.flick?.meanStickLagS ?? null, text: ({ r }) => secs(r.flick?.meanStickLagS ?? null), better: 'low' },
      { head: 'Tracking on ring', value: (r) => r.track?.onTargetShare ?? null, text: ({ r }) => pct(r.track?.onTargetShare ?? null), better: 'high' },
      { head: 'Ahead (−behind)', value: () => null, text: ({ r }) => (r.track ? `${r.track.leadDeg >= 0 ? '+' : '−'}${Math.abs(r.track.leadDeg).toFixed(1)}°` : '-') },
    ];
    const t = document.createElement('table');
    const head = t.createTHead().insertRow();
    for (const h of [sweep ? 'Dead zone' : 'Setting', ...cols.map((c) => c.head)]) { const th = document.createElement('th'); th.textContent = h; head.append(th); }
    const body = t.createTBody();
    for (const x of rows) {
      const row = body.insertRow();
      row.insertCell().textContent = x.label;
      for (const c of cols) {
        const cell = row.insertCell();
        cell.textContent = c.text(x);
        const v = c.value(x.r);
        if (c.better && v !== null && rows.length > 1) {
          const all = rows.map((y) => c.value(y.r)).filter((y): y is number => y !== null);
          if (v === (c.better === 'low' ? Math.min(...all) : Math.max(...all))) cell.className = 'best';
        }
      }
    }
    return t;
  };

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string, cls = ''): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const adviceList = (r: LabResult): HTMLUListElement => {
    const ul = document.createElement('ul');
    for (const a of adviceOf(r.flick, r.track, TARGET_RADIUS_DEG[choices.size])) ul.append(el('li', a.text));
    return ul;
  };
  const drillsLine = (): string => `ring size ${TARGET_RADIUS_DEG[choices.size]}° · tracking at ${TRACK_SPEED_DEG[choices.speed]}°/s`;
  /** Where a CUSTOM dead zone is set by hand: CONTROLLER OPTIONS, from the setting's own sliders. */
  const whereToSet = (base: LabSettingId, slider: number): string =>
    `in OPTIONS → CONTROLLER OPTIONS choose ${base === 'yours' ? 'CUSTOM' : `${name(base)}, then CUSTOM (it starts from ${name(base)}'s sliders)`}, and set Dead zone to ${slider}%.`;

  type Button = { text: string; cls: string; act: () => void };
  /** A preset saved as the options' own choice does, with what to do if it did not take. */
  const usePreset = (pick: Exclude<LabSettingId, 'yours'>): Button => ({
    text: `Use ${name(pick)}`, cls: 'stick-lab-pick', act: () => {
      const ok = deps.keepPreset?.(LAB_SETTINGS[pick].preset!) === true;
      if (!ok) { scrNote.textContent = `Could not save it here: choose ${name(pick)} as the stick preset in OPTIONS → CONTROLLER OPTIONS.`; return; }
      const took = presetOfStick(deps.stick.yours()) === pick;
      scrNote.textContent = `${name(pick)} is now your stick preset.${took ? '' : ' If the stick still feels the same, choose it in OPTIONS → CONTROLLER OPTIONS too.'}`;
      renderPanel();
    },
  });

  /** The comparison of each setting's latest numbers, a suggestion, and a button to use it. */
  const compareSection = (): Button[] => {
    const shown = readResults(deps.settings, choices.size, choices.speed);
    scrSub.textContent = `${drillsLine()} · the latest run of each setting`;
    scrTable.replaceChildren(shown.length ? resultsTable(shown.map((r) => ({ label: name(r.setting), r }))) : document.createTextNode('No results yet for this ring size and tracking speed: run the comparison.'));
    scrAdvice.replaceChildren(...shown.flatMap((r) => [el('h4', name(r.setting)), adviceList(r)]));
    const rec = recommend(shown, TARGET_RADIUS_DEG[choices.size]);
    const yours = presetOfStick(deps.stick.yours());
    if (!rec) { scrRec.textContent = shown.length === 1 ? 'Run the comparison to see the presets side by side.' : ''; return []; }
    if (rec.best === 'yours') { scrRec.textContent = `Suggested: keep your own setting. ${rec.why}`; return []; }
    if (rec.best === yours) { scrRec.textContent = `Suggested: ${rec.why} It is already your stick preset.`; return []; }
    scrRec.textContent = `Suggested: ${rec.why}`;
    return [usePreset(rec.best)];
  };

  /** One setting's run beside its run before, and what it says about this one. */
  const singleSection = (one: { result: LabResult; before: LabResult | null }): Button[] => {
    const { result: r, before } = one, f = stickFacts(r.stick);
    scrSub.textContent = `${name(r.setting)} (dead zone ${pct(f.deadZone)}, top turn ${deg(f.topTurnDeg)}/s) · ${drillsLine()}`;
    scrTable.replaceChildren(resultsTable([{ label: 'This run', r }, ...(before ? [{ label: 'Last time', r: before }] : [])]));
    scrAdvice.replaceChildren(adviceList(r));
    if (!before) scrRec.textContent = `The first check of ${name(r.setting)} at this ring size and tracking speed: check it again after a change to see the difference.`;
    else {
      const parts: string[] = [];
      if (r.flick && before.flick) parts.push(`flicks ${secs(r.flick.meanAcquireS)} (last time ${secs(before.flick.meanAcquireS)})`);
      if (r.track && before.track) parts.push(`on the tracking ring ${pct(r.track.onTargetShare)} (last time ${pct(before.track.onTargetShare)})`);
      const other = sameStick(r.stick, before.stick) ? '' : ` Last time ran on another stick (dead zone ${pct(before.stick.deadZone)}, top turn ${deg(stickFacts(before.stick).topTurnDeg)}/s).`;
      scrRec.textContent = `${parts.length ? `This run against last time: ${parts.join('; ')}.` : 'Last time ran the other drill.'}${other}`;
    }
    const pick = r.setting;
    return pick !== 'yours' && presetOfStick(deps.stick.yours()) !== pick ? [usePreset(pick)] : [];
  };

  /** A sweep's rows, its pick, and a button to save that dead zone as the options' own CUSTOM sliders would. */
  const sweepSection = (rec: SweepRecord, into: { sub: HTMLElement; table: HTMLElement; rec: HTMLElement }): Button[] => {
    const own = (r: LabResult): boolean => Math.abs(r.stick.deadZone - rec.baseStick.deadZone) < 0.005;
    const baseName = rec.base === 'yours' ? 'your CUSTOM setting' : name(rec.base);
    into.sub.textContent = `${rec.base === 'yours' ? 'Your CUSTOM setting\'s' : `${name(rec.base)}'s`} look speed and acceleration at each dead zone · ${drillsLine()}${rec.floor > 0 ? ` · your drift guard ${pct(rec.floor)}` : ''}`;
    const rows = rec.results.map((r) => ({ label: `${pct(r.stick.deadZone)}${own(r) ? ' (now)' : ''}`, r, slider: sliderOfDeadZone(r.stick.deadZone) }));
    into.table.replaceChildren(rows.length ? resultsTable(rows) : document.createTextNode('No dead zone finished.'));
    const pick = recommendDeadZone(rec.results, TARGET_RADIUS_DEG[choices.size]);
    if (!pick) { into.rec.textContent = 'Run the sweep to the end to compare dead zones.'; return []; }
    const best = rec.results[pick.index]!, slider = sliderOfDeadZone(best.stick.deadZone);
    const cut = SWEEP_SLIDERS.some((p) => deadZoneOfSlider(p) < rec.floor - 1e-6);
    const lower = pick.smallest && cut ? ` Your drift guard (${pct(rec.floor)}) kept the sweep from going lower: lower ${GUARD_ROW} to try smaller ones.` : '';
    into.rec.textContent = `Suggested: ${pick.why}${lower}`;
    if (own(best)) {
      if (rec.base === 'yours' || presetOfStick(deps.stick.yours()) === rec.base) { into.rec.textContent += ` That is ${baseName} as it is already.`; return []; }
      into.rec.textContent += ` That is ${name(rec.base)} as it is.`;
      return [usePreset(rec.base as Exclude<LabSettingId, 'yours'>)];
    }
    into.rec.textContent += ` Its Dead zone slider: ${slider}%.`;
    return [{
      text: `Use dead zone ${pct(best.stick.deadZone)} (CUSTOM)`, cls: 'stick-lab-use-dz', act: () => {
        const where = whereToSet(rec.base, slider), deadZone = Math.fround(slider / 100);
        let ok: boolean;
        if (rec.base === 'yours') {
          if (!sameStick({ ...deps.stick.yours(), deadZone: 0 }, { ...rec.baseStick, deadZone: 0 })) {
            scrNote.textContent = `Your CUSTOM setting changed since this sweep: run the sweep again, or ${where}`;
            return;
          }
          ok = deps.keepCustom?.({ deadZone }) === true;
        } else {
          const t = stickTunersOfPreset(LAB_SETTINGS[rec.base].preset!);
          ok = deps.keepCustom?.({ sensitivity: t.sensitivity, inertia: t.inertia, deadZone }) === true;
        }
        if (!ok) { scrNote.textContent = `Could not save it here: ${where}`; return; }
        const took = Math.abs(deps.stick.yours().deadZone - best.stick.deadZone) < 0.005;
        scrNote.textContent = `Saved: CUSTOM with ${rec.base === 'yours' ? 'your' : `${name(rec.base)}'s`} look speed and acceleration, dead zone ${pct(best.stick.deadZone)} (Dead zone slider ${slider}%).${took ? '' : ` If the stick still feels the same, ${where}`}`;
        renderPanel();
      },
    }];
  };

  /** The run that finished last, for the check's screen: its result and the setting's numbers before it. */
  let lastSingle: { result: LabResult; before: LabResult | null } | null = null;
  type ResultsView = 'all' | 'single' | 'sweep';
  const openResults = (view: ResultsView = 'all', message = ''): void => {
    document.exitPointerLock?.();
    const sweep = readSweep(deps.settings, choices.size, choices.speed);
    let bs: Button[] = [];
    scrExtra.replaceChildren();
    scrAdvice.replaceChildren();
    if (view === 'single' && lastSingle) {
      scrTitle.textContent = 'STICK LAB · CHECK';
      bs = singleSection(lastSingle);
    } else if (view === 'sweep' && sweep) {
      scrTitle.textContent = 'STICK LAB · DEAD-ZONE SWEEP';
      bs = sweepSection(sweep, { sub: scrSub, table: scrTable, rec: scrRec });
    } else {
      scrTitle.textContent = 'STICK LAB · RESULTS';
      bs = compareSection();
      if (sweep) {
        const sub = el('p', '', 'sl-sub'), table = el('div', ''), rec = el('p', '', 'sl-rec');
        bs = [...bs, ...sweepSection(sweep, { sub, table, rec })];
        scrExtra.replaceChildren(el('h4', 'Dead-zone sweep'), sub, table, rec);
      }
    }
    const buttons_ = [...bs,
      { text: 'Run again', cls: 'stick-lab-again', act: () => { closeResults(); start(); } },
      { text: 'Close', cls: 'stick-lab-close', act: () => closeResults() }];
    scrButtons.replaceChildren(...buttons_.map((b) => {
      const e = el('button', b.text, b.cls);
      e.type = 'button';
      e.addEventListener('click', b.act);
      return e;
    }));
    scrNote.textContent = message;
    screen.hidden = false;
    focus(0);
  };
  const closeResults = (): void => {
    if (screen.hidden) return;
    screen.hidden = true;
    (document.activeElement as HTMLElement | null)?.blur?.();
  };

  // ---- the panel's state
  const syncControls = (): void => {
    runSel.value = choices.run; settingSel.value = choices.setting; sizeSel.value = choices.size; speedSel.value = choices.speed;
    settingSel.disabled = choices.run === 'compare';
  };
  const percents = (xs: readonly number[]): string => {
    const t = xs.map((x) => pct(x));
    return t.length > 1 ? `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}` : t.join('');
  };
  /** The sweep's plan in words, read when the panel is drawn after install (the player's stick is read lazily). */
  const renderSweepLine = (): void => {
    if (choices.run !== 'sweep') { sweepLine.textContent = ''; return; }
    const guard = deps.driftGuard?.() ?? null;
    if (guard === null) { sweepLine.textContent = 'The sweep needs a controller: connect one and move a stick.'; return; }
    const yours = deps.stick.yours(), base = resolveSetting(choices.setting, yours);
    const sticks = sweepSticks(stickOfSetting(base, yours), guard);
    const cut = SWEEP_SLIDERS.some((p) => deadZoneOfSlider(p) < guard - 1e-6);
    sweepLine.textContent = `Sweep: ${base === 'yours' ? 'your CUSTOM setting\'s' : `${name(base)}'s`} look speed and acceleration at dead zones `
      + `${percents(sticks.map((x) => x.stick.deadZone))}, about 40 s each.${cut ? ` Your drift guard (${pct(guard)}) stops it going lower.` : ''}`;
  };
  const say = (text: string): void => { if (status.textContent !== text) status.textContent = text; };
  const renderPanel = (): void => {
    startBtn.textContent = session.active() ? 'Stop' : 'Start';
    say(note);
    const yours = deps.stick.yours(), preset = presetOfStick(yours), f = stickFacts(yours);
    yoursLine.textContent = `Your setting now: ${preset ? name(preset) : `CUSTOM (dead zone ${pct(f.deadZone)}, Dead zone slider ${sliderOfDeadZone(f.deadZone)}%, top turn ${deg(f.topTurnDeg)}/s)`}.`;
    renderSweepLine();
  };
  const choose = (patch: Partial<LabChoices>): void => {
    choices = { ...choices, ...patch };
    writeLabChoices(deps.settings, choices);
    syncControls();
    renderSweepLine();
  };
  runSel.addEventListener('change', () => choose({ run: runSel.value as LabChoices['run'] }));
  settingSel.addEventListener('change', () => choose({ setting: settingSel.value as LabSettingId }));
  sizeSel.addEventListener('change', () => choose({ size: sizeSel.value as TargetSize }));
  speedSel.addEventListener('change', () => choose({ speed: speedSel.value as TrackSpeed }));
  startBtn.addEventListener('click', () => { if (session.active()) stop(); else start(); });
  $<HTMLButtonElement>('#stick-lab-show').addEventListener('click', () => openResults('all'));
  $<HTMLButtonElement>('#stick-lab-clear').addEventListener('click', () => {
    clearResults(deps.settings, choices.size, choices.speed);
    note = 'Results cleared.';
    renderPanel();
    if (!screen.hidden) openResults('all');
  });
  syncControls();

  // ---- the overlay's drawing
  const render = (v: LabView, push: readonly [number, number] | null, aim: Vec2 | null): void => {
    const running = session.active();
    hud.hidden = !running;
    side.hidden = !running;
    if (!running) { arrow.hidden = true; return; }
    const label = v.label!, drill = v.drill!, stick = v.stick!;
    const which = v.entries > 1 ? ` (${v.entry + 1}/${v.entries})` : '';
    hudTitle.textContent = `STICK LAB · ${label}${which} · ${drill === 'flick' ? `FLICKS ${Math.min(v.trial + 1, v.trials)}/${v.trials}` : 'TRACKING'}`;
    if (v.paused) {
      hudLine.textContent = 'Paused';
      hudBanner.textContent = 'Close the menu, or get back on your feet: this drill then starts again.';
    } else if (v.phase === 'intro') {
      const f = stickFacts(stick);
      hudLine.textContent = `${label}: top turn ${deg(f.topTurnDeg)}/s · dead zone ${pct(f.deadZone)} · wind-up ${secs(f.windUpS)}`;
      hudBanner.textContent = `${drill === 'flick' ? 'Flicks: turn to each ring and hold the reticle on it.' : 'Tracking: keep the reticle on the moving ring.'} Starts in ${Math.ceil(v.introLeft)}`;
    } else if (drill === 'flick') {
      hudLine.textContent = 'Turn to the ring and hold the reticle on it';
      hudBanner.textContent = '';
    } else {
      hudLine.textContent = `Keep the reticle on the ring · ${Math.max(0, Math.ceil(TRACK_SECONDS - (v.track?.elapsed ?? 0)))} s · on the ring ${pct(v.track?.onTargetShare ?? 0)}`;
      hudBanner.textContent = '';
    }
    drawGraph(v.lastFlick, TARGET_RADIUS_DEG[session.options().size]);
    drawCheck(stick, push);
    const t = v.targets[0];
    if (t && aim) {
      const daz = wrapDeg(t.at[0] - aim[0]), del = t.at[1] - aim[1];
      arrow.hidden = Math.hypot(daz, del) <= ARROW_DEG;
      if (!arrow.hidden) {
        const a = Math.atan2(-del, daz), r = 120;
        arrow.style.transform = `translate(-50%, -50%) translate(${(Math.cos(a) * r).toFixed(0)}px, ${(Math.sin(a) * r).toFixed(0)}px) rotate(${a.toFixed(3)}rad)`;
      }
    } else arrow.hidden = true;
  };

  // ---- running
  /** The run under way, as it started: its choices, the stick it read, its drift guard, and the setting's numbers before it. */
  let running: { choices: LabChoices; yours: StickConfig; floor: number; before: LabResult | null } | null = null;
  /** A run's numbers kept: a sweep apart, as a whole (two dead zones at least); any other run setting by setting. */
  const keep = (results: readonly LabResult[], partial: boolean): void => {
    const run = running;
    if (!run || !results.length) return;
    const { size, speed } = run.choices;
    if (run.choices.run !== 'sweep') { keepResults(deps.settings, size, speed, results); return; }
    if (partial && results.length < 2) return;
    const base = resolveSetting(run.choices.setting, run.yours);
    keepSweep(deps.settings, size, speed, { base, baseStick: stickOfSetting(base, run.yours), floor: run.floor, results: [...results], at: Date.now() });
  };

  const finish = (): void => {
    const results = session.results(), run = running!;
    keep(results, false);
    running = null;
    note = !results.length ? 'Done.' : run.choices.run === 'sweep' ? `Done: ${results.length} dead zones measured.`
      : `Done: ${results.map((r) => name(r.setting)).join(', ')} measured.`;
    hideRings();
    render(session.view(), null, null);
    renderPanel();
    if (run.choices.run === 'compare') openResults('all');
    else if (run.choices.run === 'sweep') openResults('sweep');
    else {
      lastSingle = results[0] ? { result: results[0], before: run.before } : null;
      openResults('single');
    }
  };

  const start = (patch: Partial<LabChoices> = {}): true | string => {
    if (deps.inMatch()) { note = STICK_LAB_IN_MATCH; renderPanel(); return STICK_LAB_IN_MATCH; }
    if (!deps.ready()) { note = STICK_LAB_NEEDS_WALK; renderPanel(); return STICK_LAB_NEEDS_WALK; }
    if (Object.keys(patch).length) choose(patch);
    const yours = deps.stick.yours();
    let floor = 0;
    if (choices.run === 'sweep') {
      const guard = deps.driftGuard?.() ?? null;
      if (deps.push() === null) { note = STICK_LAB_SWEEP_NEEDS_PAD; renderPanel(); return STICK_LAB_SWEEP_NEEDS_PAD; }
      floor = guard ?? 0;
      if (sweepSticks(stickOfSetting(resolveSetting(choices.setting, yours), yours), floor).length < 2) {
        note = stickLabSweepBelowGuard(floor);
        renderPanel();
        return note;
      }
    }
    closeResults();
    deps.yieldOthers?.();
    ended = false;
    const one = resolveSetting(choices.setting, yours);
    const before = choices.run === 'compare' || choices.run === 'sweep' ? null
      : readResults(deps.settings, choices.size, choices.speed).find((r) => r.setting === one) ?? null;
    running = { choices: { ...choices }, yours, floor, before };
    session.start({ ...choices, yours, floor });
    drawGraph(null, 0);                                // the last run's flick off the overlay
    note = 'Running.';
    render(session.view(), null, null);
    renderPanel();
    return true;
  };
  const stop = (why = 'Stopped.'): void => {
    if (!session.active()) return;
    session.stop();
    keep(session.results(), true);
    running = null;
    note = why;
    hideRings();
    render(session.view(), null, null);
    renderPanel();
  };

  const frame = (dt: number): void => {
    if (!session.active()) { hideRings(); return; }
    const other = deps.busy?.() ?? null;
    if (other) { stop(`Stick lab stopped: ${other} started.`); return; }
    const expected = session.expectedStick();
    if (expected && !sameStick(deps.stick.current(), expected)) deps.stick.set(expected);
    const ray = deps.ready() ? deps.aim() : null;
    const aim = ray ? azElOf([ray.at[0] - ray.eye[0], ray.at[1] - ray.eye[1], ray.at[2] - ray.eye[2]]) : null;
    const push = deps.push();
    session.frame(dt, aim, push ? Math.min(1, Math.hypot(push[0], push[1])) : null, deps.paused?.() === true);
    const v = session.view();
    if (v.phase === 'done' && !ended) { ended = true; finish(); return; }
    placeRings(v, ray?.eye ?? null);
    render(v, push, aim);
  };

  // ---- the results screen's keys and pad
  const onKey = (e: KeyboardEvent): void => {
    if (screen.hidden || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || /^F\d+$/.test(e.code)) return;
    e.stopImmediatePropagation();                            // open, the game hears no key
    const prev = e.code === 'ArrowLeft' || e.code === 'ArrowUp', next = e.code === 'ArrowRight' || e.code === 'ArrowDown';
    const press = e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space', close = e.code === 'Escape' || e.code === 'Backspace';
    if (!prev && !next && !press && !close) return;
    e.preventDefault();
    if (prev) focus(focusAt - 1);
    else if (next) focus(focusAt + 1);
    else if (press && !e.repeat) buttons()[focusAt]?.click();
    else if (close) closeResults();
  };
  window.addEventListener('keydown', onKey, true);

  let was: ReadonlySet<string> = new Set();
  const held = new Set<string>();
  const pad = (down: ReadonlySet<string>): boolean => {
    const pressed = (b: string): boolean => down.has(b) && !was.has(b);
    const take = (): void => { for (const b of down) held.add(b); };
    if (!screen.hidden) {
      if (pressed('Left') || pressed('Up')) focus(focusAt - 1);
      else if (pressed('Right') || pressed('Down')) focus(focusAt + 1);
      if (pressed('Cross')) { take(); buttons()[focusAt]?.click(); }
      else if (pressed('Circle') || pressed('Triangle') || pressed('Start')) { take(); closeResults(); }
    }
    for (const b of [...held]) if (!down.has(b)) held.delete(b);   // a button the screen took is its until let go
    was = new Set(down);
    return !screen.hidden || held.size > 0;
  };

  return {
    start, stop: () => stop(), active: () => session.active(), frame, pad,
    resultsOpen: () => !screen.hidden,
    view: () => session.view(),
    reset: () => stop('Stopped: a new map.'),
    dispose: () => {
      stop();
      window.removeEventListener('keydown', onKey, true);
      rings?.removeFromParent();
      for (const el of [panel, hud, side, arrow, screen]) el.remove();
    },
  };
}
