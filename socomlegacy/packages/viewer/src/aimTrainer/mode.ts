/**
 * The test room's aim trainer: its panel and its overlay (`./drills` `AIM_TRAINER_ADAPTATION`, a browser addition with no
 * original, product track; a test-room mode as the zombies are, `../zombies/mode`). Started from its panel or from the
 * Training menu (`../training/menu`, F4), which also offers it with grenades (`./grenades`).
 *
 * Where it runs: the test room's own offline match, the room the page runs in itself (`../net/loopback`), and nowhere
 * else -- never an online room, a lobby or a replay (`inMatch` refuses a start; `../main` mounts none of it in a replay
 * frame). That room is made with the trainer's hooks (`roomOptions`): its step and round start drive the targets
 * (`./range`), and its combat report (the playtest instrument, `RoomOptions.combatReport`, which changes nothing the
 * room does) is what the numbers and the hit feedback read (`./stats`, `./feedback`). The game's own HUD is not touched:
 * the overlay is the trainer's own, shown only while it runs.
 */
import { segmentHit, type Grid } from '@s2u/scene';
import type { Object3D } from 'three';
import type { Room } from '../../../match/src/room';
import { throwableOf } from '../equipment';
import type { FireEvent } from '../fireCore';
import type { LoopbackOptions } from '../net/loopback';
import type { ServerEvent, Team } from '../net/protocol';
import { ZombieSpawnMap } from '../zombies/spawns';
import { AIM_TRAINER_ADAPTATION, DRILL_ORDER, DRILLS, MAX_TARGETS, RANGE_ORDER, RANGES, type DrillId, type RangeId, type V3 } from './drills';
import { FEEDBACK_SECONDS, hitLine } from './feedback';
import { isTargetSeat, TargetRange, TRAINEE_SEAT, type RangeSettings } from './range';
import { blastOutcomeOf, GrenadeTally, takeLine, type BlastOutcome, type GrenadeSummary } from './grenades';
import { boardScale, BUCKET_NAMES, BUCKET_ORDER, SPRAY_BOARD_ADAPTATION, SprayBoard, type AimSample, type SprayString } from './spray';
import { bestKey, drillKey, mergeBest, outcomeOf, readBests, TrainerStats, writeBests, type Summary } from './stats';
import { PracticeTracers, tracerColour } from './tracers';

export { AIM_TRAINER_ADAPTATION, SPRAY_BOARD_ADAPTATION };

/** Where the trainer's choices are kept (the page's settings, `../pageStore`), so a side switch's reload keeps them. */
export const AIM_TRAINER_SETTINGS_KEY = 's2u.aimTrainer.settings';
export const AIM_TRAINER_IN_MATCH = 'The aim trainer runs in the offline test room only. Leave the match first.';
export const AIM_TRAINER_NO_ROOM = 'Press Play to start the offline match, then start the trainer.';

/** The panel's choices: a run's settings, the hit line, and a target count for each drill (its own, until changed). */
export interface TrainerChoices extends Omit<RangeSettings, 'targets' | 'unlimitedGrenades'> {
  /** AIM_TRAINER_GRENADES_ADAPTATION: the room keeps the pouch full (`RangeSettings.unlimitedGrenades`). */
  unlimitedGrenades: boolean;
  feedback: boolean;
  /** SPRAY_BOARD_ADAPTATION: the spray board and the practice tracers (`./spray`, `./tracers`). */
  spray: boolean;
  targets: Readonly<Record<DrillId, number>>;
}
const drillCounts = (pick: (d: DrillId) => number): Record<DrillId, number> =>
  Object.fromEntries(DRILL_ORDER.map((d) => [d, pick(d)])) as Record<DrillId, number>;
export const DEFAULT_CHOICES: Readonly<TrainerChoices> = {
  drill: 'static', range: 'medium', outfit: 'random', unlimitedAmmo: false, unlimitedGrenades: false, feedback: true, spray: true,
  targets: drillCounts((d) => DRILLS[d].targets),
};

interface Store { get(key: string): string | null; set(key: string, value: string): unknown }

