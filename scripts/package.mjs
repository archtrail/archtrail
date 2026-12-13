#!/usr/bin/env node
// Builds the release artifacts from the workspace:
//   <out>/npm/*.tgz                          the npm packages, as `npm publish` would upload them
//   <out>/archtrail-<version>-<target>.tar.gz standalone archives with Node.js inside (.zip on Windows)
//   <out>/SHA256SUMS
//
// Usage: node scripts/package.mjs [--targets linux-x64,win-x64,...] [--out release]
//                                 [--node-version 22.x.y] [--no-exe]
// Run `pnpm build` first. Every target is built on any OS: the app is plain JavaScript,
// only the Node.js binary differs per target. Needs `tar`, plus `zip`/`unzip` on Linux
// and macOS for Windows targets, and Go for the Windows launcher bin/archtrail.exe
// (scripts/windows-launcher), which winget needs; --no-exe leaves it out.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { chmod, cp, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';

export const TARGETS = {
  'linux-x64': { node: 'linux-x64', ext: 'tar.gz' },
  'linux-arm64': { node: 'linux-arm64', ext: 'tar.gz' },
  'darwin-x64': { node: 'darwin-x64', ext: 'tar.gz' },
  'darwin-arm64': { node: 'darwin-arm64', ext: 'tar.gz' },
  'win-x64': { node: 'win-x64', ext: 'zip' },
};
const PACKAGES = ['core', 'hub', 'viewer', 'cli'];
const ROOT = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');

const { values } = parseArgs({
  options: {
    targets: { type: 'string', default: currentTarget() },
    out: { type: 'string', default: 'release' },
    'node-version': { type: 'string', default: process.versions.node },
    'no-exe': { type: 'boolean', default: false },
  },
});
const out = resolve(ROOT, values.out);
const targets = values.targets.split(',').map((t) => t.trim());
for (const target of targets) {
  if (!(target in TARGETS)) throw new Error(`Unknown target ${target}: ${Object.keys(TARGETS)}`);
}
const version = JSON.parse(await readFile(join(ROOT, 'packages/cli/package.json'), 'utf8')).version;

await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'npm'), { recursive: true });

// 1. npm packages: pnpm pack turns workspace:* into real versions.
for (const name of PACKAGES) {
  run('pnpm', ['pack', '--pack-destination', join(out, 'npm')], join(ROOT, 'packages', name));
}
const tarballs = (await readdir(join(out, 'npm'))).map((file) => join(out, 'npm', file));

// 2. The app, installed from those tarballs exactly as a user's `npm install` would.
const app = join(out, 'stage', 'app');
await mkdir(app, { recursive: true });
await writeFile(join(app, 'package.json'), '{ "private": true }\n');
run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--no-save', ...tarballs], app);
await prune(join(app, 'node_modules'));
console.log(`app: ${await sizeOf(app)} MB after pruning`);

// 3. One archive per target.
const sums = [];
for (const target of targets) {
  const { node, ext } = TARGETS[target];
  const name = `archtrail-${version}-${target}`;
  const dir = join(out, 'stage', name);
  await mkdir(join(dir, 'bin'), { recursive: true });
  await mkdir(join(dir, 'lib'), { recursive: true });
  await cp(app, join(dir, 'lib', 'app'), { recursive: true });
  await placeNode(values['node-version'], node, join(dir, 'lib'));
  await writeLaunchers(dir, target);
  for (const file of ['LICENSE', 'README.md']) await cp(join(ROOT, file), join(dir, file));

  const archive = join(out, `${name}.${ext}`);
  if (ext === 'zip') zip(join(out, 'stage'), name, archive);
  else run('tar', ['-czf', archive, '-C', join(out, 'stage'), name]);
  sums.push(`${await sha256(archive)}  ${relative(out, archive)}`);
  console.log(`${relative(ROOT, archive)}: ${await sizeOf(archive)} MB`);
}
await writeFile(join(out, 'SHA256SUMS'), `${sums.join('\n')}\n`);
await rm(join(out, 'stage'), { recursive: true, force: true });

