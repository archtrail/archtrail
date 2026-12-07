import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Decision, DiagramSource } from '@archtrail/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildSite } from '../src/index.js';
import { renderMarkdown } from '../src/markdown.js';

let outDir: string;

beforeEach(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'archtrail-decisions-'));
});

afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

const read = (path: string) => readFile(join(outDir, path), 'utf8');

const checkout: DiagramSource = {
  id: 'checkout',
  title: 'Checkout',
  format: 'mermaid',
  path: 'payments/checkout.mmd',
  category: 'payments',
  code: 'flowchart LR\n  web[Web App] --> pay[Payment Service]\n  pay --> db[(Orders DB)]',
};
const context: DiagramSource = {
  ...checkout,
  id: 'context',
  title: 'Context',
  path: 'platform/context.mmd',
  category: 'platform',
  code: 'flowchart LR\n  web[Web App] --> api[API]',
};

const decision = (overrides: Partial<Decision>): Decision => ({
  id: 'adr-0001',
  number: 1,
  title: 'Use PostgreSQL',
  status: 'Accepted',
  date: '2026-01-02',
  path: '0001-use-postgresql.md',
  file: '/repo/docs/adr/0001-use-postgresql.md',
  body: '',
  diagrams: [],
  links: {},
  ...overrides,
});

const decisions = [
  decision({
    body: '## Context\n\nThe Payment Service needs [a store](../architecture/payments/checkout.mmd).\n\nSee [later](0002-split.md#why).',
    diagrams: ['checkout'],
    links: {
      '../architecture/payments/checkout.mmd': '../d/checkout.html',
      '0002-split.md': 'adr-0002.html',
    },
  }),
  decision({
    id: 'adr-0002',
    number: 2,
    title: 'Split the Orders DB',
    status: 'Superseded by 3. Keep it',
    path: '0002-split.md',
    body: 'Nothing about diagrams.',
  }),
];

describe('buildSite with decisions', () => {
  const build = () => buildSite({ diagrams: [checkout, context], outDir, decisions });

  it('writes a page per decision and a list of them', async () => {
    const result = await build();
    expect(result.decisions).toBe(2);
    expect((await readdir(join(outDir, 'adr'))).sort()).toEqual(['adr-0001.html', 'adr-0002.html']);

    const list = await read('decisions.html');
    expect([...list.matchAll(/class="decision-title">([^<]*)</g)].map((m) => m[1])).toEqual([
      'Use PostgreSQL',
      'Split the Orders DB',
    ]);
    expect(list).toContain('<span class="status" data-status="accepted">Accepted</span>');
    // Lists show the kind; the whole status is a tooltip, and on the decision's page.
    expect(list).toContain(
      '<span class="status" data-status="superseded" title="Superseded by 3. Keep it">Superseded</span>',
    );
    expect(await read('adr/adr-0002.html')).toContain(
      '<span class="status" data-status="superseded">Superseded by 3. Keep it</span>',
    );
    expect(await read('index.html')).toContain(
      '<a class="tab" href="decisions.html">Decisions <span class="count">2</span></a>',
    );
  });

  it('renders the record, with links to diagrams and other decisions', async () => {
    await build();
    const page = await read('adr/adr-0001.html');
    expect(page).toContain('<h1>Use PostgreSQL</h1>');
    expect(page).toContain('<span class="decision-number">ADR-0001</span>');
    expect(page).toContain('<h2 id="context">Context</h2>');
    expect(page).toContain('<a href="../d/checkout.html">a store</a>');
    expect(page).toContain('<a href="adr-0002.html#why">later</a>');
    // The linked diagram, and the element it names.
    expect(page).toContain(
      '<a href="../d/checkout.html">\n          <span class="card-sheet">A-101</span>',
    );
    expect(page).toContain('href="../e/payment-service.html"');
  });

  it('links decisions from the diagrams they link to and the elements they name', async () => {
    await build();
    const checkoutPage = await read('d/checkout.html');
    expect(checkoutPage).toContain('data-action="decisions"');
    const links = (page: string) =>
      [...page.matchAll(/class="decision-link" href="([^"]+)"/g)].map((m) => m[1]);
    // Linked, then naming one of its elements (Orders DB).
    expect(links(checkoutPage)).toEqual(['../adr/adr-0001.html', '../adr/adr-0002.html']);
    expect(checkoutPage).toContain('Naming its elements');
    expect(await read('d/context.html')).not.toContain('data-action="decisions"');

    expect(links(await read('e/orders-db.html'))).toEqual(['../adr/adr-0002.html']);
    expect(await read('e/web-app.html')).not.toContain('decision-link');
  });

  it('lists decisions in the manifest', async () => {
    await build();
    const manifest = JSON.parse(await read('architecture.json'));
    expect(manifest.decisions[0]).toEqual({
      id: 'adr-0001',
      number: 1,
      title: 'Use PostgreSQL',
      status: 'Accepted',
      date: '2026-01-02',
      path: '0001-use-postgresql.md',
      page: 'adr/adr-0001.html',
      diagrams: ['checkout'],
      elements: ['payment-service'],
    });
  });

  it('writes no decision pages without decisions', async () => {
    await buildSite({ diagrams: [checkout], outDir });
    expect(await readdir(outDir)).not.toContain('adr');
    expect(await readdir(outDir)).not.toContain('decisions.html');
  });
});