/** The kept choices; anything unreadable falls back to the default, field by field. */
export function readChoices(store: Pick<Store, 'get'>): TrainerChoices {
  let raw: Partial<TrainerChoices> = {};
  try { raw = JSON.parse(store.get(AIM_TRAINER_SETTINGS_KEY) ?? '{}') as Partial<TrainerChoices>; } catch { /* none */ }
  if (!raw || typeof raw !== 'object') raw = {};
  const counts = raw.targets && typeof raw.targets === 'object' && !Array.isArray(raw.targets) ? raw.targets as Partial<Record<DrillId, unknown>> : {};
  const count = (d: DrillId): number => {
    const n = counts[d];
    return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_TARGETS ? n as number : DRILLS[d].targets;
  };
  return {
    drill: DRILL_ORDER.includes(raw.drill as DrillId) ? raw.drill as DrillId : DEFAULT_CHOICES.drill,
    range: RANGE_ORDER.includes(raw.range as RangeId) ? raw.range as RangeId : DEFAULT_CHOICES.range,
    outfit: raw.outfit === 'random' || (Number.isInteger(raw.outfit) && (raw.outfit as number) >= 0 && (raw.outfit as number) < 8) ? raw.outfit as number | 'random' : DEFAULT_CHOICES.outfit,
    unlimitedAmmo: typeof raw.unlimitedAmmo === 'boolean' ? raw.unlimitedAmmo : DEFAULT_CHOICES.unlimitedAmmo,
    unlimitedGrenades: typeof raw.unlimitedGrenades === 'boolean' ? raw.unlimitedGrenades : DEFAULT_CHOICES.unlimitedGrenades,
    feedback: typeof raw.feedback === 'boolean' ? raw.feedback : DEFAULT_CHOICES.feedback,
    spray: typeof raw.spray === 'boolean' ? raw.spray : DEFAULT_CHOICES.spray,
    targets: drillCounts(count),
  };
}

export function writeChoices(store: Pick<Store, 'set'>, c: TrainerChoices): void {
  store.set(AIM_TRAINER_SETTINGS_KEY, JSON.stringify(c));
}

const pct = (x: number | null): string => (x === null ? '-' : `${Math.round(x * 100)}%`);
const secs = (x: number | null): string => (x === null ? '-' : `${x.toFixed(2)} s`);
const SIDE_WORD: Readonly<Record<Team, string>> = { seal: 'SEALs', terrorist: 'Terrorists' };
const SIDE_ONE: Readonly<Record<Team, string>> = { seal: 'a SEAL', terrorist: 'a Terrorist' };
const other = (side: Team): Team => (side === 'seal' ? 'terrorist' : 'seal');

/** The gun a run counts its best against: the one it fired most. */
export function mainWeapon(rows: readonly { weapon: string; shots: number }[]): string | null {
  let best: { weapon: string; shots: number } | null = null;
  for (const r of rows) if (!best || r.shots > best.shots) best = r;
  return best?.weapon ?? null;
}

export interface AimTrainerDeps {
  /** The page's offline room, or null with none (a server's match, the zombies' run, no Play). */
  room(): Room | null;
  /** The events of the page's client of that room, which carry the combat reports. */
  events(): { on(listener: (ev: ServerEvent) => void): () => void } | null;
  /** The page's collision hull. */
  grid(): Grid | null;
  /** The map's ARMORY outfits for a side, each labelled (`LoadedMap.types[side]`). */
  outfits(side: Team): readonly string[];
  /** The player's side in the offline room. */
  playerSide(): Team;
  /** Reload the test room with the player on `side` (the test room's `?side=`, `../testroomSide`). */
  switchSide(side: Team): void;
  /** True in a networked match (online, a replay). */
  inMatch(): boolean;
  settings: Store;
  /** Where the panel goes (the test room's side panel). */
  host?: Element | null;
  /**
   * SPRAY_BOARD_ADAPTATION: the page's own gun (`../fire` `Fire`), whose rounds the board places and the practice tracers
   * draw; the crosshair as the round read it (`../accuracy` `Accuracy.aimAtRound`); the scene the tracers go in. Absent,
   * the board has nothing to read.
   */
  fire?(): { subscribe(listener: (e: FireEvent) => void): () => void } | null;
  aimState?(): AimSample | null;
  scene?(): { add(o: Object3D): unknown } | null;
  /** A run's start: the page's modes that stand the offline room down (zombies, grenade practice on its own) let go first. */
  yieldOthers?(): void;
  /** A throwable's or a charge's name by id (the disc's kit table); absent, the baked records' (`../equipment` `throwableOf`). */
  itemName?(id: number): string | null;
  /** Standing points, sight and draws in place of the flood's, the hull's and `Math.random` (the tests' flat, seeded ground). */
  ground?: (origin: V3) => readonly V3[];
  sight?: (from: V3, to: V3) => boolean;
  random?: () => number;
}

