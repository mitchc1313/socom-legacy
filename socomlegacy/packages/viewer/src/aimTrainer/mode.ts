/**
 * The test room's aim trainer: its panel, its overlay and its key (`./drills` `AIM_TRAINER_ADAPTATION`, a browser
 * addition with no original, product track; a test-room mode as the zombies are, `../zombies/mode`).
 *
 * Where it runs: the test room's own offline match, the room the page runs in itself (`../net/loopback`), and nowhere
 * else -- never an online room, a lobby or a replay (`inMatch` refuses a start; `../main` mounts none of it in a replay
 * frame). That room is made with the trainer's hooks (`roomOptions`): its step and round start drive the targets
 * (`./range`), and its combat report (the playtest instrument, `RoomOptions.combatReport`, which changes nothing the
 * room does) is what the numbers and the hit feedback read (`./stats`, `./feedback`). The game's own HUD is not touched:
 * the overlay is the trainer's own, shown only while it runs.
 */
import { segmentHit, type Grid } from '@s2u/scene';
import type { Room } from '../../../match/src/room';
import type { LoopbackOptions } from '../net/loopback';
import type { ServerEvent, Team } from '../net/protocol';
import { ZombieSpawnMap } from '../zombies/spawns';
import { AIM_TRAINER_ADAPTATION, DRILL_ORDER, DRILLS, MAX_TARGETS, RANGE_ORDER, RANGES, type DrillId, type RangeId, type V3 } from './drills';
import { FEEDBACK_SECONDS, hitLine } from './feedback';
import { isTargetSeat, TargetRange, TRAINEE_SEAT, type RangeSettings } from './range';
import { bestKey, drillKey, mergeBest, outcomeOf, readBests, TrainerStats, writeBests, type Summary } from './stats';

export { AIM_TRAINER_ADAPTATION };

/** Starts and stops the trainer. F2 is the developer panel, F6/F7 the zombies, F8 the playtest mark, F9 the overlay, F10 the press-frame chord. */
export const AIM_TRAINER_KEY = 'F4';
/** Where the trainer's choices are kept (the page's settings, `../pageStore`), so a side switch's reload keeps them. */
export const AIM_TRAINER_SETTINGS_KEY = 's2u.aimTrainer.settings';
export const AIM_TRAINER_IN_MATCH = 'The aim trainer runs in the offline test room only. Leave the match first.';
export const AIM_TRAINER_NO_ROOM = 'Press Play to start the offline match, then start the trainer.';

/** The panel's choices: a run's settings, the hit line, and a target count for each drill (its own, until changed). */
export interface TrainerChoices extends Omit<RangeSettings, 'targets'> {
  feedback: boolean;
  targets: Readonly<Record<DrillId, number>>;
}
const drillCounts = (pick: (d: DrillId) => number): Record<DrillId, number> =>
  Object.fromEntries(DRILL_ORDER.map((d) => [d, pick(d)])) as Record<DrillId, number>;
export const DEFAULT_CHOICES: Readonly<TrainerChoices> = {
  drill: 'static', range: 'medium', outfit: 'random', unlimitedAmmo: false, feedback: true, targets: drillCounts((d) => DRILLS[d].targets),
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
    feedback: typeof raw.feedback === 'boolean' ? raw.feedback : DEFAULT_CHOICES.feedback,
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
  /** Standing points, sight and draws in place of the flood's, the hull's and `Math.random` (the tests' flat, seeded ground). */
  ground?: (origin: V3) => readonly V3[];
  sight?: (from: V3, to: V3) => boolean;
  random?: () => number;
}

export interface AimTrainer {
  readonly range: TargetRange;
  /** The options the page's offline room is made with: the trainer's hooks and the combat report. */
  roomOptions(): Pick<LoopbackOptions, 'combatReport' | 'beforeStep' | 'beforeRoundStart' | 'trainerKeepsRound'>;
  start(): void;
  stop(): void;
  toggle(): void;
  /** A map load or a room torn down: the run ends, its numbers kept as a finished run. */
  reset(): void;
}

let bound: AimTrainer | null = null;
let keyBound = false;

