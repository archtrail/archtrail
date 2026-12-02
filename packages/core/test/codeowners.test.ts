import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  discoverProject,
  discoverProjectAtRevision,
  ownersOf,
  parseCodeOwners,
} from '../src/index.js';

describe('ownersOf', () => {
  const rules = parseCodeOwners(
    [
      '# comment',
      '*                  @acme/everyone',
      '*.puml             @acme/plantuml   # inline comment',
      '/docs/             @acme/docs',
      'docs/architecture/payments/ @acme/payments @alice',
      'apps/**/arch.mmd   @acme/apps',
      'notes/*            @acme/notes',
      'logs               @acme/logs',
      '/build/legacy.mmd',
      '!negated           @nobody',
    ].join('\n'),
  );

  it.each([
    ['README.md', ['@acme/everyone']],
    ['src/flow.puml', ['@acme/plantuml']],
    ['docs/flow.puml', ['@acme/docs']],
    ['docs/architecture/payments/flow.mmd', ['@acme/payments', '@alice']],
    ['docs/architecture/payments/deep/flow.mmd', ['@acme/payments', '@alice']],
    ['apps/arch.mmd', ['@acme/apps']],
    ['apps/web/x/arch.mmd', ['@acme/apps']],
    ['notes/a.mmd', ['@acme/notes']],
    ['notes/deep/a.mmd', ['@acme/everyone']],
    ['src/logs/a.mmd', ['@acme/logs']],
    ['build/legacy.mmd', []],
  ])('%s → %j', (path, owners) => {
    expect(ownersOf(rules, path)).toEqual(owners);
  });

  it('skips patterns GitHub does not support', () => {
    expect(rules.map((rule) => rule.pattern)).not.toContain('!negated');
  });
});

describe('CODEOWNERS as the owner fallback', () => {
  let root: string;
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
    execFileSync('git', args, { cwd: root, env: GIT_ENV, encoding: 'utf8' }).trim();
  const write = async (path: string, content: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  };

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'archtrail-codeowners-'));
    git('init', '-q', '-b', 'main');
    await write('.github/CODEOWNERS', '/docs/arch/pay/ @acme/payments\n');
    await write('docs/arch/pay/flow.mmd', 'flowchart LR\n  a --> b');
    await write('docs/arch/shop/flow.mmd', 'flowchart LR\n  a --> b');
    await write('docs/arch/shop/architecture.yml', 'owner: shop-team\n');
    await write('docs/arch/other.mmd', 'flowchart LR\n  a --> b');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const owners = (project: Awaited<ReturnType<typeof discoverProject>>) =>
    project.diagrams.map((d) => [d.path, d.metadata?.owner]);

  it('fills in owners that architecture.yml does not give', async () => {
    const dir = join(root, 'docs/arch');
    expect(owners(await discoverProject(dir))).toEqual([
      ['other.mmd', undefined],
      ['pay/flow.mmd', '@acme/payments'],
      ['shop/flow.mmd', 'shop-team'],
    ]);
    expect(owners(await discoverProject(dir, { codeOwners: false }))[1]).toEqual([
      'pay/flow.mmd',
      undefined,
    ]);
  });

  it('reads CODEOWNERS as it was at a revision', async () => {
    git('add', '-A');
    git('commit', '-q', '-m', 'first');
    await write('.github/CODEOWNERS', '* @acme/everyone\n');
    const project = await discoverProjectAtRevision(join(root, 'docs/arch'), 'HEAD');
    expect(owners(project)[1]).toEqual(['pay/flow.mmd', '@acme/payments']);
  });
});
