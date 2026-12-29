import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The test room's wiring of the Training menu (TRAINING_ADAPTATION), grenades at the range and the spray board, pinned on
// main.ts's text as grenade practice's is (`../grenadePractice/wiring.test.ts`).
const main = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
const at = (s: string): number => {
  const i = main.indexOf(s);
  expect(i, s).toBeGreaterThanOrEqual(0);
  return i;
};
const body = (head: string): string => { const i = at(head); return main.slice(i, main.indexOf('\n}\n', i)); };

it('mounts the menu over the range and grenade practice, never in a replay frame', () => {
  expect(main).toContain('const training: TrainingMenu | null = REPLAY_WORLD || !aimTrainer || !practice ? null : installTrainingMenu({');
  expect(main).toContain('modes: trainingModes({ trainer: aimTrainer, practice, zombies: zombies || null, lab: stickLab, tracking: targetTracking, archive: () => loaded?.archive ?? null }),');
  expect(main).toContain('touch: touchDevice,');
});

it('the pad: the menu reads it before the START menu, and owns it as a screen does', () => {
  const pad = body('function padFrame(');
  const read = pad.indexOf('const trainingOwns = training?.pad(down) === true;');
  expect(read).toBeGreaterThanOrEqual(0);
  expect(pad.indexOf('if (trainingOwns) down.clear();')).toBeGreaterThan(read);
  expect(pad.indexOf('const start = startMenu.pad(down, input, dt);')).toBeGreaterThan(pad.indexOf('if (trainingOwns) down.clear();'));
  expect(pad).toContain('practice?.holdsInput() === true || trainingOwns ||');
});

it('one mode at a time: zombies end the range and practice, practice on its own ends the range, the range ends both', () => {
  expect(main).toContain("start: () => { practice?.stop(); aimTrainer?.stop(); },");
  const trainer = main.slice(at('const aimTrainer = REPLAY_WORLD ? null : installAimTrainer({'), at('practice = REPLAY_WORLD ? null : installGrenadePractice({'));
  expect(trainer).toContain("yieldOthers: () => { if (zombies && zombies.stats().phase !== 'idle') zombies.reset(); if (practice?.session.live() !== true) practice?.stop(); },");
  const practice = main.slice(at('practice = REPLAY_WORLD ? null : installGrenadePractice({'), at('const training: TrainingMenu | null = '));
  expect(practice).toContain('if (practice?.session.live() !== true) aimTrainer?.stop();');
});

it('grenades at the range: the trainer\'s blasts go to practice\'s throw line, and practice ends with the range', () => {
  expect(main).toContain('aimTrainer?.onBlast((o) => { practice?.session.blast(o); });');
  const stop = at('if (practice?.session.live() && aimTrainer?.range.active !== true) practice?.stop();');
  expect(stop).toBeLessThan(at('practice?.frame(dt);'));
});

it('the Training menu open over grenade practice\'s orbit has the keys', () => {
  expect(main).toContain('screenOpen: (): boolean => training?.isOpen() === true,');
});

it('the spray board reads the page\'s own rounds and the crosshair, and draws in the scene', () => {
  expect(main).toContain('fire: () => fire, aimState: () => accuracy.aimAtRound(), scene: () => scene,');
});

it('the stick lab (STICK_LAB_ADAPTATION): mounted beside the range, never in a replay frame, offered by the Training menu', () => {
  expect(main).toContain('const stickLab = REPLAY_WORLD ? null : installStickLab({');
  expect(main).toContain('modes: trainingModes({ trainer: aimTrainer, practice, zombies: zombies || null, lab: stickLab, tracking: targetTracking, archive: () => loaded?.archive ?? null }),');
  const mount = main.slice(at('const stickLab = REPLAY_WORLD ? null : installStickLab({'), at('const training: TrainingMenu | null = '));
  // the reticle's own ray, the look stick as the pad gave it, the game's preset put on and the player's own put back
  expect(mount).toContain('const a = walk.aim();');
  expect(mount).toContain('padRaw(padMerged.lookX, padMerged.lookY, padMerged.lookZone)');
  expect(mount).toContain('set: (s) => { fly.setLookOptions({ stick: s ?? playOptions.current().stick }); },');
  expect(mount).toContain('keepPreset: (n) => cardOptionStore().setStickPreset?.(n) === true,');
  expect(mount).toContain('inMatch: () => net !== null && solo === null,');
  expect(mount).toContain('paused: () => fly.inputSuspended(),');
  // the sweep: the look stick's own drift guard (the zone `padRaw` undoes), and a CUSTOM stick saved as the options' sliders are
  expect(mount).toContain('driftGuard: () => (readsPad(gamePad) ? padMerged.lookZone ?? PAD_DEAD_ZONE : null),');
  expect(mount).toContain('keepCustom: (sliders) => keepCustomStick(cardOptionStore(), sliders),');
});

