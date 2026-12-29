// What the desktop link holds and what its launcher asks before it starts (developer tooling; `desktop-link.mjs` makes
// the link, `dev-launch.mjs` is what it runs). Node's own modules only: the launcher runs before `npm ci` has.

/** The link's name on the desktop. */
export const LINK_NAME = 'SOCOM Legacy test room';

/**
 * Windows: the PowerShell that writes the `.lnk`, and the environment it reads. Every path travels in the environment, so
 * none is quoted into the script. `desktop` null: Windows is asked where the Desktop is (OneDrive moves it).
 */
export function windowsShortcut({ node, launch, root }, desktop) {
  return {
    env: { S2U_LINK_NODE: node, S2U_LINK_LAUNCH: launch, S2U_LINK_ROOT: root, S2U_LINK_DESKTOP: desktop ?? '', S2U_LINK_NAME: LINK_NAME },
    script: [
      "$ErrorActionPreference = 'Stop'",
      "$desktop = if ($env:S2U_LINK_DESKTOP) { $env:S2U_LINK_DESKTOP } else { [Environment]::GetFolderPath('Desktop') }",
      "$path = Join-Path $desktop ($env:S2U_LINK_NAME + '.lnk')",
      '$link = (New-Object -ComObject WScript.Shell).CreateShortcut($path)',
      '$link.TargetPath = $env:S2U_LINK_NODE',
      '$link.Arguments = [string][char]34 + $env:S2U_LINK_LAUNCH + [string][char]34',       // no double quote in the script: the command line would need it escaped
      '$link.WorkingDirectory = $env:S2U_LINK_ROOT',
      "$link.Description = 'Starts the SOCOM Legacy dev server and opens the test room'",
      '$link.Save()',
      'Write-Output $path',
    ].join('; '),
  };
}

const sh = (s) => `'${s.replaceAll("'", "'\\''")}'`;

/** macOS: a `.command` file, which Finder opens in Terminal. The node that made it, or the one on PATH if it has gone since. */
export function macCommand({ node, launch, root }) {
  return `#!/bin/bash
cd ${sh(root)} || exit 1
node=${sh(node)}
[ -x "$node" ] || node=node
exec "$node" ${sh(launch)}
`;
}

/** An argument of a desktop entry's `Exec`: quoted, then escaped once more as a string value; a literal % doubled. */
const execArg = (s) => `"${s.replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%')}"`;

/** Linux: a desktop entry that runs in a terminal. */
export function linuxEntry({ node, launch, root }) {
  return `[Desktop Entry]
Type=Application
Name=${LINK_NAME}
Comment=Starts the SOCOM Legacy dev server and opens the test room
Exec=${execArg(node)} ${execArg(launch)}
Path=${root}
Terminal=true
`;
}

/**
 * Whether `npm ci` is owed: nothing installed, or a package missing or at another version than the lockfile's. `installed`
 * is npm's own record of what it put down (`node_modules/.package-lock.json`); an optional package left out is another
 * system's part.
 */
export function installNeeded(lock, installed) {
  if (!installed?.packages) return true;
  for (const [path, want] of Object.entries(lock.packages ?? {})) {
    if (!path.includes('node_modules/') || want.link) continue;
    const have = installed.packages[path];
    if (have ? have.version !== want.version : !(want.optional || want.devOptional || want.peer)) return true;
  }
  return false;
}

/** What answers at `url`: this project's page ('ours'), something else ('other'), or nothing ('none'). */
export async function serverOn(url, get = fetch) {
  try {
    const r = await get(url, { signal: AbortSignal.timeout(5000) });
    return r.ok && /SOCOM/.test(await r.text()) ? 'ours' : 'other';
  } catch (e) {
    return e?.name === 'TimeoutError' ? 'other' : 'none';
  }
}
