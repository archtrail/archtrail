import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverDiagrams, readDiagramHistory } from '../src/index.js';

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

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' });
}

async function write(relPath: string, content: string): Promise<void> {
  const file = join(root, relPath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

let clock = 0;
function commit(message: string): string {
  clock += 1;
  const date = `2026-01-${String(clock).padStart(2, '0')}T10:00:00Z`;
  git(root, 'add', '-A');
  execFileSync('git', ['commit', '-q', '-m', message], {
    cwd: root,
    env: { ...GIT_ENV, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
  return git(root, 'rev-parse', 'HEAD').trim();
}

async function history() {
  const diagrams = await discoverDiagrams(root);
  const result = await readDiagramHistory(root, diagrams);
  return { diagrams, ...result };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'archtrail-history-'));
  git(root, 'init', '-q', '-b', 'main');
  clock = 0;
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('readDiagramHistory', () => {
  it('lists every version, newest first, with commit details', async () => {
    await write('flow.mmd', 'flowchart LR\n  A --> B');
    const first = commit('feat: first flow');
    await write('flow.mmd', 'flowchart LR\n  A --> B --> C');
    const second = commit('feat: add C\n\nLonger body.');

    const { status, warning, versions } = await history();

    expect(status).toBe('complete');
    expect(warning).toBeUndefined();
    expect(versions.get('flow-mmd')).toEqual([
      {
        commit: second,
        date: '2026-01-02T10:00:00+00:00',
        author: 'Ada',
        subject: 'feat: add C',
        code: 'flowchart LR\n  A --> B --> C',
      },
      {
        commit: first,
        date: '2026-01-01T10:00:00+00:00',
        author: 'Ada',
        subject: 'feat: first flow',
        code: 'flowchart LR\n  A --> B',
      },
    ]);
  });

  it('skips commits that did not change the diagram code', async () => {
    await write('flow.mmd', 'flowchart LR\n  A --> B');
    commit('first');
    await write('flow.mmd', 'flowchart LR\n  A --> B\n\n'); // whitespace only, same code
    commit('reformat');
    await write('flow.mmd', 'flowchart LR\n  A --> C');
    commit('change');

    const { versions } = await history();

    expect(versions.get('flow-mmd')?.map((v) => v.subject)).toEqual(['change', 'first']);
  });

  it('follows renames', async () => {
    await write('old/context.puml', '@startuml\nA -> B\n@enduml');
    commit('add');
    git(root, 'mv', 'old', 'new');
    commit('move');
    await write('new/context.puml', '@startuml\nA -> C\n@enduml');
    commit('edit');

    const { versions } = await history();

    expect(versions.get('new-context-puml')?.map((v) => v.subject)).toEqual(['edit', 'add']);
  });

  it('tracks Markdown blocks separately, by position', async () => {
    await write('doc.md', '# One\n```mermaid\nflowchart LR\n  A\n```\n');
    commit('first block');
    await write(
      'doc.md',
      '# One\n```mermaid\nflowchart LR\n  A\n```\n# Two\n```plantuml\n@startuml\nX\n@enduml\n```\n',
    );
    commit('second block');
    await write(
      'doc.md',
      '# One\n```mermaid\nflowchart LR\n  A --> Z\n```\n# Two\n```plantuml\n@startuml\nX\n@enduml\n```\n',
    );
    commit('edit first');

    const { versions } = await history();

    expect(versions.get('doc-md')?.map((v) => v.subject)).toEqual(['edit first', 'first block']);
    expect(versions.get('doc-md-2')?.map((v) => v.subject)).toEqual(['second block']);
  });

  it('reads files whose content is not ASCII', async () => {
    await write('flow.mmd', 'flowchart LR\n  A[Plată] --> B[Façade 🚀]');
    commit('unicode');

    const { versions } = await history();

    expect(versions.get('flow-mmd')?.[0]?.code).toBe('flowchart LR\n  A[Plată] --> B[Façade 🚀]');
  });

  it('works when the diagrams directory is inside the repository', async () => {
    await write('docs/architecture/flow.mmd', 'flowchart LR');
    commit('add');

    const dir = join(root, 'docs', 'architecture');
    const result = await readDiagramHistory(dir, await discoverDiagrams(dir));

    expect(result.versions.get('flow-mmd')?.map((v) => v.subject)).toEqual(['add']);
  });

  it('returns an empty list for diagrams that were never committed', async () => {
    await write('committed.mmd', 'flowchart LR');
    commit('add');
    await write('draft.mmd', 'flowchart TD');

    const { status, versions } = await history();

    expect(status).toBe('complete');
    expect(versions.get('draft-mmd')).toEqual([]);
    expect(versions.get('committed-mmd')).toHaveLength(1);
  });

  it('reports a shallow clone', async () => {
    await write('flow.mmd', 'flowchart LR\n  A');
    commit('one');
    await write('flow.mmd', 'flowchart LR\n  B');
    commit('two');

    const clone = await mkdtemp(join(tmpdir(), 'archtrail-shallow-'));
    try {
      git(clone, 'clone', '-q', '--depth', '1', pathToFileURL(root).href, '.');
      const result = await readDiagramHistory(clone, await discoverDiagrams(clone));

      expect(result.status).toBe('shallow');
      expect(result.warning).toContain('fetch-depth: 0');
      expect(result.versions.get('flow-mmd')?.map((v) => v.subject)).toEqual(['two']);
    } finally {
      await rm(clone, { recursive: true, force: true });
    }
  });

  it('is unavailable outside a git repository', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'archtrail-plain-'));
    try {
      await writeFile(join(plain, 'flow.mmd'), 'flowchart LR');
      const diagrams = await discoverDiagrams(plain);
      const result = await readDiagramHistory(plain, diagrams);

      expect(result.status).toBe('unavailable');
      expect(result.warning).toContain('not inside a git repository');
      expect(result.versions.get('flow-mmd')).toEqual([]);
    } finally {
      await rm(plain, { recursive: true, force: true });
    }
  });

  it('is unavailable when git cannot be started', async () => {
    await write('flow.mmd', 'flowchart LR');
    const diagrams = await discoverDiagrams(root);

    const result = await readDiagramHistory(root, diagrams, {
      gitBinary: 'archtrail-no-such-git',
    });

    expect(result.status).toBe('unavailable');
  });
});
