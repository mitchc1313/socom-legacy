/**
 * The keys and the pad on a practice mode's results screen (`./menu` TRAINING_ADAPTATION, a browser addition with no
 * original): the stick lab's (`../stickLab/mode`) and target tracking's (`../targetTracking/mode`). While the screen is
 * open it has every key but the function keys, and every pad button; a button it took stays its own until let go.
 */
export interface ScreenInputDeps {
  open(): boolean;
  /** The screen's buttons now, in order. */
  buttons(): HTMLButtonElement[];
  close(): void;
}

export interface ScreenInput {
  /** Put the cursor on button `i`, round the ends. */
  focus(i: number): void;
  /** The pad's buttons down this frame; true while the screen has the pad. */
  pad(down: ReadonlySet<string>): boolean;
  dispose(): void;
}

const typing = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

export function screenInput(deps: ScreenInputDeps): ScreenInput {
  let at = 0;
  const focus = (i: number): void => {
    const bs = deps.buttons();
    if (!bs.length) return;
    at = (i + bs.length) % bs.length;
    bs[at]!.focus();
  };

  const onKey = (e: KeyboardEvent): void => {
    if (!deps.open() || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || /^F\d+$/.test(e.code)) return;
    e.stopImmediatePropagation();                            // open, the game hears no key
    const prev = e.code === 'ArrowLeft' || e.code === 'ArrowUp', next = e.code === 'ArrowRight' || e.code === 'ArrowDown';
    const press = e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space', close = e.code === 'Escape' || e.code === 'Backspace';
    if (!prev && !next && !press && !close) return;
    e.preventDefault();
    if (prev) focus(at - 1);
    else if (next) focus(at + 1);
    else if (press && !e.repeat) deps.buttons()[at]?.click();
    else if (close) deps.close();
  };
  window.addEventListener('keydown', onKey, true);

  let was: ReadonlySet<string> = new Set();
  const held = new Set<string>();
  const pad = (down: ReadonlySet<string>): boolean => {
    const pressed = (b: string): boolean => down.has(b) && !was.has(b);
    const take = (): void => { for (const b of down) held.add(b); };
    if (deps.open()) {
      if (pressed('Left') || pressed('Up')) focus(at - 1);
      else if (pressed('Right') || pressed('Down')) focus(at + 1);
      if (pressed('Cross')) { take(); deps.buttons()[at]?.click(); }
      else if (pressed('Circle') || pressed('Triangle') || pressed('Start')) { take(); deps.close(); }
    }
    for (const b of [...held]) if (!down.has(b)) held.delete(b);   // a button the screen took is its until let go
    was = new Set(down);
    return deps.open() || held.size > 0;
  };

  return { focus, pad, dispose: () => window.removeEventListener('keydown', onKey, true) };
}
