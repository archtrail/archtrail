import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverDiagrams } from '../src/index.js';

let root: string;

async function write(relPath: string, content: string): Promise<void> {
  const file = join(root, relPath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'archtrail-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('discoverDiagrams', () => {
  it('finds diagrams recursively, sorted by path', async () => {
    await write('payments/flow.mmd', 'flowchart TD');
    await write('auth/context.puml', '@startuml\n@enduml');
    await write('overview.md', '## Overview\n```mermaid\nflowchart LR\n```');
    await write('notes.txt', 'ignored');
    await write('README.md', '# No diagrams');

    const diagrams = await discoverDiagrams(root);

    expect(diagrams.map((d) => [d.path, d.category])).toEqual([
      ['auth/context.puml', 'auth'],
      ['overview.md', 'general'],
      ['payments/flow.mmd', 'payments'],
    ]);
  });

  it('skips files and directories matching ignore patterns', async () => {
    await write('payments/flow.mmd', 'flowchart TD');
    await write('payments/flow.wip.mmd', 'flowchart TD');
    await write('payments/drafts/idea.mmd', 'flowchart TD');
    await write('legacy/old.mmd', 'flowchart TD');
    await write('auth/legacy/kept.mmd', 'flowchart TD');

    const diagrams = await discoverDiagrams(root, {
      ignore: ['*.wip.mmd', 'drafts/', '/legacy/**'],
    });

    expect(diagrams.map((d) => d.path)).toEqual(['auth/legacy/kept.mmd', 'payments/flow.mmd']);
  });

  it('skips hidden and ignored directories', async () => {
    await write('.git/x.mmd', 'flowchart TD');
    await write('node_modules/pkg/x.mmd', 'flowchart TD');
    await write('custom/x.mmd', 'flowchart TD');
    await write('kept/x.mmd', 'flowchart TD');

    expect((await discoverDiagrams(root)).map((d) => d.path)).toEqual([
      'custom/x.mmd',
      'kept/x.mmd',
    ]);
    expect((await discoverDiagrams(root, { ignoreDirs: ['custom'] })).map((d) => d.path)).toEqual([
      'kept/x.mmd',
      'node_modules/pkg/x.mmd',
    ]);
  });

  it('gives files that share a name their extension in the id', async () => {
    await write('api.mmd', 'flowchart TD');
    await write('api.puml', '@startuml\n@enduml');

    expect((await discoverDiagrams(root)).map((d) => d.id)).toEqual(['api-mmd', 'api-puml']);
  });

  it('keeps the ids of files when another one with the same name is added', async () => {
    await write('api.d2', 'a -> b');
    await write('api.puml', '@startuml\n@enduml');
    const before = await discoverDiagrams(root);
    await write('api.mmd', 'flowchart TD');
    await write('api.md', '# Api\n\n```mermaid\nflowchart TD\n```\n');
    const after = new Map((await discoverDiagrams(root)).map((d) => [d.path, d.id]));
    for (const diagram of before) expect(after.get(diagram.path)).toBe(diagram.id);
  });

  it('makes ids unique when paths only differ in punctuation', async () => {
    await write('a-b.mmd', 'flowchart TD');
    await write('a/b.mmd', 'flowchart TD');

    expect((await discoverDiagrams(root)).map((d) => d.id)).toEqual(['a-b-mmd', 'a-b-mmd-2']);
  });

  it('reports a missing root directory clearly', async () => {
    await expect(discoverDiagrams(join(root, 'missing'))).rejects.toThrow(
      /Diagrams directory not found/,
    );
  });
});
