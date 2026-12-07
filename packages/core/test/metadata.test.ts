import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverProject, parseDiagramFile, validateDiagrams } from '../src/index.js';

let root: string;

async function write(relPath: string, content: string): Promise<void> {
  const file = join(root, relPath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

const metadataOf = async () => {
  const { diagrams, issues } = await discoverProject(root);
  return {
    byPath: Object.fromEntries(diagrams.map((d) => [d.path, d.metadata])),
    issues: issues.map((issue) => `${issue.severity} ${issue.path}: ${issue.message}`),
  };
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'archtrail-meta-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('metadata', () => {
  it('applies architecture.yml to its directory and below, closest file winning', async () => {
    await write('architecture.yml', 'owner: platform-team\ntags: [core]\n');
    await write('payments/architecture.yml', 'owner: payments-team\ndomain: payments\n');
    await write('payments/flow.mmd', 'flowchart TD');
    await write('payments/refunds/refund.mmd', 'flowchart TD');
    await write('overview.mmd', 'flowchart TD');

    const { byPath, issues } = await metadataOf();

    expect(issues).toEqual([]);
    expect(byPath['overview.mmd']).toEqual({ owner: 'platform-team', tags: ['core'] });
    expect(byPath['payments/flow.mmd']).toEqual({
      owner: 'payments-team',
      domain: 'payments',
      tags: ['core'],
    });
    expect(byPath['payments/refunds/refund.mmd']).toEqual(byPath['payments/flow.mmd']);
  });

  it('applies per-file entries over directory defaults, and front matter over both', async () => {
    await write(
      'architecture.yml',
      [
        'owner: platform-team',
        'diagrams:',
        '  payments/refund.puml:',
        '    owner: refunds-team',
        '    tags: refunds',
        '  checkout.md:',
        '    domain: checkout',
      ].join('\n'),
    );
    await write('payments/refund.puml', '@startuml\n@enduml');
    await write(
      'checkout.md',
      '---\nowner: checkout-team\ntags: [web, web]\nlayout: wide\n---\n# Checkout\n```mermaid\nflowchart TD\n```\n',
    );

    const { byPath, issues } = await metadataOf();

    expect(issues).toEqual([]);
    expect(byPath['payments/refund.puml']).toEqual({ owner: 'refunds-team', tags: ['refunds'] });
    expect(byPath['checkout.md']).toEqual({
      owner: 'checkout-team',
      domain: 'checkout',
      tags: ['web'],
    });
  });

  it('leaves diagrams without metadata untouched', async () => {
    await write('flow.mmd', 'flowchart TD');
    const { diagrams } = await discoverProject(root);
    expect(diagrams[0]).not.toHaveProperty('metadata');
  });

  it('reports invalid metadata without stopping discovery', async () => {
    await write(
      'architecture.yml',
      'owner: [a, b]\nteam: x\ndiagrams:\n  gone.mmd:\n    owner: y\n',
    );
    await write('broken/architecture.yaml', 'owner: "unterminated\n');
    await write('broken/flow.mmd', 'flowchart TD');
    await write('list/architecture.yml', '- not a mapping\n');
    await write('notes.md', '---\nowner: [\n---\n```mermaid\nflowchart TD\n```\n');

    const { byPath, issues } = await metadataOf();

    expect(byPath['broken/flow.mmd']).toBeUndefined();
    expect(issues).toEqual([
      expect.stringMatching(/^error notes\.md: Invalid front matter/),
      'error architecture.yml: "owner" must be a non-empty string.',
      'error architecture.yml: Unknown key "team". Known keys: owner, domain, tags, diagrams, elements, system.',
      expect.stringMatching(/^error broken\/architecture\.yaml: Invalid YAML/),
      'error list/architecture.yml: Expected a mapping of keys to values.',
      'warning architecture.yml: "diagrams" names gone.mmd, which is not a diagram file in this directory.',
    ]);
  });

  it('reports invalid diagrams entries', async () => {
    await write('architecture.yml', 'diagrams: [a]\n');
    await write(
      'sub/architecture.yml',
      'diagrams:\n  a.mmd: owner-team\n  b.mmd:\n    tags: [1]\n',
    );
    await write('sub/b.mmd', 'flowchart TD');

    const { issues } = await metadataOf();

    expect(issues).toEqual([
      'error architecture.yml: "diagrams" must map file names to metadata.',
      'error sub/architecture.yml: "diagrams.a.mmd" must be a mapping with owner, domain, tags.',
      'error sub/architecture.yml: "diagrams.b.mmd.tags" must be a list of non-empty strings.',
    ]);
  });
});

describe('elements', () => {
  it('reads synonyms and distinct names from every architecture.yml, for the whole project', async () => {
    await write('architecture.yml', 'elements:\n  synonyms:\n    Orders DB: [PostgreSQL]\n');
    await write(
      'payments/architecture.yml',
      'owner: payments-team\nelements:\n  distinct:\n    - [Web App, Web API]\n',
    );
    await write('payments/flow.mmd', 'flowchart TD');
    const { diagrams, issues, identity } = await discoverProject(root);
    expect(issues).toEqual([]);
    expect(diagrams[0]?.metadata).toEqual({ owner: 'payments-team' });
    expect(identity.synonyms).toEqual(new Map([['postgresql', 'orders-db']]));
    expect(identity.distinct).toEqual(new Set(['web-api web-app']));
    expect(identity.groups.map((group) => group.path)).toEqual([
      'architecture.yml',
      'payments/architecture.yml',
    ]);
  });

  it('reports invalid and contradicting entries', async () => {
    await write(
      'architecture.yml',
      'elements:\n  synonyms:\n    Orders DB: [PostgreSQL]\n    Ledger: [PostgreSQL]\n  distinct: Web App\n',
    );
    await write('flow.mmd', 'flowchart TD');
    const { issues } = await discoverProject(root);
    expect(issues.map((issue) => `${issue.severity} ${issue.rule} ${issue.path}`)).toEqual([
      'error metadata architecture.yml',
      'error elements architecture.yml',
    ]);
  });

  it('is not a per-diagram key', async () => {
    await write('architecture.yml', 'diagrams:\n  flow.mmd:\n    elements: {}\n');
    await write('flow.mmd', 'flowchart TD');
    const { issues } = await metadataOf();
    expect(issues).toEqual([
      'error architecture.yml: Unknown key "diagrams.flow.mmd.elements". Known keys: owner, domain, tags.',
    ]);
  });
});

describe('Markdown front matter', () => {
  it('is not read as content: a comment in it is not a heading', () => {
    const [diagram] = parseDiagramFile(
      'a.md',
      '---\n# owned by payments\nowner: payments\n---\n```mermaid\nflowchart TD\n```\n',
    );
    expect(diagram?.title).toBe('a');
  });
});

describe('required metadata', () => {
  it('reports diagrams missing a required field', async () => {
    await write('architecture.yml', 'diagrams:\n  a.mmd:\n    owner: team-a\n    tags: []\n');
    await write('a.mmd', 'flowchart TD');
    await write('b.mmd', 'flowchart TD');
    const { diagrams } = await discoverProject(root);

    const issues = validateDiagrams(diagrams, { requiredMetadata: ['owner', 'tags'] });

    expect(issues.map((issue) => `${issue.path} ${issue.rule} ${issue.message}`)).toEqual([
      'a.mmd missing-metadata No tags. Set it in an architecture.yml file or, for Markdown, in the front matter.',
      'b.mmd missing-metadata No owner. Set it in an architecture.yml file or, for Markdown, in the front matter.',
      'b.mmd missing-metadata No tags. Set it in an architecture.yml file or, for Markdown, in the front matter.',
    ]);
  });
});
