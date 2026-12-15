/**
 * The test room's Training menu (TRAINING_ADAPTATION, a browser addition with no original; product track): one way into
 * the room's practice modes -- the target range (`../aimTrainer`), grenade practice (`../grenadePractice`), the two
 * together, the zombies (`../zombies`) -- and one mode at a time. F4 on a keyboard; on a pad, Select held and Start
 * pressed (the START menu never sees that Start); on a touch screen, a button of its own; and the side panel's button.
 *
 * While it is open it is a screen over the game: the keys it reads reach nothing else, and `../main`'s `padFrame` counts
 * it as a menu (the walker, the camera and the START menu take no button). It changes nothing a mode does: each mode
 * starts and stops through its own call, as its own panel does.
 */

export const TRAINING_ADAPTATION =
  'A browser addition with no original: one Training menu (F4; Select held then Start on a pad; a touch button) for the ' +
  'test room\'s practice modes, one at a time.';

/** Opens and closes the menu. F2 is the developer panel, F6/F7 the zombies, F8 the playtest mark, F9 the overlay, F10 the press-frame chord. */
export const TRAINING_KEY = 'F4';

export interface TrainingMode {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  active(): boolean;
  /** Why it cannot start here, or null: shown on its row, and choosing it starts nothing. */
  unavailable?(): string | null;
  /** Start it (the menu has stopped the others): true, or why not; a start that loads first answers later. */
  start(): true | string | Promise<true | string>;
  stop(): void;
}

export type TrainingRow = { kind: 'mode'; mode: TrainingMode } | { kind: 'stop' } | { kind: 'close' };

/** The menu without the page: its rows, its cursor, what choosing a row does. */
export class TrainingMenuModel {
  private open_ = false;
  private at = 0;
  private note_ = '';

  constructor(readonly modes: readonly TrainingMode[], private readonly changed: () => void = () => {}) {}

  rows(): TrainingRow[] {
    return [...this.modes.map((mode) => ({ kind: 'mode' as const, mode })), { kind: 'stop' }, { kind: 'close' }];
  }

  isOpen(): boolean { return this.open_; }
  note(): string { return this.note_; }
  selected(): number { return this.at; }
  anyActive(): boolean { return this.modes.some((m) => m.active()); }

  open(): void {
    this.open_ = true;
    if (!this.usable(this.at)) this.at = 0;
    this.changed();
  }
  close(): void { this.open_ = false; this.changed(); }
  toggle(): void { if (this.open_) this.close(); else this.open(); }

  select(i: number): void {
    if (i >= 0 && i < this.rows().length) { this.at = i; this.changed(); }
  }

  /** The cursor a row on, wrapping; Stop training is passed over while nothing runs. */
  move(delta: number): void {
    const n = this.rows().length;
    let i = this.at;
    for (let k = 0; k < n; k++) {
      i = (i + Math.sign(delta) + n) % n;
      if (this.usable(i)) break;
    }
    this.at = i;
    this.changed();
  }

  /** Every running mode stopped, but `keep`. */
  stopAll(keep?: TrainingMode): void {
    for (const m of this.modes) if (m !== keep && m.active()) m.stop();
  }

  /**
   * A row chosen: a mode not running starts (the one running stopped first) and the menu closes; a running mode stops;
   * Stop training stops whatever runs; Close closes. A refusal keeps the menu open with its reason; a start that answers
   * later closes the menu at once and opens it again with the reason if it refuses.
   */
  async choose(i = this.at): Promise<void> {
    const row = this.rows()[i];
    if (!row) return;
    this.at = i;
    if (row.kind === 'close') { this.close(); return; }
    if (row.kind === 'stop') {
      const any = this.anyActive();
      this.stopAll();
      this.note_ = any ? 'Training stopped.' : '';
      this.close();
      return;
    }
    const m = row.mode;
    if (m.active()) { m.stop(); this.note_ = `${m.name} stopped.`; this.close(); return; }
    const why = m.unavailable?.() ?? null;
    if (why) { this.note_ = why; this.changed(); return; }
    this.stopAll(m);
    const r = m.start();
    if (r === true) { this.note_ = ''; this.close(); return; }
    if (typeof r === 'string') { this.note_ = r; this.changed(); return; }
    this.note_ = `Starting ${m.name}...`;
    this.close();
    const v = await r;
    if (v === true) { this.note_ = ''; this.changed(); return; }
    this.note_ = v;
    this.open();
  }