describe('renderMarkdown', () => {
  it('shows raw HTML as text and keeps only safe links', () => {
    const html = renderMarkdown(
      [
        '<script>alert(1)</script>',
        '',
        '[web](https://example.com) [mail](mailto:a@b.c) [top](#top)',
        '[js](javascript:alert(1)) [file](../../src/app.ts) [proto](//evil.com)',
        '![diagram](img.png) **bold**',
      ].join('\n'),
      {},
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<a href="https://example.com">web</a>');
    expect(html).toContain('<a href="mailto:a@b.c">mail</a>');
    expect(html).toContain('<a href="#top">top</a>');
    expect(html).toContain('<span class="dead-link">js</span>');
    expect(html).toContain('<span class="dead-link">file</span>');
    expect(html).toContain('<span class="dead-link">proto</span>');
    expect(html).toContain('<span class="image-alt">[diagram]</span>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).not.toMatch(/href="(?:javascript|\/\/)/);
  });

  it('escapes link titles and text', () => {
    const html = renderMarkdown('[a "b" <c>](https://x.y "t\\"><img>")', {});
    expect(html).not.toContain('<img>');
    expect(html).not.toContain('<c>');
  });
});

describe('decision pages', () => {
  it('leave out of the text what the header shows', async () => {
    await buildSite({
      diagrams: [checkout],
      outDir,
      decisions: [
        decision({
          status: 'Accepted',
          body: 'Date: 2026-01-02\n\n## Status\n\nAccepted\n\n## Context\n\nWhy.\n',
        }),
        decision({
          id: 'adr-0002',
          status: 'Superseded by 3. Use X',
          body: '## Status\n\nSuperseded by [3. Use X](0003-x.md)\n\nSupersedes [1](0001-a.md)\n',
        }),
        decision({
          id: 'adr-0003',
          status: 'proposed',
          body: '* Status: proposed\n* Deciders: Ada\n* Date: 2026-01-02\n\nText.\n',
        }),
      ],
    });
    const record = async (id: string) =>
      /<article class="record">([\s\S]*?)<\/article>/.exec(await read(`adr/${id}.html`))?.[1] ?? '';
    expect(await record('adr-0001')).toBe('<h2 id="context">Context</h2>\n<p>Why.</p>\n');
    expect(await record('adr-0002')).toBe(
      '<h2 id="status">Status</h2>\n<p>Supersedes <span class="dead-link">1</span></p>\n',
    );
    expect(await record('adr-0003')).toBe('<p>Text.</p>\n');
  });
});
