import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The test room's wiring of grenade practice (TEST_ROOM_GRENADE_PRACTICE_ADAPTATION), pinned on main.ts's text as zombies'
// is (`../zombies/wiring.test.ts`): never in a replay frame or a match, the game's input the practice's only while its
// camera is away, its camera placed around the grenades' step, and a map load or a room made ending it.
const main = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
const at = (s: string): number => {
  const i = main.indexOf(s);
  expect(i, s).toBeGreaterThanOrEqual(0);
  return i;
};
const body = (head: string): string => { const i = at(head); return main.slice(i, main.indexOf('\n}\n', i)); };

it('a replay frame mounts none of it, and a match is no place for it', () => {
  expect(main).toContain('practice = REPLAY_WORLD ? null : installGrenadePractice({');
  const deps = main.slice(at('practice = REPLAY_WORLD ? null : installGrenadePractice({'), main.indexOf('});', at('practice = REPLAY_WORLD ? null : installGrenadePractice({')));
  expect(deps).toContain('inMatch: () => net !== null && solo === null,');
  expect(deps).toContain('offline: offlineHold.lease(),');   // the same counted hold as zombies'
});

it('holds the game\'s input only while its camera is away: the menu of padFrame, the trigger, the wheel, the reticle', () => {
  expect(body('function padFrame(')).toContain('practice?.holdsInput() === true ||');
  expect(body('function trigger(')).toContain('if (practice?.takeTrigger(down)) return;');
  expect(main).toContain('if (practice?.holdsInput()) return;');   // the canvas wheel's inventory step
  expect(main).toContain('firearm.showReticle(created.renderer, walking && practice?.holdsInput() !== true,');
});

it('places its camera before the effects build their sprites and again after the grenades\' step, before the draw', () => {
  const before = at('practice?.beforeEffects();');
  const effects = at('firearm.effectsFrame(dt, fly.camera);');
  const step = at('created.setGlow(throws.frame(dt, frameTime.real()));');
  const frame = at('practice?.frame(dt);');
  const view = at('view?.frame(fly.camera, dt, firearm.renderView());');
  expect(before).toBeLessThan(effects);
  expect(effects).toBeLessThan(step);
  expect(step).toBeLessThan(frame);
  expect(frame).toBeLessThan(view);
});

it('a map load and every room made end it, with every hold on the offline room let go', () => {
  const load = main.slice(at('  zombies?.reset({ restore: false });'), at('  zombies?.reset({ restore: false });') + 300);
  expect(load).toContain('practice?.stop({ restore: false });');
  expect(load).toContain('offlineHold.clear();');
  const connect = body('function connectNet(map: LoadedMap): void {');
  expect(connect.indexOf('practice?.stop({ restore: false });')).toBeGreaterThanOrEqual(0);
  expect(connect.indexOf('offlineHold.clear();')).toBeLessThan(connect.indexOf('leaveRoom();'));
  expect(main).not.toMatch(/^\s*practice\.stop\(/m);   // only ever a mounted mode's
});