export interface AimTrainer {
  readonly range: TargetRange;
  /** The options the page's offline room is made with: the trainer's hooks and the combat report. */
  roomOptions(): Pick<LoopbackOptions, 'combatReport' | 'beforeStep' | 'beforeRoundStart' | 'trainerKeepsRound'>;
  /** A run with the choices as they are, `patch` laid over them first (kept, as the panel's); true, or why not. */
  start(patch?: Partial<TrainerChoices>): true | string;
  stop(): void;
  toggle(): void;
  /** AIM_TRAINER_GRENADES_ADAPTATION: each target a blast of the player's hurt during a run (grenade practice's live mode). */
  onBlast(listener: (o: BlastOutcome) => void): () => void;
  /** A map load or a room torn down: the run ends, its numbers kept as a finished run. */
  reset(): void;
}

const STYLE = `#aim-hud{pointer-events:none;position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:24;color:#eee;
text-shadow:0 2px 4px #000;font:13px/1.4 system-ui;text-align:center;min-width:320px}#aim-hud[hidden]{display:none}
#aim-hud .aim-title{letter-spacing:.14em;font-size:11px;color:#cfc6b0}#aim-hud .aim-line{font-size:16px;font-variant-numeric:tabular-nums}
#aim-hud .aim-hit{margin-top:6px;font-size:18px;font-weight:600;color:#f3d27a;opacity:0;transition:opacity .25s}#aim-hud .aim-hit.on{opacity:1}
#aim-hud .aim-hit.miss{color:#bbb}#aim-hud .aim-hit.head{color:#ff8a65}#aim-hud .aim-banner{margin-top:8px;font-size:15px;color:#9fe0a8}
#aim-trainer{border-top:1px solid #ffffff22;margin-top:8px;padding-top:6px}#aim-trainer h3{margin:4px 0}#aim-trainer label{display:block;margin:4px 0}
#aim-trainer .aim-note,#aim-trainer .aim-blurb{font-size:11px;opacity:.8;margin:2px 0}#aim-trainer table{font-size:11px;border-collapse:collapse;margin-top:4px}
#aim-trainer td,#aim-trainer th{padding:1px 6px 1px 0;text-align:left}#aim-trainer .aim-buttons{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
#aim-spray{pointer-events:none;position:fixed;left:14px;top:50%;transform:translateY(-50%);z-index:24;width:180px;color:#eee;
font:11px/1.35 system-ui;text-shadow:0 1px 3px #000}#aim-spray[hidden]{display:none}#aim-spray svg{display:block;width:180px;height:180px;
background:#0008;border:1px solid #ffffff33;border-radius:6px}#aim-spray .aim-n{font-size:5px;fill:#fff;text-anchor:middle;dominant-baseline:central}
#aim-spray .aim-spray-scale{opacity:.75}`;