/**
 * The viewer copies Mermaid's prebuilt bundles into each site and the browser renderer
 * loads mermaid.min.js; nothing imports Mermaid's sources. Keep those bundles, drop the
 * rest of the package and the dependencies only Mermaid needs, and every source map.
 */
async function prune(nodeModules) {
  // Forward slashes throughout, so paths compare equal on Windows too.
  const modules = nodeModules.replaceAll('\\', '/');
  await removeBinLinks(modules);
  const mermaid = join(modules, 'mermaid');
  const keep = ['package.json', 'LICENSE', 'dist/mermaid.min.js', 'dist/mermaid.esm.min.mjs'];
  const kept = join(modules, '.mermaid-kept');
  for (const file of keep) await cp(join(mermaid, file), join(kept, file));
  await cp(
    join(mermaid, 'dist/chunks/mermaid.esm.min'),
    join(kept, 'dist/chunks/mermaid.esm.min'),
    {
      recursive: true,
    },
  );
  await rm(mermaid, { recursive: true, force: true });
  await cp(kept, mermaid, { recursive: true });
  await rm(kept, { recursive: true, force: true });

  // Walk dependencies from the CLI, not into Mermaid's, and remove what is never reached.
  const reached = new Set();
  const visit = async (dir) => {
    if (reached.has(dir)) return;
    reached.add(dir);
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
    if (pkg.name === 'mermaid') return;
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
      const found = locate(dir, dep, modules);
      if (found) await visit(found);
    }
  };
  await visit(`${modules}/@archtrail/cli`);
  for (const entry of await packageDirs(modules)) {
    if (![...reached].some((dir) => dir === entry || dir.startsWith(`${entry}/`))) {
      await rm(entry, { recursive: true, force: true });
    }
  }
  await removeMatching(modules, (file) => file.endsWith('.map'));
}

/**
 * Removes every `.bin` directory: the launcher runs the CLI directly, and npm's links in
 * there would point at the packages pruned above.
 */
async function removeBinLinks(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(dir, entry.name);
    if (entry.name === '.bin') await rm(path, { recursive: true, force: true });
    else await removeBinLinks(path);
  }
}

/** Resolves `dep` from `dir` the way Node does: nested node_modules first, then upwards. */
function locate(dir, dep, modules) {
  for (let current = dir; current.startsWith(`${modules}/`); current = posixDirname(current)) {
    const candidate = `${current}/node_modules/${dep}`;
    if (existsSync(`${candidate}/package.json`)) return candidate;
  }
  const top = `${modules}/${dep}`;
  return existsSync(`${top}/package.json`) ? top : undefined;
}

function posixDirname(path) {
  return path.slice(0, path.lastIndexOf('/'));
}

async function packageDirs(modules) {
  const dirs = [];
  for (const entry of await readdir(modules)) {
    if (entry.startsWith('.')) continue;
    if (entry.startsWith('@')) {
      for (const scoped of await readdir(join(modules, entry)))
        dirs.push(join(modules, entry, scoped));
    } else dirs.push(join(modules, entry));
  }
  return dirs.map((dir) => dir.replaceAll('\\', '/'));
}

async function removeMatching(dir, match) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await removeMatching(path, match);
    else if (match(entry.name)) await rm(path);
  }
}