  private usable(i: number): boolean {
    const r = this.rows()[i];
    return r !== undefined && (r.kind !== 'stop' || this.anyActive());
  }
}

export interface TrainingMenuDeps {
  modes: readonly TrainingMode[];
  /** Where the panel's button goes (the test room's side panel). */
  host?: Element | null;
  /** A touch screen (`../touch` `touchDevice`): a button of its own on the screen. */
  touch?: () => boolean;
}

export interface TrainingMenu {
  readonly model: TrainingMenuModel;
  isOpen(): boolean;
  open(): void;
  close(): void;
  toggle(): void;
  /**
   * The pad's buttons down this frame (`../padButtons` names): Select held and Start pressed opens the menu; open, the
   * d-pad moves, Cross chooses, Circle, Triangle or Start closes. True while the menu has the pad (open, or a button it
   * took still held): the page then holds the game's input and gives the START menu no button.
   */
  pad(down: ReadonlySet<string>): boolean;
  dispose(): void;
}

const UP_KEYS = new Set(['ArrowUp', 'KeyW']);
const DOWN_KEYS = new Set(['ArrowDown', 'KeyS']);
const CHOOSE_KEYS = new Set(['Enter', 'NumpadEnter', 'Space']);
const CLOSE_KEYS = new Set(['Escape', 'Backspace']);

const typing = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

const STYLE = `#training-menu{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:#0009;
font:14px/1.4 system-ui;color:#eee}#training-menu[hidden]{display:none}#training-menu .training-box{width:min(440px,92vw);background:#16181c;
border:1px solid #ffffff2a;border-radius:8px;padding:14px 16px;box-shadow:0 8px 32px #000a}#training-menu h2{margin:0;font-size:15px;
letter-spacing:.16em}#training-menu .training-sub,#training-menu .training-hint{font-size:11px;opacity:.7;margin:2px 0 8px}
#training-menu .training-row{display:block;width:100%;text-align:left;background:#ffffff0a;color:inherit;border:1px solid transparent;
border-radius:6px;padding:7px 10px;margin:4px 0;font:inherit;cursor:pointer}#training-menu .training-row.sel{border-color:#f3d27a;background:#f3d27a1a}
#training-menu .training-row.off{opacity:.55}#training-menu .training-name{font-weight:600}#training-menu .training-state{float:right;
font-size:11px;color:#9fe0a8}#training-menu .training-blurb{display:block;font-size:11px;opacity:.75}#training-menu .training-note{display:block;
min-height:1.2em;color:#f3d27a;font-size:12px;margin-top:6px}#training-touch{position:fixed;top:10px;left:50%;transform:translateX(-50%);
z-index:30;padding:6px 12px;border-radius:14px;border:1px solid #ffffff44;background:#0008;color:#eee;font:12px system-ui}`;

