import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, main } from '../src/index.js';

let cwd: string;
let out: string[];
let err: string[];

const io = (env: CliIo['env'] = {}): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env,
  cwd,
});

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

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' }).trim();

const write = async (relPath: string, content: string) => {
  await mkdir(join(cwd, 'docs/architecture', relPath, '..'), { recursive: true });
  await writeFile(join(cwd, 'docs/architecture', relPath), content);
};

const commit = (message: string) => {
  git('add', '-A');
  git('commit', '-q', '-m', message);
};

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-diff-'));
  out = [];
  err = [];
  git('init', '-q', '-b', 'main');
  await write('shop.mmd', 'flowchart LR\n  web[Web App] -->|orders| api[Orders API]\n');
  await write('old.mmd', 'flowchart LR\n  a[Legacy] --> b[Mainframe]\n');
  commit('first');
  git('checkout', '-q', '-b', 'feature');
  await write(
    'shop.mmd',
    'flowchart LR\n  web[Web App] -->|places orders| api[Orders API]\n  api --> fraud[Fraud Check]\n',
  );
  await rm(join(cwd, 'docs/architecture/old.mmd'));
  await write('new.mmd', 'flowchart LR\n  x[Billing] --> y[Ledger]\n');
  commit('second');
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

describe('diff', () => {
  it('lists changes per diagram, then a summary', async () => {
    expect(await main(['diff', 'main..feature'], io())).toBe(0);
    expect(out.join('\n')).toBe(
      [
        '+ new  new.mmd: 2 elements, 1 relation',
        '- old  old.mmd: 2 elements, 1 relation',
        '~ shop  shop.mmd',
        '    + Fraud Check',
        '    + Orders API → Fraud Check',
        '    ~ Web App → Orders API: label "orders" → "places orders"',
        '',
        '3 diagrams changed (1 added, 1 removed, 1 modified); across the project, elements: 3 new, 2 gone, relations: 2 new, 1 gone.',
      ].join('\n'),
    );
  });

  it('compares with the working tree when only a base is given', async () => {
    await write('shop.mmd', 'flowchart LR\n  web[Web App] -->|places orders| api[Orders API]\n');
    expect(await main(['diff', 'HEAD'], io())).toBe(0);
    expect(out.join('\n')).toMatch(/^~ shop {2}shop\.mmd\n {4}- Fraud Check\n/);
  });

  it('compares from where the branch started with three dots', async () => {
    git('checkout', '-q', 'main');
    await write('main-only.mmd', 'flowchart LR\n  m --> n\n');
    commit('on main');
    git('checkout', '-q', 'feature');

    await main(['diff', 'main...feature', '--json'], io());
    const three = JSON.parse(out.join('\n'));
    out = [];
    await main(['diff', 'main..feature', '--json'], io());
    const two = JSON.parse(out.join('\n'));

    const ids = (result: { diagrams: { id: string }[] }) => result.diagrams.map((d) => d.id);
    expect(ids(three)).toEqual(['new', 'old', 'shop']);
    expect(ids(two)).toEqual(['main-only', 'new', 'old', 'shop']);
    expect(three.head).toBe('feature');
    expect(three.base).toMatch(/^[0-9a-f]{40}$/);
  });

  it('says so when nothing changed', async () => {
    expect(await main(['diff', 'feature'], io())).toBe(0);
    expect(out).toEqual(['No architecture changes between feature and the working tree.']);
  });

  it('writes Markdown, escaped, and adds it to the job summary', async () => {
    await write('new.mmd', 'flowchart LR\n  x["Billing *v2*"] --> y[Ledger]\n');
    const summary = join(cwd, 'summary.md');
    expect(
      await main(['diff', 'feature', '-f', 'markdown'], io({ GITHUB_STEP_SUMMARY: summary })),
    ).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('**new** · `new.mmd` · modified');
    expect(text).toContain('- Added **Billing \\*v2\\***');
    expect(text).toContain('- Removed **Billing**');
    expect(await readFile(summary, 'utf8')).toBe(`${text}\n\n`);
  });

  it('reports a revision that does not exist', async () => {
    expect(await main(['diff', 'nope'], io())).toBe(1);
    expect(err.at(-1)).toBe('error: Not a commit in this repository: nope');
  });

  it('needs a base', async () => {
    expect(await main(['diff'], io())).toBe(2);
    expect(err.join('\n')).toMatch(/Name the version to compare against/);
  });
});
