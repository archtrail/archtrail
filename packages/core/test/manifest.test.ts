import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import {
  buildProjectModel,
  createManifest,
  type DiagramSource,
  type DiagramVersion,
  MANIFEST_SCHEMA_URL,
  MANIFEST_SCHEMA_VERSION,
  type Manifest,
} from '../src/index.js';

const schema = JSON.parse(
  readFileSync(new URL('../schema/architecture.schema.json', import.meta.url), 'utf8'),
);
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats.default(ajv);
const validateSchema = ajv.compile(schema);
/** Schema errors of a manifest, after a JSON round trip, as `path message`. */
const schemaErrors = (manifest: Manifest) => {
  validateSchema(JSON.parse(JSON.stringify(manifest)));
  return (validateSchema.errors ?? []).map((error) => `${error.instancePath} ${error.message}`);
};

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
      $schema: MANIFEST_SCHEMA_URL,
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

  it('adds the merged model: elements, relations and a summary per diagram', () => {
    const diagrams = [
      diagram({ code: 'flowchart LR\n  web[Web App] -->|HTTPS| api[API]\n  ??? nonsense' }),
      diagram({
        id: 'seq',
        path: 'seq.mmd',
        code: 'sequenceDiagram\n  Web App->>API: GET /orders',
      }),
      diagram({ id: 'plan', path: 'plan.mmd', code: 'gantt\n  title Plan' }),
    ];
    const manifest = createManifest({
      diagrams,
      title: 'Acme',
      generatorVersion: '0.3.0',
      model: buildProjectModel(diagrams),
    });

    expect(manifest.diagrams.map((d) => d.model)).toEqual([
      { supported: true, elements: ['web-app', 'api'], skipped: 1 },
      { supported: true, elements: ['web-app', 'api'], skipped: 0 },
      {
        supported: false,
        reason: expect.stringContaining('gantt'),
      },
    ]);
    expect(manifest.elements).toEqual([
      {
        key: 'api',
        label: 'API',
        kind: 'element',
        diagrams: [
          { id: 'flow', line: 2 },
          { id: 'seq', line: 2 },
        ],
      },
      {
        key: 'web-app',
        label: 'Web App',
        kind: 'element',
        diagrams: [
          { id: 'flow', line: 2 },
          { id: 'seq', line: 2 },
        ],
      },
    ]);
    expect(manifest.relations).toEqual([
      {
        from: 'web-app',
        to: 'api',
        diagrams: [
          { id: 'flow', line: 2, label: 'HTTPS' },
          { id: 'seq', line: 2, label: 'GET /orders' },
        ],
      },
    ]);
  });
});

describe('architecture.schema.json', () => {
  it('accepts manifests with every optional field', () => {
    const diagrams = [
      diagram({ metadata: { owner: 'payments-team', domain: 'payments', tags: ['pci'] } }),
      diagram({ id: 'plan', code: 'gantt\n  title Plan' }),
      diagram({
        id: 'ctx',
        format: 'plantuml',
        code: '@startuml\n!include <C4/C4_Container>\nContainer(api, "API", "Go", "Serves orders")\nRel(api, db, "Reads", "SQL")\n@enduml',
      }),
    ];
    const manifest = createManifest({
      diagrams,
      title: 'Acme',
      generatorVersion: '0.3.0',
      repository: { url: 'https://github.com/acme/shop', commit: 'abc', branch: 'main' },
      history: new Map([['flow', [version('c1', 'First')]]]),
      model: buildProjectModel(diagrams),
      decisions: [
        {
          id: 'adr-0001',
          number: 1,
          title: 'Write the API in Go',
          status: 'Accepted',
          date: '2026-01-02',
          deciders: ['Ada'],
          path: '0001-go.md',
          file: '/repo/docs/adr/0001-go.md',
          body: 'The API serves orders.',
          diagrams: ['ctx'],
          links: {},
        },
      ],
    });
    expect(manifest.elements?.some((e) => e.technology && e.description)).toBe(true);
    expect(manifest.decisions).toEqual([
      {
        id: 'adr-0001',
        number: 1,
        title: 'Write the API in Go',
        status: 'Accepted',
        date: '2026-01-02',
        deciders: ['Ada'],
        path: '0001-go.md',
        page: 'adr/adr-0001.html',
        diagrams: ['ctx'],
        elements: ['api'],
      },
    ]);
    expect(schemaErrors(manifest)).toEqual([]);
    expect(
      schemaErrors(createManifest({ diagrams: [], title: 'Empty', generatorVersion: '0.3.0' })),
    ).toEqual([]);
  });

  it('rejects manifests that break it', () => {
    const manifest = createManifest({
      diagrams: [diagram()],
      title: 'Acme',
      generatorVersion: '0.3.0',
      model: buildProjectModel([diagram()]),
    });
    expect(
      schemaErrors({
        ...manifest,
        schemaVersion: 2 as 1,
        elements: [{ key: 'Not A Key', label: 'x', kind: 'element', diagrams: [] }],
      }),
    ).toEqual([
      '/schemaVersion must be equal to constant',
      '/elements/0/key must match pattern "^[a-z0-9]+(-[a-z0-9]+)*$"',
      '/elements/0/diagrams must NOT have fewer than 1 items',
    ]);
  });

  it('is the schema the manifest points to', () => {
    expect(schema.$id).toBe(MANIFEST_SCHEMA_URL);
  });
});
