/**
 * Grenade practice's readout over the page (TEST_ROOM_GRENADE_PRACTICE_ADAPTATION; a browser adaptation with no
 * original, not the game's HUD): the mode's name, the last throw's line (`throwReadout`) and what the keys do now.
 * Text only (`textContent`), written when it changes.
 */
import type { PracticePhase } from './session';

export function practiceHint(phase: PracticePhase, follow: boolean): string {
  switch (phase) {
    case 'follow': return 'Following the grenade · Fire, Space or click: back to the thrower';
    case 'orbit': return 'Mouse, arrows or right stick: look around · Wheel, W/S or left stick: zoom · Fire, Space or click: throw again';
    case 'aim': return follow ? 'Throw a grenade: the camera follows it · Training (F4): leave practice' : 'Camera follow is off · Training (F4): leave practice';
    default: return '';
  }
}

export class PracticeHud {
  readonly root: HTMLDivElement;
  private readonly readout: HTMLDivElement;
  private readonly hint: HTMLDivElement;

  constructor(host: HTMLElement = document.body) {
    if (!document.getElementById('grenade-practice-style')) {
      const style = document.createElement('style');
      style.id = 'grenade-practice-style';
      style.textContent = '#grenade-practice-hud{position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:9000;pointer-events:none;'
        + 'background:#0c0f12cc;border:1px solid #3d4b55;border-radius:6px;padding:8px 14px;color:#e8eef2;font:13px/1.45 system-ui,sans-serif;'
        + 'text-align:center;max-width:min(92vw,760px);text-shadow:0 1px 3px #000}#grenade-practice-hud[hidden]{display:none}'
        + '#grenade-practice-hud .gp-title{font-weight:700;letter-spacing:.12em;font-size:12px;color:#5ad1ff}'
        + '#grenade-practice-hud .gp-hint{color:#aab6bf;font-size:12px}';
      document.head.append(style);
    }
    this.root = document.createElement('div');
    this.root.id = 'grenade-practice-hud';
    this.root.hidden = true;
    this.root.setAttribute('role', 'status');
    const title = document.createElement('div');
    title.className = 'gp-title';
    title.textContent = 'GRENADE PRACTICE · UNLIMITED GRENADES';
    this.readout = document.createElement('div');
    this.readout.className = 'gp-readout';
    this.hint = document.createElement('div');
    this.hint.className = 'gp-hint';
    this.root.append(title, this.readout, this.hint);
    host.append(this.root);
  }

  show(on: boolean): void { if (this.root.hidden === on) this.root.hidden = !on; }

  set(readout: string, hint: string): void {
    if (this.readout.textContent !== readout) this.readout.textContent = readout;
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
  }

  text(): { readout: string; hint: string; shown: boolean } {
    return { readout: this.readout.textContent ?? '', hint: this.hint.textContent ?? '', shown: !this.root.hidden };
  }

  dispose(): void { this.root.remove(); }
}