export function installAimTrainer(deps: AimTrainerDeps): AimTrainer {
  if (!document.getElementById('aim-trainer-style')) {
    const style = document.createElement('style');
    style.id = 'aim-trainer-style';
    style.textContent = STYLE;
    document.head.append(style);
  }
  let choices = readChoices(deps.settings);
  const stats = new TrainerStats();
  let flood: { map: ZombieSpawnMap; origin: V3; grid: Grid } | null = null;
  let banner = '', bannerUntil = 0, hitUntil = 0;
  let loop = 0;

  const ground = (origin: V3): readonly V3[] => {
    const grid = deps.grid();
    if (!grid) return [];
    if (!flood || flood.grid !== grid || Math.hypot(flood.origin[0] - origin[0], flood.origin[1] - origin[1], flood.origin[2] - origin[2]) > 1) {
      flood = { map: new ZombieSpawnMap(grid, origin), origin: [...origin], grid };
      flood.map.advance(30);                                    // a first reach of ground at once; the rest a little each frame
    }
    return flood.map.points();
  };
  const sight = (a: V3, b: V3): boolean => { const g = deps.grid(); return !g || segmentHit(g, a, b) === null; };

  const range = new TargetRange({
    room: deps.room, sight: deps.sight ?? sight, ground: deps.ground ?? ground, ...(deps.random ? { random: deps.random } : {}),
    outfits: (side) => deps.outfits(side).length,
    onShown: (seat, tick) => stats.targetShown(seat, tick),
    onFinished: () => { finishRun('Time! '); render(); },
  });

  // ---- the panel
  const host = deps.host ?? document.querySelector('#panel-body') ?? document.body;
  const panel = document.createElement('section');
  panel.id = 'aim-trainer';
  panel.innerHTML = `<h3>Aim trainer</h3>
<p class="aim-note">A practice range in the offline test room: real SEALs and terrorists, real damage. Not part of the original game.</p>
<label>Drill <select id="aim-drill">${DRILL_ORDER.map((d) => `<option value="${d}">${DRILLS[d].name}</option>`).join('')}</select></label>
<p class="aim-blurb"></p>
<label>Targets at once <select id="aim-count">${Array.from({ length: MAX_TARGETS }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select></label>
<label>Distance <select id="aim-range">${RANGE_ORDER.map((r) => `<option value="${r}">${RANGES[r].name}</option>`).join('')}</select></label>
<label>Targets wear <select id="aim-outfit"></select></label>
<p class="aim-note aim-side"></p><button type="button" id="aim-swap"></button>
<label><input type="checkbox" id="aim-ammo"> Unlimited ammo</label>
<label><input type="checkbox" id="aim-grenades"> Unlimited grenades</label>
<label><input type="checkbox" id="aim-feedback"> Hit feedback</label>
<label><input type="checkbox" id="aim-spray-on"> Spray board and tracers</label>
<div class="aim-buttons"><button type="button" id="aim-start"></button><button type="button" id="aim-recentre">Re-centre here</button><button type="button" id="aim-reset">Reset stats</button></div>
<output id="aim-status" aria-live="polite"></output>
<div id="aim-stats"></div><div id="aim-fired"></div><div id="aim-bests"></div>`;
  host.append(panel);
  const $ = <T extends Element>(sel: string): T => panel.querySelector(sel) as T;
  const drillSel = $<HTMLSelectElement>('#aim-drill'), rangeSel = $<HTMLSelectElement>('#aim-range'), outfitSel = $<HTMLSelectElement>('#aim-outfit');
  const countSel = $<HTMLSelectElement>('#aim-count');
  const ammo = $<HTMLInputElement>('#aim-ammo'), feedback = $<HTMLInputElement>('#aim-feedback');
  const grenadesBox = $<HTMLInputElement>('#aim-grenades'), sprayBox = $<HTMLInputElement>('#aim-spray-on');
  const firedEl = $<HTMLElement>('#aim-fired');
  const startBtn = $<HTMLButtonElement>('#aim-start'), swapBtn = $<HTMLButtonElement>('#aim-swap');
  const status = $<HTMLOutputElement>('#aim-status'), statsEl = $<HTMLElement>('#aim-stats'), bestsEl = $<HTMLElement>('#aim-bests');
  const blurb = $<HTMLElement>('.aim-blurb'), sideNote = $<HTMLElement>('.aim-side');

  // ---- the overlay
  const hud = document.createElement('div');
  hud.id = 'aim-hud';
  hud.hidden = true;
  hud.innerHTML = '<div class="aim-title"></div><div class="aim-line"></div><div class="aim-hit"></div><div class="aim-banner"></div>';
  document.body.append(hud);
  const hudTitle = hud.querySelector('.aim-title') as HTMLElement, hudLine = hud.querySelector('.aim-line') as HTMLElement;
  const hudHit = hud.querySelector('.aim-hit') as HTMLElement, hudBanner = hud.querySelector('.aim-banner') as HTMLElement;

  // ---- the spray board (SPRAY_BOARD_ADAPTATION): degrees right and up of the crosshair, the string's rounds numbered
  const SVG = 'http://www.w3.org/2000/svg';
  const board = document.createElement('div');
  board.id = 'aim-spray';
  board.hidden = true;
  board.innerHTML = `<svg viewBox="-50 -50 100 100" aria-label="Spray board"></svg><div id="aim-spray-line"></div><div class="aim-spray-scale"></div>`;
  document.body.append(board);
  const boardSvg = board.querySelector('svg') as SVGSVGElement, boardLine = board.querySelector('#aim-spray-line') as HTMLElement;
  const boardScaleEl = board.querySelector('.aim-spray-scale') as HTMLElement;
  const spray = new SprayBoard();
  let tracers: PracticeTracers | null = null;
  /** Bumped by each round and verdict; the board is drawn again only when it moved. */
  let sprayVersion = 0, drawnVersion = -1;

  const fillOutfits = (): void => {
    const enemy = other(deps.playerSide());
    const labels = deps.outfits(enemy);
    const opts = [`<option value="random">Random ${SIDE_WORD[enemy].toLowerCase()}</option>`];
    labels.forEach((_, i) => opts.push(`<option value="${i}">Outfit ${i + 1}</option>`));
    outfitSel.innerHTML = opts.join('');
    labels.forEach((label, i) => { const o = outfitSel.options[i + 1]; if (o) o.textContent = `Outfit ${i + 1} (${label})`; });
    outfitSel.value = choices.outfit === 'random' || choices.outfit >= labels.length ? 'random' : String(choices.outfit);
    sideNote.textContent = `Targets are ${SIDE_WORD[enemy]}: you play as ${SIDE_ONE[deps.playerSide()]}.`;
    swapBtn.textContent = `Shoot ${SIDE_WORD[deps.playerSide()]} instead (reloads the page)`;
  };

  const syncControls = (): void => {
    drillSel.value = choices.drill; rangeSel.value = choices.range; countSel.value = String(choices.targets[choices.drill]);
    ammo.checked = choices.unlimitedAmmo; feedback.checked = choices.feedback;
    grenadesBox.checked = choices.unlimitedGrenades; sprayBox.checked = choices.spray;
    blurb.textContent = DRILLS[choices.drill].blurb;
    fillOutfits();
  };

  const table = (head: readonly string[], rows: readonly (readonly string[])[]): HTMLTableElement => {
    const t = document.createElement('table');
    const tr = t.insertRow();
    for (const h of head) { const th = document.createElement('th'); th.textContent = h; tr.append(th); }
    for (const r of rows) { const row = t.insertRow(); for (const c of r) row.insertCell().textContent = c; }
    return t;
  };

  /** The run under way, or the last one: what its numbers and its bests are counted against. */
  let run: { drill: DrillId; range: RangeId; targets: number } | null = null;
  const summaryLine = (s: Summary, deaths = 0): string =>
    `Shots ${s.shots} · Hits ${pct(s.accuracy)} · Head ${pct(s.headshotRate)} · Kills ${s.kills}${deaths ? ` · Deaths ${deaths}` : ''}`;
  /** A drill's name, and its count when not its own: "Duel (4 targets)". */
  const drillName = (drill: DrillId, targets: number): string =>
    `${DRILLS[drill].name}${targets === DRILLS[drill].targets ? '' : ` (${targets} target${targets === 1 ? '' : 's'})`}`;

  const renderPanel = (): void => {
    const s = stats.summary();
    startBtn.textContent = range.active ? 'Stop' : 'Start';   // F4 is the Training menu's (`../training/menu`)
    statsEl.replaceChildren();
    if (s.shots) {
      const head = document.createElement('p');
      head.className = 'aim-note';
      head.textContent = `This run: ${summaryLine(s, range.deaths())} · First hit ${secs(s.avgFirstHitS)} · Kill ${secs(s.avgKillS)}${s.avgKillMetres === null ? '' : ` · Kill distance ${Math.round(s.avgKillMetres)} m`}`;
      statsEl.append(head, table(['Gun', 'Shots', 'Hits', 'Head', 'Kills'], stats.byWeapon().map((w) => [w.weapon, String(w.shots), pct(w.accuracy), String(w.headshots), String(w.kills)])));
    }
    const g = grenades.summary();
    if (g.detonations) {
      const line = document.createElement('p');
      line.className = 'aim-note';
      line.textContent = grenadeLine(g);
      statsEl.append(line);
    }
    const k = spray.buckets(), fired = BUCKET_ORDER.filter((b) => k[b].shots > 0);
    firedEl.replaceChildren();
    if (fired.length) {
      const head = document.createElement('p');
      head.className = 'aim-note';
      head.textContent = 'Hits by how you fired (spray board):';
      firedEl.append(head, table(['', 'Shots', 'Hits'], fired.map((b) => [BUCKET_NAMES[b], String(k[b].shots), pct(k[b].hits / k[b].shots)])));
    }
    const shown = choices.targets[choices.drill];
    const bests = readBests(deps.settings), prefix = `${drillKey(choices.drill, shown)}/${choices.range}/`;
    const rows = Object.entries(bests).filter(([k]) => k.startsWith(prefix)).map(([k, b]) => [
      k.slice(prefix.length), pct(b.accuracy), pct(b.headshotRate), String(b.kills), secs(b.avgFirstHitS), secs(b.avgKillS),
    ]);
    bestsEl.replaceChildren();
    if (rows.length) {
      const head = document.createElement('p');
      head.className = 'aim-note';
      head.textContent = `Your bests: ${drillName(choices.drill, shown)}, ${RANGES[choices.range].name}`;
      bestsEl.append(head, table(['Gun', 'Hits', 'Head', 'Kills', 'First hit', 'Kill'], rows));
    }
  };

  const say = (text: string): void => { if (status.textContent !== text) status.textContent = text; };

  const grenades = new GrenadeTally();
  const grenadeLine = (g: GrenadeSummary): string =>
    `Grenades: ${g.detonations} went off on targets · ${takeLine({ targets: g.targetsHit, damage: g.damage, kills: g.kills })} · most in one ${g.mostInOne}`;

  const svg = (tag: string, attrs: Record<string, string | number>, cls?: string): SVGElement => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    if (cls) el.setAttribute('class', cls);
    return el;
  };
  const rgb = (n: number): string => `rgb(${tracerColour(n).map((c) => Math.round(c * 255)).join(',')})`;
  const drawBoard = (): void => {
    const cur = spray.current();
    board.hidden = !(range.active && choices.spray && cur);
    if (board.hidden || sprayVersion === drawnVersion || !cur) return;
    drawnVersion = sprayVersion;
    const prev: SprayString | null = spray.previous();
    const scale = boardScale([...cur.dots, ...(prev?.dots ?? [])]);
    const at = (x: number, y: number): [number, number] => [(x / scale) * 45, (-y / scale) * 45];
    const parts: SVGElement[] = [
      svg('circle', { cx: 0, cy: 0, r: 22.5, fill: 'none', stroke: '#ffffff33', 'stroke-width': 0.4 }),
      svg('circle', { cx: 0, cy: 0, r: 45, fill: 'none', stroke: '#ffffff22', 'stroke-width': 0.4 }),
      svg('line', { x1: -48, y1: 0, x2: 48, y2: 0, stroke: '#ffffff44', 'stroke-width': 0.4 }),
      svg('line', { x1: 0, y1: -48, x2: 0, y2: 48, stroke: '#ffffff44', 'stroke-width': 0.4 }),
    ];
    for (const d of prev?.dots ?? []) {
      const [x, y] = at(d.x, d.y);
      parts.push(svg('circle', { cx: x, cy: y, r: 1.4, fill: '#ffffff55' }, 'aim-prev'));
    }
    for (const d of cur.dots) {
      const [x, y] = at(d.x, d.y), c = rgb(d.n);
      // A hit filled, a miss a ring, a round still awaiting the room's word half filled; one fired before the crosshair settled dashed.
      parts.push(svg('circle', {
        cx: x, cy: y, r: 2.6, fill: d.hit === true ? c : d.hit === null ? `${c.replace('rgb', 'rgba').replace(')', ',0.45)')}` : 'none',
        stroke: c, 'stroke-width': 0.8, ...(d.settled === false ? { 'stroke-dasharray': '1.2 0.8' } : {}),
      }, d.hit === true ? 'aim-dot hit' : 'aim-dot'));
      const n = svg('text', { x, y: y - 4.2 }, 'aim-n');
      n.textContent = String(d.n);
      parts.push(n);
    }
    boardSvg.replaceChildren(...parts);
    boardLine.textContent = spray.line();
    boardScaleEl.textContent = `${cur.weapon} · edge ${scale}° · inner ring ${scale / 2}° · grey: the string before`;
  };

  const render = (): void => {
    const now = performance.now() / 1000;
    const room = deps.room();
    const shown = run ?? { drill: choices.drill, range: choices.range, targets: choices.targets[choices.drill] };
    const why = range.status();
    if (range.active) say(deps.inMatch() ? AIM_TRAINER_IN_MATCH : !room ? AIM_TRAINER_NO_ROOM : why ?? `Running: ${drillName(shown.drill, shown.targets)}, ${RANGES[shown.range].name}.`);
    hud.hidden = !range.active && now > bannerUntil;
    hudTitle.textContent = `AIM TRAINER · ${drillName(shown.drill, shown.targets).toUpperCase()} · ${RANGES[shown.range].name.toUpperCase()}`;
    const left = range.timeLeft();
    const s = stats.summary();
    hudLine.textContent = `${summaryLine(s, range.deaths())}${left === null ? '' : ` · ${Math.ceil(left)} s`}`;
    hudHit.classList.toggle('on', now < hitUntil);
    hudBanner.textContent = now < bannerUntil ? banner : range.active && why ? why : '';
    drawBoard();
    renderPanel();
  };

  // ---- the room's events
  let subscribed: ReturnType<AimTrainerDeps['events']> = null;
  let unsubscribe: (() => void) | null = null;
  const weaponName = (id: number): string =>
    deps.room()?.player(TRAINEE_SEAT)?.records.find((r) => r.id === id)?.name ?? deps.itemName?.(id) ?? throwableOf(null, id)?.name ?? `#${id}`;
  const blastListeners = new Set<(o: BlastOutcome) => void>();
  const onEvent = (ev: ServerEvent): void => {
    if (ev.type !== 'combat' || !range.active) return;
    const b = blastOutcomeOf(ev, TRAINEE_SEAT, weaponName, isTargetSeat);
    if (b) {
      const take = grenades.blast(b);
      for (const l of blastListeners) l(b);
      if (choices.feedback) {
        hudHit.textContent = `${take.weapon}: ${takeLine(take)}`;
        hudHit.classList.toggle('miss', false);
        hudHit.classList.toggle('head', false);
        hitUntil = performance.now() / 1000 + FEEDBACK_SECONDS;
      }
      wake();
      render();
      return;
    }
    if (ev.request === 'fire' && ev.attacker?.id === TRAINEE_SEAT && choices.spray) {
      // SPRAY_BOARD_ADAPTATION: the room's word on the round, joined to its dot; a refused round never counts.
      if (ev.status === 'rejected') spray.drop(ev.seq);
      else spray.verdict({ seq: ev.seq, hit: ev.status === 'applied' && ev.target !== null && isTargetSeat(ev.target.id) });
      sprayVersion++;
    }
    const o = outcomeOf(ev, TRAINEE_SEAT, weaponName, isTargetSeat);
    if (!o) { render(); return; }
    stats.shot(o);
    if (choices.feedback) {
      hudHit.textContent = hitLine(o);
      hudHit.classList.toggle('miss', !o.hit);
      hudHit.classList.toggle('head', o.hit && o.part === 0);
      hitUntil = performance.now() / 1000 + FEEDBACK_SECONDS;
    }
    render();
  };
  let gun: ReturnType<NonNullable<AimTrainerDeps['fire']>> = null;
  let ungun: (() => void) | null = null;
  const onRound = (e: FireEvent): void => {
    if (e.type !== 'round' || !range.active || !choices.spray) return;
    const d = spray.round({
      time: performance.now() / 1000, weapon: e.weapon.name, eye: e.eye, aim: e.aim, from: e.from, to: e.to, seq: e.seq,
      aimState: deps.aimState?.() ?? null,
    });
    sprayVersion++;
    const sc = deps.scene?.() ?? null;
    if (sc) {
      tracers ??= new PracticeTracers();
      if ((tracers.object.parent as unknown) !== sc) sc.add(tracers.object);
      tracers.add(e.from, e.to, d?.n ?? 1);
    }
    drawBoard();                                               // the panel's numbers wait for the room's verdict (`onEvent`)
    wake();
  };
  const follow = (): void => {
    const client = deps.events();
    if (client !== subscribed) {
      unsubscribe?.();
      subscribed = client;
      unsubscribe = client ? client.on(onEvent) : null;
    }
    // SPRAY_BOARD_ADAPTATION: the gun is read only while a run is on with the board chosen.
    const g = range.active && choices.spray ? deps.fire?.() ?? null : null;
    if (g !== gun) {
      ungun?.();
      gun = g;
      ungun = g ? g.subscribe(onRound) : null;
    }
  };

  let lastFrame = 0;
  const frame = (): void => {
    loop = 0;
    const now = performance.now() / 1000;
    tracers?.frame(lastFrame ? Math.min(now - lastFrame, 0.25) : 0);
    lastFrame = now;
    follow();
    if (flood && !flood.map.stats().complete) flood.map.advance(3);
    render();
    if (range.active || now < Math.max(bannerUntil, hitUntil)) loop = requestAnimationFrame(frame);
    else lastFrame = 0;
  };
  const wake = (): void => { if (!loop) loop = requestAnimationFrame(frame); };

  /** Bests from the run just ended, and a line saying what improved. */
  const finishRun = (prefix = ''): void => {
    const s = stats.summary(), g = grenades.summary();
    if (!run) return;
    if (!s.shots) {
      if (!g.detonations) return;
      banner = `${prefix}${grenadeLine(g)}`;                  // grenades alone: their line, no bests (those are the guns')
      bannerUntil = performance.now() / 1000 + 6;
      wake();
      return;
    }
    const weapon = mainWeapon(stats.byWeapon());
    if (!weapon) return;
    const bests = readBests(deps.settings), key = bestKey(run.drill, run.range, weapon, run.targets);
    const { best, improved } = mergeBest(bests[key], s);
    bests[key] = best;
    writeBests(deps.settings, bests);
    const names: Record<string, string> = { accuracy: 'accuracy', headshots: 'headshot rate', kills: 'kills', firstHit: 'first-hit time', kill: 'kill time' };
    banner = `${prefix}${summaryLine(s, range.deaths())}${improved.length ? ` · New best ${improved.map((i) => names[i]).join(', ')}` : ''}${g.detonations ? ` · ${grenadeLine(g)}` : ''}`;
    bannerUntil = performance.now() / 1000 + 6;
    wake();
  };

  const start = (patch: Partial<TrainerChoices> = {}): true | string => {
    if (deps.inMatch()) { say(AIM_TRAINER_IN_MATCH); return AIM_TRAINER_IN_MATCH; }
    if (Object.keys(patch).length) { choices = { ...choices, ...patch }; writeChoices(deps.settings, choices); syncControls(); }
    deps.yieldOthers?.();
    if (range.active) finishRun();
    stats.reset();
    grenades.reset();
    spray.reset();
    sprayVersion++;
    tracers?.clear();
    run = { drill: choices.drill, range: choices.range, targets: choices.targets[choices.drill] };
    range.start({ ...run, outfit: choices.outfit, unlimitedAmmo: choices.unlimitedAmmo, unlimitedGrenades: choices.unlimitedGrenades });
    banner = ''; bannerUntil = 0;
    follow();
    wake();
    render();
    return true;
  };
  const stop = (): void => {
    if (!range.active) return;
    range.stop();
    finishRun();
    tracers?.clear();
    follow();
    say('Stopped.');
    render();
  };

  const choose = (patch: Partial<TrainerChoices>): void => {
    choices = { ...choices, ...patch };
    writeChoices(deps.settings, choices);
    syncControls();
    // A new setting is a new run; the hit line and the board only change what is shown.
    const shownOnly = Object.keys(patch).every((k) => k === 'feedback' || k === 'spray');
    if (range.active && !shownOnly) start();
    else { if ('spray' in patch && !choices.spray) tracers?.clear(); follow(); render(); }
  };
  drillSel.addEventListener('change', () => choose({ drill: drillSel.value as DrillId }));
  rangeSel.addEventListener('change', () => choose({ range: rangeSel.value as RangeId }));
  countSel.addEventListener('change', () => choose({ targets: { ...choices.targets, [choices.drill]: Number(countSel.value) } }));
  outfitSel.addEventListener('change', () => choose({ outfit: outfitSel.value === 'random' ? 'random' : Number(outfitSel.value) }));
  ammo.addEventListener('change', () => choose({ unlimitedAmmo: ammo.checked }));
  feedback.addEventListener('change', () => choose({ feedback: feedback.checked }));
  grenadesBox.addEventListener('change', () => choose({ unlimitedGrenades: grenadesBox.checked }));
  sprayBox.addEventListener('change', () => choose({ spray: sprayBox.checked }));
  startBtn.addEventListener('click', () => { if (range.active) stop(); else start(); });
  $<HTMLButtonElement>('#aim-recentre').addEventListener('click', () => { range.recentre(); render(); });
  $<HTMLButtonElement>('#aim-reset').addEventListener('click', () => {
    stats.reset(); grenades.reset(); spray.reset(); sprayVersion++; tracers?.clear(); render();
  });
  swapBtn.addEventListener('click', () => { stop(); deps.switchSide(other(deps.playerSide())); });

  const trainer: AimTrainer = {
    range,
    roomOptions: () => ({
      combatReport: true, beforeStep: () => range.step(), beforeRoundStart: () => range.beforeRound(),
      trainerKeepsRound: () => range.active,                   // AIM_TRAINER_RESPAWN_ADAPTATION: a run's death is the trainer's
    }),
    start, stop,
    toggle: () => { if (range.active) stop(); else start(); },
    onBlast: (l) => { blastListeners.add(l); return () => { blastListeners.delete(l); }; },
    reset: () => { if (range.active) { range.stop(); finishRun(); } tracers?.clear(); follow(); flood = null; syncControls(); render(); },
  };
  syncControls();
  render();
  return trainer;
}
