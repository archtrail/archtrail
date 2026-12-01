import { describe, expect, it } from 'vitest';
import {
  createManifest,
  type DiagramSource,
  type DiagramVersion,
  MANIFEST_SCHEMA_VERSION,
} from '../src/index.js';

const diagram = (overrides: Partial<DiagramSource> = {}): DiagramSource => ({
  id: 'flow',
  title: 'Flow',
  format: 'mermaid',
  path: 'payments/flow.mmd',
  category: 'payments',
  code: 'flowchart TD\n  A-->B',
  ...overrides,
});

const version = (commit: string, subject: string): DiagramVersion => ({
  commit,
  date: '2026-01-02T10:00:00Z',
  author: 'Ada',
  subject,
  code: 'flowchart TD',
});

const generatedAt = new Date('2026-02-03T04:05:06Z');

describe('createManifest', () => {
  it('describes each diagram without its source code', () => {
    const manifest = createManifest({
      diagrams: [diagram()],
      title: 'Acme',
      generatorVersion: '0.2.0',
      generatedAt,
    });

    expect(manifest).toEqual({
      schemaVersion: MANIFEST_SCHEMA_VERSION,
      generator: { name: 'archtrail', version: '0.2.0' },
      generatedAt: '2026-02-03T04:05:06.000Z',
      title: 'Acme',
      diagrams: [
        {
          id: 'flow',
          title: 'Flow',
          format: 'mermaid',
          path: 'payments/flow.mmd',
          category: 'payments',
          page: 'd/flow.html',
        },
      ],
    });
  });

  it('includes metadata and repository info', () => {
    const metadata = { owner: 'payments-team', domain: 'payments', tags: ['pci'] };
    const repository = { url: 'https://github.com/acme/shop', commit: 'abc', branch: 'main' };
    const manifest = createManifest({
      diagrams: [diagram({ metadata })],
      title: 'Acme',
      generatorVersion: '0.2.0',
      repository,
    });

    expect(manifest.repository).toEqual(repository);
    expect(manifest.diagrams[0]).toMatchObject(metadata);
  });

  it('leaves out empty repository info', () => {
    const manifest = createManifest({
      diagrams: [],
      title: 'Acme',
      generatorVersion: '0.2.0',
      repository: {},
    });
    expect(manifest).not.toHaveProperty('repository');
  });

  it('summarises history with the newest version as the last change', () => {
    const history = new Map([
      ['flow', [version('c2', 'Add refunds'), version('c1', 'First draft')]],
      ['new', []],
    ]);
    const manifest = createManifest({
      diagrams: [diagram(), diagram({ id: 'new' }), diagram({ id: 'absent' })],
      title: 'Acme',
      generatorVersion: '0.2.0',
      history,
    });

    expect(manifest.diagrams.map((d) => d.history)).toEqual([
      {
        revisions: 2,
        lastChanged: {
          commit: 'c2',
          date: '2026-01-02T10:00:00Z',
          author: 'Ada',
          subject: 'Add refunds',
        },
      },
      { revisions: 0 },
      { revisions: 0 },
    ]);
  });

  it('omits history when it was not read', () => {
    const manifest = createManifest({
      diagrams: [diagram()],
      title: 'Acme',
      generatorVersion: '0.2.0',
    });
    expect(manifest.diagrams[0]).not.toHaveProperty('history');
  });
});
