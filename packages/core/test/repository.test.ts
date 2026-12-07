import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readRepositoryInfo, toWebUrl } from '../src/index.js';

// Isolated from the developer's global git config (signing, hooks, default branch).
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Ada',
  GIT_AUTHOR_EMAIL: 'ada@example.com',
  GIT_COMMITTER_NAME: 'Ada',
  GIT_COMMITTER_EMAIL: 'ada@example.com',
};

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' }).trim();

describe('toWebUrl', () => {
  it.each([
    ['git@github.com:acme/shop.git', 'https://github.com/acme/shop'],
    ['https://github.com/acme/shop.git', 'https://github.com/acme/shop'],
    ['https://github.com/acme/shop/', 'https://github.com/acme/shop'],
    ['ssh://git@gitlab.example.com:2222/acme/shop.git', 'https://gitlab.example.com/acme/shop'],
    ['git://example.com/acme/shop', 'https://example.com/acme/shop'],
  ])('%s → %s', (remote, url) => {
    expect(toWebUrl(remote)).toBe(url);
  });

  it('drops credentials embedded in the remote', () => {
    expect(toWebUrl('https://x-access-token:secret@github.com/acme/shop.git')).toBe(
      'https://github.com/acme/shop',
    );
  });

  it.each(['/srv/git/shop.git', 'C:\\repos\\shop', 'file:///srv/git/shop.git', 'not a url'])(
    'rejects %s',
    (remote) => {
      expect(toWebUrl(remote)).toBeUndefined();
    },
  );
});

describe('readRepositoryInfo', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'archtrail-repo-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reads the remote, commit and branch', async () => {
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'remote', 'add', 'origin', 'git@github.com:acme/shop.git');
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'Initial');
    const commit = git(dir, 'rev-parse', 'HEAD');

    expect(await readRepositoryInfo(dir)).toEqual({
      url: 'https://github.com/acme/shop',
      commit,
      branch: 'main',
    });
  });

  it('records the diagrams directory relative to the repository root', async () => {
    git(dir, 'init', '-q', '-b', 'main');
    await mkdir(join(dir, 'docs', 'architecture'), { recursive: true });
    expect(await readRepositoryInfo(join(dir, 'docs', 'architecture'))).toMatchObject({
      directory: 'docs/architecture',
    });
    expect(await readRepositoryInfo(dir)).not.toHaveProperty('directory');
  });

  it('leaves out the branch on a detached HEAD and the url without a remote', async () => {
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'Initial');
    const commit = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'checkout', '-q', '--detach');

    expect(await readRepositoryInfo(dir)).toEqual({ commit });
  });

  it('returns nothing outside a git repository or without git', async () => {
    expect(await readRepositoryInfo(dir)).toEqual({});
    expect(await readRepositoryInfo(dir, { gitBinary: 'archtrail-no-such-git' })).toEqual({});
  });
});