it('the stick lab: its results screen reads the pad after the Training menu and owns it as a screen does; its frame before the draw', () => {
  const pad = body('function padFrame(');
  const menu = pad.indexOf('if (trainingOwns) down.clear();');
  const read = pad.indexOf('const labOwns = stickLab?.pad(down) === true;');
  expect(read).toBeGreaterThan(menu);
  expect(pad.indexOf('if (labOwns) down.clear();')).toBeGreaterThan(read);
  expect(pad.indexOf('const start = startMenu.pad(down, input, dt);')).toBeGreaterThan(pad.indexOf('if (labOwns) down.clear();'));
  expect(pad).toContain('practice?.holdsInput() === true || trainingOwns || labOwns ||');
  expect(at('stickLab?.frame(dt);')).toBeGreaterThan(at('practice?.frame(dt);'));
  expect(at('stickLab?.reset();')).toBeGreaterThan(at('aimTrainer?.reset();') - 400);
});

it('target tracking (TARGET_TRACKING_ADAPTATION): mounted beside the stick lab, never in a replay frame, on the reticle and the drawn bodies', () => {
  const mount = main.slice(at('const targetTracking: TargetTracking | null = REPLAY_WORLD ? null : installTargetTracking({'), at('const training: TrainingMenu | null = '));
  expect(mount).toContain('look: () => walk.lookAim(),');
  expect(mount).toContain('bodies: (eye, dir, reach) => remote.aimBodies(eye, dir, reach),');
  expect(mount).toContain('body: (id) => remote.bodyDraws(id),');
  expect(mount).toContain('inMatch: () => net !== null && solo === null,');
  expect(mount).toContain('releaseTrigger: () => fire.release(),');
  // one at a time: each names the other, and lets it go first
  expect(mount).toContain("stickLab?.active() ? 'the stick lab'");
  expect(main).toContain("targetTracking?.active() ? 'target tracking'");
  for (const m of ['aimTrainer?.stop();', 'stickLab?.stop();', 'practice.stop();', 'zombies.reset();']) expect(mount).toContain(m);
});

it('target tracking: the offline room made with its hooks over the aim trainer\'s, and its targets\' side', () => {
  expect(main).toContain('...targetTracking.roomOptions(aimTrainer.roomOptions()),');
  expect(main).toContain('aimTrainer.range.sideOf(id) ?? targetTracking.range.sideOf(id) ?? base?.(id)');
});

it('target tracking: its results screen owns the pad as the stick lab\'s does; its frame after the room\'s ticks, before the draw', () => {
  const pad = body('function padFrame(');
  const read = pad.indexOf('const trackingOwns = targetTracking?.pad(down) === true;');
  expect(read).toBeGreaterThan(pad.indexOf('if (labOwns) down.clear();'));
  expect(pad.indexOf('const start = startMenu.pad(down, input, dt);')).toBeGreaterThan(pad.indexOf('if (trackingOwns) down.clear();'));
  expect(pad).toContain('|| labOwns || trackingOwns ||');
  expect(at('targetTracking?.frame(dt);')).toBeGreaterThan(at('solo?.drain(performance.now());'));
  expect(at('targetTracking?.frame(dt);')).toBeLessThan(at('view?.frame(fly.camera, dt, firearm.renderView());'));
  expect(at('targetTracking?.reset();')).toBeGreaterThan(at('stickLab?.reset();'));
});