export function installTrainingMenu(deps: TrainingMenuDeps): TrainingMenu {
  if (!document.getElementById('training-style')) {
    const style = document.createElement('style');
    style.id = 'training-style';
    style.textContent = STYLE;
    document.head.append(style);
  }
  const model = new TrainingMenuModel(deps.modes, () => render());

  // ---- the side panel's way in
  const host = deps.host ?? document.querySelector('#panel-body') ?? document.body;
  const panel = document.createElement('div');
  panel.id = 'training';
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.id = 'training-open';
  openBtn.textContent = `Training (${TRAINING_KEY})`;
  const status = document.createElement('output');
  status.id = 'training-status';
  status.setAttribute('aria-live', 'polite');
  panel.append(openBtn, ' ', status);
  host.prepend(panel);

  // ---- the menu
  const overlay = document.createElement('div');
  overlay.id = 'training-menu';
  overlay.hidden = true;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Training');
  overlay.innerHTML = `<div class="training-box"><h2>TRAINING</h2>
<p class="training-sub">Practice in the offline test room. Not part of the original game.</p>
<div class="training-rows"></div><output class="training-note" aria-live="polite"></output>
<p class="training-hint">Arrows or W/S, then Enter · Esc closes · Pad: hold Select, press Start; d-pad, Cross, Circle closes</p></div>`;
  document.body.append(overlay);
  const rowsEl = overlay.querySelector('.training-rows') as HTMLElement, noteEl = overlay.querySelector('.training-note') as HTMLElement;
  overlay.addEventListener('click', (e) => { if (e.target === overlay) model.close(); });

  const touchBtn = deps.touch?.() ? document.createElement('button') : null;
  if (touchBtn) {
    touchBtn.type = 'button';
    touchBtn.id = 'training-touch';
    touchBtn.textContent = 'Training';
    touchBtn.addEventListener('click', () => open());
    document.body.append(touchBtn);
  }

  function render(): void {
    overlay.hidden = !model.isOpen();
    const running = deps.modes.find((m) => m.active());
    status.textContent = model.note() || (running ? `${running.name} running` : '');
    noteEl.textContent = model.note();
    if (overlay.hidden) return;
    rowsEl.replaceChildren(...model.rows().map((r, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'training-row';
      const name = document.createElement('span');
      name.className = 'training-name';
      const state = document.createElement('span');
      state.className = 'training-state';
      const blurb = document.createElement('span');
      blurb.className = 'training-blurb';
      if (r.kind === 'mode') {
        const on = r.mode.active(), why = on ? null : r.mode.unavailable?.() ?? null;
        name.textContent = r.mode.name;
        blurb.textContent = why ?? r.mode.blurb;
        state.textContent = on ? 'Running · choose to stop' : '';
        b.classList.toggle('on', on);
        b.classList.toggle('off', why !== null);
      } else if (r.kind === 'stop') {
        name.textContent = 'Stop training';
        blurb.textContent = 'Back to the test room as it was.';
        b.classList.toggle('off', !model.anyActive());
      } else {
        name.textContent = 'Close';
      }
      b.classList.toggle('sel', i === model.selected());
      b.append(state, name, blurb);
      b.addEventListener('click', () => { void model.choose(i); });
      return b;
    }));
  }

  const open = (): void => {
    document.exitPointerLock?.();                      // the mouse let go, for the menu's rows
    model.open();
  };
  const toggle = (): void => { if (model.isOpen()) model.close(); else open(); };

  const onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    if (e.code === TRAINING_KEY) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) toggle();
      return;
    }
    if (!model.isOpen() || /^F\d+$/.test(e.code)) return;   // the browser's and the page's other function keys pass
    e.stopImmediatePropagation();                            // open, the game hears no key
    const up = UP_KEYS.has(e.code), down = DOWN_KEYS.has(e.code), choose = CHOOSE_KEYS.has(e.code), close = CLOSE_KEYS.has(e.code);
    if (!up && !down && !choose && !close) return;
    e.preventDefault();
    if (up) model.move(-1);
    else if (down) model.move(1);
    else if (choose && !e.repeat) void model.choose();
    else if (close) model.close();
  };
  // The capture phase on the window: before any of the page's own key listeners.
  window.addEventListener('keydown', onKey, true);
  openBtn.addEventListener('click', () => open());

  let was: ReadonlySet<string> = new Set();
  const held = new Set<string>();
  const pad = (down: ReadonlySet<string>): boolean => {
    const pressed = (b: string): boolean => down.has(b) && !was.has(b);
    const take = (): void => { for (const b of down) held.add(b); };
    if (!model.isOpen()) {
      if (down.has('Select') && pressed('Start')) { take(); open(); }
    } else {
      if (pressed('Up')) model.move(-1);
      else if (pressed('Down')) model.move(1);
      if (pressed('Cross')) { take(); void model.choose(); }
      else if (pressed('Circle') || pressed('Triangle') || pressed('Start')) { take(); model.close(); }
    }
    for (const b of [...held]) if (!down.has(b)) held.delete(b);   // a button the menu took is its until let go
    was = new Set(down);
    return model.isOpen() || held.size > 0;
  };

  render();
  return {
    model, isOpen: () => model.isOpen(), open, close: () => model.close(), toggle, pad,
    dispose: () => {
      window.removeEventListener('keydown', onKey, true);
      overlay.remove();
      panel.remove();
      touchBtn?.remove();
    },
  };
}
