// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screenInput, type ScreenInput } from '../../src/training/screenInput';

/** A practice mode's results screen on the keys and the pad (TRAINING_ADAPTATION): open, it has them all. */

let input: ScreenInput | null = null;
let open = false;
const again = vi.fn(), close = vi.fn(() => { open = false; });
beforeEach(() => {
  document.body.innerHTML = '<button id="a">Run again</button><button id="b">Close</button><input id="text">';
  open = true;
  again.mockClear(); close.mockClear();
  document.getElementById('a')!.addEventListener('click', again);
  input = screenInput({ open: () => open, buttons: () => [...document.querySelectorAll('button')], close });
  input.focus(0);
});
afterEach(() => { input?.dispose(); input = null; });

const key = (code: string, target: Element = document.body): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
};

describe('the keys', () => {
  it('move, press and close; the game hears none while it is open', () => {
    const game = vi.fn();
    window.addEventListener('keydown', game);
    key('ArrowRight');
    expect(document.activeElement?.id).toBe('b');
    key('ArrowRight');
    expect(document.activeElement?.id).toBe('a');
    key('Enter');
    expect(again).toHaveBeenCalledTimes(1);
    key('KeyW');
    expect(game).not.toHaveBeenCalled();
    key('Escape');
    expect(close).toHaveBeenCalledTimes(1);
    key('KeyW');
    expect(game).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', game);
  });
  it('leave a text field, the browser\'s chords and the function keys alone', () => {
    expect(key('Escape', document.getElementById('text')!).defaultPrevented).toBe(false);
    expect(key('F4').defaultPrevented).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });
});

describe('the pad', () => {
  it('moves, presses with Cross and closes with Circle, and keeps a button it took until it is let go', () => {
    expect(input!.pad(new Set(['Right']))).toBe(true);
    expect(document.activeElement?.id).toBe('b');
    expect(input!.pad(new Set())).toBe(true);
    input!.pad(new Set(['Circle']));
    expect(close).toHaveBeenCalledTimes(1);
    expect(input!.pad(new Set(['Circle']))).toBe(true);          // closed, but the press is still the screen's
    expect(input!.pad(new Set())).toBe(false);
  });
  it('has nothing while the screen is shut', () => {
    open = false;
    expect(input!.pad(new Set(['Cross']))).toBe(false);
    expect(again).not.toHaveBeenCalled();
  });
});
