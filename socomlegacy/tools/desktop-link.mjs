#!/usr/bin/env node
// `npm run desktop-link` (developer tooling): puts a shortcut on this computer's desktop that starts the dev server and
// opens the test room (`dev-launch.mjs`). Run it once; run again, it writes the same shortcut over. `--desktop <folder>`
// puts it somewhere else.
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { LINK_NAME, linuxEntry, macCommand, windowsShortcut } from './desktopLink.mjs';

const asked = process.argv.indexOf('--desktop');
const given = asked >= 0 && process.argv[asked + 1] ? resolve(process.env.INIT_CWD ?? '.', process.argv[asked + 1]) : null;
const paths = { node: process.execPath, launch: join(import.meta.dirname, 'dev-launch.mjs'), root: resolve(import.meta.dirname, '..', '..') };

const fail = (why) => { console.error(why); process.exit(1); };
/** The desktop's folder on macOS and Linux; Linux names it by the user's own language. */
const desktop = () => {
  if (given) return given;
  if (process.platform === 'linux') {
    try { return execFileSync('xdg-user-dir', ['DESKTOP'], { encoding: 'utf8' }).trim() || join(homedir(), 'Desktop'); } catch { /* not installed */ }
  }
  return join(homedir(), 'Desktop');
};

let made;
if (process.platform === 'win32') {
  if (given && !existsSync(given)) fail(`No desktop folder at ${given}.`);
  const { script, env } = windowsShortcut(paths, given);
  try {
    made = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', env: { ...process.env, ...env } }).trim();
  } catch { fail('Windows did not make the shortcut (its message is above).'); }
} else {
  const folder = desktop();
  if (!existsSync(folder)) fail(`No desktop folder at ${folder}. Name one: npm run desktop-link -- --desktop <folder>`);
  const mac = process.platform === 'darwin';
  made = join(folder, `${LINK_NAME}.${mac ? 'command' : 'desktop'}`);
  writeFileSync(made, mac ? macCommand(paths) : linuxEntry(paths), { mode: 0o755 });
  // GNOME runs a desktop entry only once it is marked trusted; elsewhere there is no `gio`, and nothing to mark.
  if (!mac) try { execFileSync('gio', ['set', made, 'metadata::trusted', 'true'], { stdio: 'ignore' }); } catch { /* the first double-click asks */ }
}
console.log(`Made ${made}\nDouble-click it to start the dev server and open the test room.`);
