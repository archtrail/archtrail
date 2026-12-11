import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildProjectModel,
  type DiagramSource,
  mentionedElements,
  parseDecision,
  readDecisions,
} from '../src/index.js';

describe('parseDecision', () => {
  it('reads adr-tools records', () => {
    const decision = parseDecision(
      '0002-use-kafka.md',
      [
        '# 2. Use Kafka for order events',
        '',
        'Date: 2026-01-02',
        '',
        '## Status',
        '',
        'Superseded by [5. Use NATS](0005-use-nats.md)',
        '',
        '## Context',
        '',
        'Order Service publishes events.',
      ].join('\n'),
    );
    expect(decision).toMatchObject({
      id: 'adr-0002',
      number: 2,
      title: 'Use Kafka for order events',
      status: 'superseded by 5. Use NATS',
      date: '2026-01-02',
      path: '0002-use-kafka.md',
      diagramPaths: [],
    });
    expect(decision?.body).toMatch(/^Date: 2026-01-02\n/);
  });

  it('reads MADR front matter', () => {
    const decision = parseDecision(
      'adr-0007-postgres.md',
      [
        '---',
        'status: accepted',
        'date: 2026-03-04',
        'decision-makers: [Ada, Linus]',
        'diagrams: [platform/context.puml]',
        '---',
        '# Store orders in PostgreSQL',
        '',
        '## Context and Problem Statement',
      ].join('\n'),
    );
    expect(decision).toMatchObject({
      id: 'adr-0007',
      number: 7,
      title: 'Store orders in PostgreSQL',
      status: 'accepted',
      date: '2026-03-04',
      deciders: ['Ada', 'Linus'],
      diagramPaths: ['platform/context.puml'],
    });
  });

  it('writes a known status in lower case and keeps any other as written', () => {
    const status = (text: string) =>
      parseDecision(
        'a.md',
        `# A

Status: ${text}
`,
        () => {},
      )?.status;
    expect(status('Accepted')).toBe('accepted');
    expect(status('DEPRECATED')).toBe('deprecated');
    expect(status('Superseded by [ADR-0005](0005-b.md)')).toBe('superseded by ADR-0005');
    expect(status('On hold')).toBe('On hold');
  });

  it('reads MADR 2 status lines', () => {
    const decision = parseDecision(
      'use-markdown.md',
      '# Use Markdown\n\n* Status: proposed\n* Deciders: Ada, Linus\n* Date: 2026-05-06\n',
    );
    expect(decision).toMatchObject({
      id: 'use-markdown',
      title: 'Use Markdown',
      status: 'proposed',
      deciders: ['Ada', 'Linus'],
      date: '2026-05-06',
    });
    expect(decision).not.toHaveProperty('number');
  });

  it('skips files without a title, and reports broken front matter', () => {
    expect(parseDecision('notes.md', 'Just notes.')).toBeUndefined();
    const issues: string[] = [];
    expect(
      parseDecision('a.md', '---\nstatus: [\n---\n# A\n', (m) => issues.push(m)),
    ).toBeDefined();
    expect(issues).toEqual([expect.stringMatching(/^Invalid front matter/)]);
  });
});

describe('readDecisions', () => {
  let root: string;
  const write = async (path: string, content: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  };
  const diagram = (path: string): DiagramSource => ({
    id: path.replace(/[^a-z]+/g, '-'),
    title: path,
    format: 'mermaid',
    path,
    category: 'general',
    code: 'flowchart LR\n  a --> b',
  });
  const diagrams = [diagram('payments/checkout.mmd'), diagram('platform/context.mmd')];

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'archtrail-adr-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('reads every record, sorted by number, and links the diagrams they point to', async () => {
    await write('docs/adr/0010-later.md', '# 10. Later\n');
    await write(
      'docs/adr/0002-checkout.md',
      '# 2. Checkout\r\n\r\nSee [the checkout](../architecture/payments/checkout.mmd#flow) and [docs](https://example.com/x.mmd).\r\nLater: [10](0010-later.md), [src](../../src/a.ts).\r\n',
    );
    await write(
      'docs/adr/sub/0003-context.md',
      '---\ndiagrams: [platform/context.mmd, gone.mmd]\n---\n# Context\n',
    );
    await write('docs/adr/README.md', '# Decisions\n');
    await write('docs/adr/template.md', '# Title\n');
    await write('docs/adr/notes.md', 'no title');

    const sourceDir = join(root, 'docs/architecture');
    const { decisions, issues } = await readDecisions(join(root, 'docs/adr'), {
      sourceDir,
      diagrams,
    });

    expect(decisions.map((d) => [d.id, d.path, d.diagrams])).toEqual([
      ['adr-0002', '0002-checkout.md', ['payments-checkout-mmd']],
      ['adr-0003', 'sub/0003-context.md', ['platform-context-mmd']],
      ['adr-0010', '0010-later.md', []],
    ]);
    expect(decisions[0]?.links).toEqual({
      '../architecture/payments/checkout.mmd': '../d/payments-checkout-mmd.html',
      '0010-later.md': 'adr-0010.html',
    });
    expect(decisions[0]?.body).not.toContain('\r');
    expect(issues).toEqual([
      {
        severity: 'warning',
        rule: 'decision',
        path: '../adr/sub/0003-context.md',
        message:
          '"diagrams" names gone.mmd, which is not a diagram file. Paths are relative to the diagrams directory.',
      },
    ]);
  });

  it('links one diagram of a Markdown file when the anchor names its heading', async () => {
    const blocks = [
      { ...diagram('checkout.md'), id: 'checkout', title: 'Checkout sequence' },
      { ...diagram('checkout.md'), id: 'checkout-2', title: 'Order lifecycle' },
    ];
    await write(
      'adr/0001-a.md',
      '# A\n\n[seq](../checkout.md#checkout-sequence), [all](../checkout.md)\n',
    );
    await write('adr/0002-b.md', '# B\n\n[seq](../checkout.md#checkout-sequence)\n');
    const { decisions } = await readDecisions(join(root, 'adr'), {
      sourceDir: root,
      diagrams: blocks,
    });
    expect(decisions.map((d) => d.diagrams)).toEqual([['checkout', 'checkout-2'], ['checkout']]);
    expect(decisions[1]?.links).toEqual({
      '../checkout.md#checkout-sequence': '../d/checkout.html',
    });
  });

  it('keeps ids unique when two records share a number', async () => {
    await write('adr/0001-a.md', '# A\n');
    await write('adr/0001-b.md', '# B\n');
    const { decisions } = await readDecisions(join(root, 'adr'), { sourceDir: root, diagrams });
    expect(decisions.map((d) => d.id)).toEqual(['adr-0001', 'adr-0001-2']);
  });
});

describe('mentionedElements', () => {
  it('finds elements named in the text, as whole words, by any of their names', () => {
    const model = buildProjectModel([
      {
        id: 'a',
        title: 'a',
        format: 'mermaid',
        path: 'a.mmd',
        category: 'general',
        code: 'flowchart LR\n  o[Order Service] --> db[(Orders DB)]\n  w[Web] --> o',
      },
      {
        id: 'b',
        title: 'b',
        format: 'mermaid',
        path: 'b.mmd',
        category: 'general',
        code: 'flowchart LR\n  db[(orders db)] --> x[UI]',
      },
    ]);
    expect(
      mentionedElements(
        { title: 'Split the ORDERS DB', body: 'The order service owns it. Webhooks are out.' },
        model.elements,
      ),
    ).toEqual(['order-service', 'orders-db']);
  });
});