function onKey(e: KeyboardEvent): void {
  if (e.code !== AIM_TRAINER_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
  e.preventDefault();
  bound?.toggle();
}

const STYLE = `#aim-hud{pointer-events:none;position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:24;color:#eee;
text-shadow:0 2px 4px #000;font:13px/1.4 system-ui;text-align:center;min-width:320px}#aim-hud[hidden]{display:none}
#aim-hud .aim-title{letter-spacing:.14em;font-size:11px;color:#cfc6b0}#aim-hud .aim-line{font-size:16px;font-variant-numeric:tabular-nums}
#aim-hud .aim-hit{margin-top:6px;font-size:18px;font-weight:600;color:#f3d27a;opacity:0;transition:opacity .25s}#aim-hud .aim-hit.on{opacity:1}
#aim-hud .aim-hit.miss{color:#bbb}#aim-hud .aim-hit.head{color:#ff8a65}#aim-hud .aim-banner{margin-top:8px;font-size:15px;color:#9fe0a8}
#aim-trainer{border-top:1px solid #ffffff22;margin-top:8px;padding-top:6px}#aim-trainer h3{margin:4px 0}#aim-trainer label{display:block;margin:4px 0}
#aim-trainer .aim-note,#aim-trainer .aim-blurb{font-size:11px;opacity:.8;margin:2px 0}#aim-trainer table{font-size:11px;border-collapse:collapse;margin-top:4px}
#aim-trainer td,#aim-trainer th{padding:1px 6px 1px 0;text-align:left}#aim-trainer .aim-buttons{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}`;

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
<label><input type="checkbox" id="aim-feedback"> Hit feedback</label>
<div class="aim-buttons"><button type="button" id="aim-start"></button><button type="button" id="aim-recentre">Re-centre here</button><button type="button" id="aim-reset">Reset stats</button></div>
<output id="aim-status" aria-live="polite"></output>
<div id="aim-stats"></div><div id="aim-bests"></div>`;
  host.append(panel);
  const $ = <T extends Element>(sel: string): T => panel.querySelector(sel) as T;
  const drillSel = $<HTMLSelectElement>('#aim-drill'), rangeSel = $<HTMLSelectElement>('#aim-range'), outfitSel = $<HTMLSelectElement>('#aim-outfit');
  const countSel = $<HTMLSelectElement>('#aim-count');
  const ammo = $<HTMLInputElement>('#aim-ammo'), feedback = $<HTMLInputElement>('#aim-feedback');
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
    startBtn.textContent = range.active ? `Stop (${AIM_TRAINER_KEY})` : `Start (${AIM_TRAINER_KEY})`;
    statsEl.replaceChildren();
    if (s.shots) {
      const head = document.createElement('p');
      head.className = 'aim-note';
      head.textContent = `This run: ${summaryLine(s, range.deaths())} · First hit ${secs(s.avgFirstHitS)} · Kill ${secs(s.avgKillS)}${s.avgKillMetres === null ? '' : ` · Kill distance ${Math.round(s.avgKillMetres)} m`}`;
      statsEl.append(head, table(['Gun', 'Shots', 'Hits', 'Head', 'Kills'], stats.byWeapon().map((w) => [w.weapon, String(w.shots), pct(w.accuracy), String(w.headshots), String(w.kills)])));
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
    renderPanel();
  };

  // ---- the room's events
  let subscribed: ReturnType<AimTrainerDeps['events']> = null;
  let unsubscribe: (() => void) | null = null;
  const weaponName = (id: number): string => deps.room()?.player(TRAINEE_SEAT)?.records.find((r) => r.id === id)?.name ?? `#${id}`;
  const onEvent = (ev: ServerEvent): void => {
    if (ev.type !== 'combat' || !range.active) return;
    const o = outcomeOf(ev, TRAINEE_SEAT, weaponName, isTargetSeat);
    if (!o) return;
    stats.shot(o);
    if (choices.feedback) {
      hudHit.textContent = hitLine(o);
      hudHit.classList.toggle('miss', !o.hit);
      hudHit.classList.toggle('head', o.hit && o.part === 0);
      hitUntil = performance.now() / 1000 + FEEDBACK_SECONDS;
    }
  };
  const follow = (): void => {
    const client = deps.events();
    if (client === subscribed) return;
    unsubscribe?.();
    subscribed = client;
    unsubscribe = client ? client.on(onEvent) : null;
  };

  const frame = (): void => {
    loop = 0;
    follow();
    if (flood && !flood.map.stats().complete) flood.map.advance(3);
    render();
    if (range.active || performance.now() / 1000 < Math.max(bannerUntil, hitUntil)) loop = requestAnimationFrame(frame);
  };
  const wake = (): void => { if (!loop) loop = requestAnimationFrame(frame); };

  /** Bests from the run just ended, and a line saying what improved. */
  const finishRun = (prefix = ''): void => {
    const s = stats.summary();
    if (!s.shots || !run) return;
    const weapon = mainWeapon(stats.byWeapon());
    if (!weapon) return;
    const bests = readBests(deps.settings), key = bestKey(run.drill, run.range, weapon, run.targets);
    const { best, improved } = mergeBest(bests[key], s);
    bests[key] = best;
    writeBests(deps.settings, bests);
    const names: Record<string, string> = { accuracy: 'accuracy', headshots: 'headshot rate', kills: 'kills', firstHit: 'first-hit time', kill: 'kill time' };
    banner = `${prefix}${summaryLine(s, range.deaths())}${improved.length ? ` · New best ${improved.map((i) => names[i]).join(', ')}` : ''}`;
    bannerUntil = performance.now() / 1000 + 6;
    wake();
  };

  const start = (): void => {
    if (deps.inMatch()) { say(AIM_TRAINER_IN_MATCH); return; }
    if (range.active) finishRun();
    stats.reset();
    run = { drill: choices.drill, range: choices.range, targets: choices.targets[choices.drill] };
    range.start({ ...run, outfit: choices.outfit, unlimitedAmmo: choices.unlimitedAmmo });
    banner = ''; bannerUntil = 0;
    follow();
    wake();
    render();
  };
  const stop = (): void => {
    if (!range.active) return;
    range.stop();
    finishRun();
    say('Stopped.');
    render();
  };

  const choose = (patch: Partial<TrainerChoices>): void => {
    choices = { ...choices, ...patch };
    writeChoices(deps.settings, choices);
    syncControls();
    if (range.active && !('feedback' in patch && Object.keys(patch).length === 1)) start();   // a new setting is a new run
    else render();
  };
  drillSel.addEventListener('change', () => choose({ drill: drillSel.value as DrillId }));
  rangeSel.addEventListener('change', () => choose({ range: rangeSel.value as RangeId }));
  countSel.addEventListener('change', () => choose({ targets: { ...choices.targets, [choices.drill]: Number(countSel.value) } }));
  outfitSel.addEventListener('change', () => choose({ outfit: outfitSel.value === 'random' ? 'random' : Number(outfitSel.value) }));
  ammo.addEventListener('change', () => choose({ unlimitedAmmo: ammo.checked }));
  feedback.addEventListener('change', () => choose({ feedback: feedback.checked }));
  startBtn.addEventListener('click', () => (range.active ? stop() : start()));
  $<HTMLButtonElement>('#aim-recentre').addEventListener('click', () => { range.recentre(); render(); });
  $<HTMLButtonElement>('#aim-reset').addEventListener('click', () => { stats.reset(); render(); });
  swapBtn.addEventListener('click', () => { stop(); deps.switchSide(other(deps.playerSide())); });

  const trainer: AimTrainer = {
    range,
    roomOptions: () => ({
      combatReport: true, beforeStep: () => range.step(), beforeRoundStart: () => range.beforeRound(),
      trainerKeepsRound: () => range.active,                   // AIM_TRAINER_RESPAWN_ADAPTATION: a run's death is the trainer's
    }),
    start, stop,
    toggle: () => (range.active ? stop() : start()),
    reset: () => { if (range.active) { range.stop(); finishRun(); } flood = null; syncControls(); render(); },
  };
  bound = trainer;
  if (!keyBound) { keyBound = true; globalThis.addEventListener('keydown', onKey); }
  syncControls();
  render();
  return trainer;
}
