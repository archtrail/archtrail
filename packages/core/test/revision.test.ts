import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  discoverProject,
  discoverProjectAtRevision,
  listCommits,
  mergeBase,
} from '../src/index.js';

let root: string;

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

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, env: GIT_ENV, encoding: 'utf8' }).trim();
}

async function write(relPath: string, content: string): Promise<void> {
  const file = join(root, relPath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

function commit(message: string): string {
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD');
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'archtrail-revision-'));
  git('init', '-q', '-b', 'main');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('discoverProjectAtRevision', () => {
  it('reads the diagrams and metadata of a subdirectory as they were at a commit', async () => {
    await write('docs/arch/shop/checkout.mmd', 'flowchart LR\n  a --> b');
    await write('docs/arch/architecture.yml', 'owner: shop-team\n');
    await write('docs/arch/notes.txt', 'not a diagram');
    await write('other/elsewhere.mmd', 'flowchart LR\n  x --> y');
    const first = commit('first');

    await write('docs/arch/shop/checkout.mmd', 'flowchart LR\n  a --> c');
    await write('docs/arch/shop/billing.puml', '@startuml\nA -> B\n@enduml');
    commit('second');

    const dir = join(root, 'docs/arch');
    const project = await discoverProjectAtRevision(dir, first);
    expect(project.diagrams.map((d) => [d.path, d.code, d.metadata?.owner])).toEqual([
      ['shop/checkout.mmd', 'flowchart LR\n  a --> b', 'shop-team'],
    ]);

    // Same result as reading the working tree at that commit.
    const head = await discoverProjectAtRevision(dir, 'HEAD');
    expect(head.diagrams).toEqual((await discoverProject(dir)).diagrams);
  });

  it('applies ignore patterns and skips hidden and ignored directories', async () => {
    await write('a.mmd', 'flowchart LR\n  a --> b');
    await write('drafts/b.mmd', 'flowchart LR\n  a --> b');
    await write('.hidden/c.mmd', 'flowchart LR\n  a --> b');
    await write('node_modules/d.mmd', 'flowchart LR\n  a --> b');
    await write('x/e.wip.mmd', 'flowchart LR\n  a --> b');
    commit('first');

    const project = await discoverProjectAtRevision(root, 'HEAD', {
      ignore: ['drafts', '*.wip.mmd'],
    });
    expect(project.diagrams.map((d) => d.path)).toEqual(['a.mmd']);
  });

  it('returns an empty project when the directory did not exist yet', async () => {
    await write('README.md', '# hello');
    const first = commit('first');
    await write('docs/a.mmd', 'flowchart LR\n  a --> b');
    commit('second');

    const project = await discoverProjectAtRevision(join(root, 'docs'), first);
    expect(project.diagrams).toEqual([]);
  });

  it('reads included files as they were at the commit, also ignored ones', async () => {
    await write('docs/a.puml', '@startuml\n!include parts/people.iuml\n@enduml');
    await write('docs/parts/people.iuml', 'actor Ada');
    const first = commit('first');
    await write('docs/parts/people.iuml', 'actor Grace');
    commit('second');

    const at = await discoverProjectAtRevision(join(root, 'docs'), first, { ignore: ['parts'] });
    expect(at.diagrams.map((d) => d.code)).toEqual(['@startuml\nactor Ada\n@enduml']);
    const now = await discoverProject(join(root, 'docs'), { ignore: ['parts'] });
    expect(now.diagrams.map((d) => d.code)).toEqual(['@startuml\nactor Grace\n@enduml']);
  });

  it('rejects a revision that is not a commit', async () => {
    await write('a.mmd', 'flowchart LR\n  a --> b');
    commit('first');
    await expect(discoverProjectAtRevision(root, 'no-such-branch')).rejects.toThrow(
      'Not a commit in this repository: no-such-branch',
    );
  });
});

describe('mergeBase', () => {
  it('finds where a branch started', async () => {
    await write('a.mmd', 'flowchart LR\n  a --> b');
    const start = commit('first');
    git('checkout', '-q', '-b', 'feature');
    await write('a.mmd', 'flowchart LR\n  a --> c');
    commit('on feature');
    git('checkout', '-q', 'main');
    await write('b.mmd', 'flowchart LR\n  a --> b');
    commit('on main');

    expect(await mergeBase(root, 'main', 'feature')).toBe(start);
  });
});

describe('listCommits', () => {
  it('lists what head has and base has not, newest first, optionally for some paths', async () => {
    await write('a.txt', '1');
    const base = commit('first');
    await write('docs/a.mmd', 'flowchart LR\n  a --> b');
    commit('PAY-1: add a diagram\n\nWith a body.');
    await write('b.txt', '2');
    commit('unrelated');

    const commits = await listCommits(root, base, 'HEAD');
    expect(commits.map((c) => [c.message, c.author])).toEqual([
      ['unrelated', 'Ada'],
      ['PAY-1: add a diagram\n\nWith a body.', 'Ada'],
    ]);
    expect(commits[0]?.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(commits[0]?.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await listCommits(root, base, 'HEAD', { paths: ['docs'] })).length).toBe(1);
  });
});
