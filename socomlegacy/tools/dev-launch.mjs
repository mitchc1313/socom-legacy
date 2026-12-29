#!/usr/bin/env node
// What the desktop link runs (developer tooling; `desktop-link.mjs` makes the link): the dev server started and the test
// room opened in the browser, with no command to type. The dependencies are installed first when they are missing or the
// lockfile has moved on; a server already running is not started twice, only its page opened. The window it runs in is the
// server's: closing it stops the server.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { installNeeded, serverOn } from './desktopLink.mjs';

const app = resolve(import.meta.dirname, '..'), root = resolve(app, '..');
const PORT = 5173, PAGE = '/testroom', url = `http://localhost:${PORT}${PAGE}`;

/** An end the user must see: the window would close with the process. */
async function quit(why) {
  console.error(`\n${why}`);
  if (process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    await rl.question('\nPress Enter to close this window. ');
    rl.close();
  }
  process.exit(1);
}
const json = (path) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };

console.log('SOCOM Legacy test room\n');
if (Number(process.versions.node.split('.')[0]) < 22) await quit(`This needs Node 22 or newer; this is ${process.versions.node}. Get it from https://nodejs.org`);

const there = await serverOn(url);
if (there === 'ours') {
  console.log(`The dev server is already running. Opening ${url}`);
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  if (spawnSync(cmd, args, { stdio: 'ignore' }).error) await quit(`Could not open the browser: go to ${url}`);
  process.exit(0);
}
if (there === 'other') await quit(`Another program is using port ${PORT}, which the dev server needs. Close it, then start this again.`);

if (installNeeded(json(join(root, 'package-lock.json')) ?? {}, json(join(root, 'node_modules', '.package-lock.json')))) {
  console.log('Installing the dependencies: the first start, or they changed. This takes a minute or two.\n');
  // npm sits beside node, which a double-clicked link may have without a PATH that names it; on Windows it is a .cmd, run by a shell.
  const env = { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ''}` };
  const r = spawnSync('npm ci', { cwd: root, stdio: 'inherit', shell: true, env });
  if (r.status !== 0) await quit('The install failed (its message is above). Check your connection, then start this again.');
}

console.log(`Starting the dev server. The test room opens in your browser when it is ready: ${url}`);
console.log('Keep this window open while you test. Close it to stop the server.\n');
const vite = join(dirname(createRequire(join(app, 'package.json')).resolve('vite/package.json')), 'bin', 'vite.js');
const server = spawn(process.execPath, [vite, '--config', 'packages/viewer/vite.config.ts', '--open', PAGE], { cwd: app, stdio: 'inherit' });
let asked = false;
process.on('SIGINT', () => { asked = true; });     // Ctrl+C reaches the server too: this waits for it to end, whatever its code
for (const s of ['SIGHUP', 'SIGTERM']) process.on(s, () => { asked = true; server.kill(s); });   // the window closed, or this ended: the server with it
server.on('exit', (code, signal) => { if (code && !asked) void quit(`The dev server stopped (code ${code}; its message is above).`); else process.exit(signal && !asked ? 1 : 0); });
