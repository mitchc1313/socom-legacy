import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installNeeded, linuxEntry, macCommand, serverOn, windowsShortcut } from '../desktopLink.mjs';

/** The desktop link that starts the dev server (developer tooling): what each system's shortcut holds, and when the launcher installs. */

const at = { node: "/opt/node's 22/bin/node", launch: '/home/me/my games/socom-legacy/socomlegacy/tools/dev-launch.mjs', root: '/home/me/my games/socom-legacy' };
const dirs: string[] = [];
const temp = (): string => { const d = mkdtempSync(join(tmpdir(), "s2u link's ")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const posix = process.platform !== 'win32';

describe('the shortcuts', () => {
  it('Windows: the paths travel in the environment, so none is ever read as PowerShell', () => {
    const w = windowsShortcut(at, "C:\\Users\\O'Brien\\Desktop");
    expect(w.script).toContain('CreateShortcut');
    expect(w.script).not.toContain('my games');
    expect(w.script).not.toContain('"');
    expect(w.env).toMatchObject({ S2U_LINK_NODE: at.node, S2U_LINK_LAUNCH: at.launch, S2U_LINK_ROOT: at.root, S2U_LINK_DESKTOP: "C:\\Users\\O'Brien\\Desktop" });
    expect(windowsShortcut(at, null).env['S2U_LINK_DESKTOP']).toBe('');          // Windows is asked where its Desktop is (OneDrive moves it)
    expect(w.script).toContain("GetFolderPath('Desktop')");
  });

  it.runIf(posix)('macOS: runs the launcher through any path, and falls back to the node on PATH when that one is gone', () => {
    const d = temp(), launch = join(d, 'launch $HOME `x`.mjs'), command = join(d, 'link.command');
    writeFileSync(launch, 'console.log("launched", process.cwd());');
    for (const node of [process.execPath, '/gone/node']) {
      writeFileSync(command, macCommand({ node, launch, root: d }), { mode: 0o755 });
      const out = execFileSync(command, { encoding: 'utf8', env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env['PATH']}` } });
      expect(out).toMatch(/^launched /);
      expect(out).toContain(d.split('/').pop()!);
    }
  });

  it('Linux: a terminal entry, its paths quoted as the desktop entry format asks', () => {
    const e = linuxEntry({ ...at, launch: '/a/50%/"q"/$x/dev-launch.mjs' });
    expect(e).toMatch(/^\[Desktop Entry\]\n/);
    expect(e).toContain('Terminal=true');
    expect(e).toContain(`Path=${at.root}`);
    expect(e).toContain('Exec="/opt/node\'s 22/bin/node" "/a/50%%/\\\\"q\\\\"/\\\\$x/dev-launch.mjs"');
  });
});

describe('the script', () => {
  const script = resolve(import.meta.dirname, '../desktop-link.mjs');
  it.runIf(process.platform === 'linux')('puts one runnable entry on the desktop, and says which folder when there is none', () => {
    const d = temp(), desktop = join(d, 'Desktop');
    mkdirSync(desktop);
    for (let i = 0; i < 2; i++) execFileSync(process.execPath, [script, '--desktop', desktop], { encoding: 'utf8' });   // run again: the same one
    const file = join(desktop, 'SOCOM Legacy test room.desktop');
    expect(statSync(file).mode & 0o100).toBe(0o100);
    const launch = /Exec="[^"]+" "([^"]+)"/.exec(readFileSync(file, 'utf8'))![1]!;
    expect(existsSync(launch)).toBe(true);
    expect(() => execFileSync(process.execPath, [script, '--desktop', join(d, 'none')], { stdio: 'pipe' })).toThrow(/No desktop folder at/);
  });
});

describe('the launcher', () => {
  const lock = {
    packages: {
      '': {}, socomlegacy: { version: '1.0.0' }, 'node_modules/@s2u/ui': { link: true }, 'node_modules/three': { version: '0.186.0' },
      'node_modules/@esbuild/aix': { version: '1.0.0', optional: true },
    },
  };
  it('installs when nothing is installed, or a package differs from the lockfile; never for another system\'s optional part', () => {
    expect(installNeeded(lock, null)).toBe(true);
    expect(installNeeded(lock, { packages: {} })).toBe(true);
    expect(installNeeded(lock, { packages: { 'node_modules/three': { version: '0.185.0' } } })).toBe(true);
    expect(installNeeded(lock, { packages: { 'node_modules/three': { version: '0.186.0' } } })).toBe(false);
  });

  it('tells this dev server from another on its port, and from none', async () => {
    const page = (body: string, ok = true) => async () => ({ ok, text: async () => body }) as Response;
    expect(await serverOn('http://x/', page('<title>SOCOM II Legacy Launcher</title>'))).toBe('ours');
    expect(await serverOn('http://x/', page('<title>Another app</title>'))).toBe('other');
    expect(await serverOn('http://x/', page('nope', false))).toBe('other');
    expect(await serverOn('http://x/', async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); })).toBe('none');
    expect(await serverOn('http://x/', async () => { throw new DOMException('timeout', 'TimeoutError'); })).toBe('other');
  });
});