/** Downloads the official Node.js build for `platform` (cached) and copies its binary. */
async function placeNode(nodeVersion, platform, libDir) {
  const windows = platform.startsWith('win');
  const base = `node-v${nodeVersion}-${platform}`;
  const file = `${base}.${windows ? 'zip' : 'tar.gz'}`;
  const cache = join(ROOT, '.cache', 'node-dist');
  const archive = join(cache, file);
  await mkdir(cache, { recursive: true });
  if (!existsSync(archive)) {
    const url = `https://nodejs.org/dist/v${nodeVersion}/${file}`;
    console.log(`download ${url}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(archive));
    await verifyNode(nodeVersion, file, archive);
  }
  const extracted = join(cache, base);
  if (!existsSync(extracted)) {
    if (windows && process.platform !== 'win32') run('unzip', ['-q', archive, '-d', cache]);
    else run('tar', ['-xf', archive, '-C', cache]);
  }
  const binary = windows ? 'node.exe' : 'bin/node';
  await cp(join(extracted, binary), join(libDir, windows ? 'node.exe' : 'node'));
  await cp(join(extracted, 'LICENSE'), join(libDir, 'NODE-LICENSE'));
}

/** Checks a Node.js download against the SHASUMS256.txt published next to it. */
async function verifyNode(nodeVersion, file, archive) {
  const url = `https://nodejs.org/dist/v${nodeVersion}/SHASUMS256.txt`;
  const sums = await (await fetch(url)).text();
  const expected = sums
    .split('\n')
    .find((line) => line.endsWith(`  ${file}`))
    ?.split(' ')[0];
  const actual = await sha256(archive);
  if (expected !== actual) {
    await rm(archive);
    throw new Error(`Checksum mismatch for ${file}: expected ${expected}, got ${actual}`);
  }
}

async function writeLaunchers(dir, target) {
  const cli = 'lib/app/node_modules/@archtrail/cli/dist/bin.js';
  if (target.startsWith('win')) {
    await writeFile(
      join(dir, 'bin', 'archtrail.cmd'),
      `@echo off\r\n"%~dp0..\\lib\\node.exe" "%~dp0..\\${cli.replaceAll('/', '\\')}" %*\r\n`,
    );
    if (!values['no-exe']) buildWindowsLauncher(join(dir, 'bin', 'archtrail.exe'));
    return;
  }
  const script = join(dir, 'bin', 'archtrail');
  await writeFile(
    script,
    `#!/bin/sh
# Runs archtrail with the Node.js shipped next to it: no Node.js install needed.
set -e
self="$0"
while [ -L "$self" ]; do
  link=$(readlink "$self")
  case "$link" in /*) self="$link" ;; *) self="$(dirname "$self")/$link" ;; esac
done
root=$(cd "$(dirname "$self")/.." && pwd)
exec "$root/lib/node" "$root/${cli}" "$@"
`,
  );
  await chmod(script, 0o755);
  await chmod(join(dir, 'lib', 'node'), 0o755);
}

/** Builds scripts/windows-launcher: what archtrail.cmd does, as an .exe. */
function buildWindowsLauncher(output) {
  try {
    execFileSync('go', ['build', '-trimpath', '-ldflags=-s -w -buildid=', '-o', output, '.'], {
      cwd: join(ROOT, 'scripts', 'windows-launcher'),
      env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new Error('Go is needed to build bin/archtrail.exe: install it, or pass --no-exe');
  }
}

function zip(cwd, name, archive) {
  if (process.platform === 'win32') run('tar', ['-a', '-cf', archive, name], cwd);
  else run('zip', ['-qr', archive, name], cwd);
}

function currentTarget() {
  const os = process.platform === 'win32' ? 'win' : process.platform;
  return `${os}-${process.arch}`;
}

function run(command, args, cwd = ROOT) {
  const windows = process.platform === 'win32';
  // On Windows, GNU tar from Git for Windows may come first in PATH and reads "C:" as a
  // remote host; the system bsdtar handles drive letters and zip files. pnpm and npm are
  // .cmd scripts there, which need a shell.
  const executable =
    windows && command === 'tar'
      ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
      : command;
  const shell = windows && (command === 'npm' || command === 'pnpm');
  const quoted = shell ? args.map((arg) => `"${arg}"`) : args;
  execFileSync(executable, quoted, { cwd, stdio: ['ignore', 'ignore', 'inherit'], shell });
}

async function sha256(file) {
  return createHash('sha256')
    .update(await readFile(file))
    .digest('hex');
}

async function sizeOf(path) {
  const bytes = async (p) => {
    const info = await lstat(p);
    if (!info.isDirectory()) return info.size;
    let total = 0;
    for (const entry of await readdir(p)) total += await bytes(join(p, entry));
    return total;
  };
  return ((await bytes(path)) / 1e6).toFixed(1);
}
