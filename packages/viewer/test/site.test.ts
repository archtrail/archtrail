import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DiagramSource, DiagramVersion } from '@archtrail/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildSite, escapeHtml, type PlantUmlRenderer } from '../src/index.js';

let outDir: string;

beforeEach(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'archtrail-site-'));
});

afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

const diagram = (overrides: Partial<DiagramSource>): DiagramSource => ({
  id: 'flow',
  title: 'Flow',
  format: 'mermaid',
  path: 'flow.mmd',
  category: 'general',
  code: 'flowchart TD\n  A-->B',
  ...overrides,
});

const fakePlantUml: PlantUmlRenderer = {
  name: 'fake',
  render: async (code) => {
    if (code.includes('broken')) throw new Error('Syntax error on line 2');
    return '<svg xmlns="http://www.w3.org/2000/svg"><text>ok</text></svg>';
  },
};

const read = (path: string) => readFile(join(outDir, path), 'utf8');

describe('buildSite', () => {
  const diagrams = [
    diagram({
      id: 'payments-flow',
      title: 'Payment Flow',
      category: 'payments',
      path: 'payments/flow.mmd',
    }),
    diagram({
      id: 'platform-context',
      title: 'Platform Context',
      format: 'plantuml',
      category: 'platform',
      path: 'platform/context.puml',
      code: '@startuml\nA -> B\n@enduml',
    }),
  ];

  it('gives every page a skip link, a main landmark and named controls', async () => {
    await buildSite({ diagrams, outDir, title: 'Acme', plantuml: fakePlantUml });
    for (const path of ['index.html', 'elements.html', 'd/payments-flow.html', 'e/a.html']) {
      const page = await read(path);
      expect(page).toContain('<a class="skip-link" href="#main">Skip to content</a>');
      expect(page).toMatch(/<main id="main" /);
      expect(page).toContain(
        'data-action="theme" title="Toggle dark mode" aria-label="Dark mode" aria-pressed="false"',
      );
    }
    const diagramPage = await read('d/payments-flow.html');
    expect(diagramPage).toContain(
      'role="group" aria-label="Diagram" aria-describedby="canvas-help"',
    );
    expect(diagramPage).toContain('<span aria-hidden="true">←</span>');
    // The accessible name starts with the button's visible text.
    expect(diagramPage).toMatch(/aria-label="Elements \d+: in this diagram"/);
    const element = await read('e/a.html');
    expect(element).toContain('<span class="sr-only">Uses</span>');
    expect(await read('index.html')).toContain('type="search" aria-keyshortcuts="/"');
  });

  it('writes the index, one page per diagram, assets and a manifest', async () => {
    const result = await buildSite({ diagrams, outDir, title: 'Acme', plantuml: fakePlantUml });

    expect(result).toEqual({
      pages: 2,
      elements: 2,
      decisions: 0,
      docs: 0,
      errors: [],
      versions: 0,
    });
    expect((await readdir(outDir)).sort()).toEqual([
      'architecture.json',
      'assets',
      'd',
      'e',
      'elements.html',
      'index.html',
    ]);
    expect((await readdir(join(outDir, 'e'))).sort()).toEqual(['a.html', 'b.html']);
    expect((await readdir(join(outDir, 'd'))).sort()).toEqual([
      'payments-flow.html',
      'platform-context.html',
      'platform-context.svg',
    ]);
    expect((await readdir(join(outDir, 'assets'))).sort()).toEqual([
      'fonts',
      'mermaid',
      'theme.js',
      'viewer.css',
      'viewer.js',
    ]);
    expect(await readdir(join(outDir, 'assets', 'fonts'))).toContain('archivo-latin.woff2');
    const manifest = JSON.parse(await read('architecture.json'));
    expect(manifest).toMatchObject({
      schemaVersion: 1,
      generator: { name: 'archtrail' },
      title: 'Acme',
    });
    expect(manifest.generator.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(manifest).not.toHaveProperty('repository');
    expect(manifest.diagrams).toEqual([
      {
        id: 'payments-flow',
        title: 'Payment Flow',
        format: 'mermaid',
        path: 'payments/flow.mmd',
        category: 'payments',
        page: 'd/payments-flow.html',
        model: { supported: true, elements: ['a', 'b'], skipped: 0 },
      },
      {
        id: 'platform-context',
        title: 'Platform Context',
        format: 'plantuml',
        path: 'platform/context.puml',
        category: 'platform',
        page: 'd/platform-context.html',
        model: { supported: true, elements: ['a', 'b'], skipped: 0 },
      },
    ]);
    expect(manifest.elements.map((e: { key: string }) => e.key)).toEqual(['a', 'b']);
    expect(manifest.relations).toEqual([
      {
        from: 'a',
        to: 'b',
        diagrams: [
          { id: 'payments-flow', line: 2 },
          { id: 'platform-context', line: 2 },
        ],
      },
    ]);
  });

  it('records the repository and generator version in the manifest', async () => {
    const repository = { url: 'https://github.com/acme/shop', commit: 'abc123', branch: 'main' };
    await buildSite({ diagrams, outDir, repository, generatorVersion: '9.9.9' });

    expect(JSON.parse(await read('architecture.json'))).toMatchObject({
      generator: { name: 'archtrail', version: '9.9.9' },
      repository,
    });
  });

  it('lists metadata in the manifest and makes it searchable', async () => {
    const metadata = { owner: 'payments-team', domain: 'payments', tags: ['PCI', 'core'] };
    await buildSite({ diagrams: [diagram({ metadata })], outDir });

    expect(JSON.parse(await read('architecture.json')).diagrams[0]).toMatchObject(metadata);
    const index = await read('index.html');
    expect(index).toMatch(/data-search="[^"]*payments-team payments pci core a b"/);
  });

  it('uses only relative links, so the site works under any base path', async () => {
    await buildSite({ diagrams, outDir, plantuml: fakePlantUml });

    const index = await read('index.html');
    expect(index).toContain('href="d/payments-flow.html"');
    expect(index).toContain('href="assets/viewer.css"');

    const page = await read('d/platform-context.html');
    expect(page).toContain('href="../index.html"');
    expect(page).toContain('src="platform-context.svg"');
    expect(page).not.toMatch(/(?:href|src)="\//);
  });

  it('embeds Mermaid source for client-side rendering', async () => {
    await buildSite({ diagrams, outDir, plantuml: fakePlantUml });
    const page = await read('d/payments-flow.html');
    expect(page).toContain('id="mermaid-target"');
    expect(page).toContain('flowchart TD\n  A--&gt;B');
  });

  it('bundles Mermaid with the site, without source maps', async () => {
    await buildSite({ diagrams, outDir, plantuml: fakePlantUml });

    const mermaidDir = join(outDir, 'assets', 'mermaid');
    const entry = await readFile(join(mermaidDir, 'mermaid.esm.min.mjs'), 'utf8');
    // Every chunk the entry module imports is there.
    const imports = [...entry.matchAll(/from"\.\/(chunks\/[^"]+\.mjs)"/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const chunk of new Set(imports)) {
      await expect(readFile(join(mermaidDir, chunk as string))).resolves.toBeDefined();
    }
    const chunks = await readdir(join(mermaidDir, 'chunks', 'mermaid.esm.min'));
    expect(chunks.some((file) => file.endsWith('.map'))).toBe(false);
    expect(await readFile(join(mermaidDir, 'LICENSE.txt'), 'utf8')).toContain('MIT');
  });

  it('leaves Mermaid out of sites without Mermaid diagrams', async () => {
    await buildSite({ diagrams: diagrams.slice(1), outDir, plantuml: fakePlantUml });
    expect(await readdir(join(outDir, 'assets'))).not.toContain('mermaid');
  });

  it('loads nothing from other origins and runs no inline scripts', async () => {
    await buildSite({ diagrams, outDir, plantuml: fakePlantUml });

    for (const file of ['index.html', 'd/payments-flow.html', 'd/platform-context.html']) {
      const page = await read(file);
      expect(page).toContain('http-equiv="Content-Security-Policy"');
      expect(page).toContain('script-src &#39;self&#39;');
      expect(page).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/);
      expect(page).not.toMatch(/(?:<link[^>]*href|src)="https?:/);
    }
    const viewerJs = await read('assets/viewer.js');
    expect(viewerJs).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });

  it('escapes titles, paths and code', async () => {
    const evil = diagram({
      id: 'evil',
      title: '<img src=x onerror=alert(1)>',
      path: '"quoted".mmd',
      code: '</code><script>alert(1)</script>',
    });
    await buildSite({ diagrams: [evil], outDir, title: '<b>Site</b>' });

    for (const file of ['index.html', 'd/evil.html']) {
      const content = await read(file);
      expect(content).not.toContain('<img src=x');
      expect(content).not.toContain('<script>alert');
      expect(content).not.toContain('<b>Site</b>');
    }
    expect(await read('d/evil.html')).toContain(escapeHtml('</code><script>alert(1)</script>'));
  });

  it('keeps going when a diagram fails, and reports it', async () => {
    const broken = diagram({
      id: 'broken',
      format: 'plantuml',
      path: 'broken.puml',
      code: '@startuml\nbroken\n@enduml',
    });
    const result = await buildSite({
      diagrams: [broken, ...diagrams],
      outDir,
      plantuml: fakePlantUml,
    });

    expect(result.pages).toBe(3);
    expect(result.errors).toEqual([
      { id: 'broken', path: 'broken.puml', message: 'Syntax error on line 2' },
    ]);
    const page = await read('d/broken.html');
    expect(page).toContain('Syntax error on line 2');
    expect(page).toMatch(/<aside id="source" class="source">/);
  });

  it('reports PlantUML diagrams when no renderer is configured', async () => {
    const result = await buildSite({ diagrams, outDir });
    expect(result.errors.map((e) => e.id)).toEqual(['platform-context']);
    expect(result.errors[0]?.message).toMatch(/not configured/);
  });

  it('renders an empty state without diagrams', async () => {
    await buildSite({ diagrams: [], outDir });
    expect(await read('index.html')).toContain('No diagrams found');
  });

  it('rejects theme colors that are not hex values', async () => {
    await expect(
      buildSite({ diagrams, outDir, themeColor: 'red; background: url(x)' }),
    ).rejects.toThrow(/hex color/);
  });
});

describe('buildSite with history', () => {
  const version = (
    code: string,
    n: number,
    overrides: Partial<DiagramVersion> = {},
  ): DiagramVersion => ({
    commit: `${String(n).repeat(7)}${'0'.repeat(33)}`,
    date: `2026-01-0${n}T10:00:00+02:00`,
    author: 'Ada',
    subject: `commit ${n}`,
    code,
    ...overrides,
  });

  const flow = diagram({ code: 'flowchart TD\n  A-->C' });
  const context = diagram({
    id: 'context',
    title: 'Context',
    format: 'plantuml',
    path: 'context.puml',
    code: '@startuml\nA -> C\n@enduml',
  });

  const versionsDir = () => readdir(join(outDir, 'd', 'v'));

  it('adds a history panel with one entry per version, newest first', async () => {
    const history = new Map([
      ['flow', [version('flowchart TD\n  A-->C', 2), version('flowchart TD\n  A-->B', 1)]],
    ]);
    const result = await buildSite({ diagrams: [flow], outDir, history });

    expect(result.versions).toBe(2);
    expect((await versionsDir()).sort()).toHaveLength(2);

    const page = await read('d/flow.html');
    expect(page).toContain('data-action="history"');
    expect(page).toContain('id="history"');
    const subjects = [...page.matchAll(/class="history-subject">([^<]*)</g)].map((m) => m[1]);
    expect(subjects).toEqual(['commit 2', 'commit 1']);
    expect(page).toContain(
      '<code>2222222</code> · Ada · <time datetime="2026-01-02T10:00:00+02:00">2026-01-02</time>',
    );
    expect(page).toMatch(/id="version-0" class="history-item is-current" aria-selected="true"/);
    expect(page).toMatch(/id="version-1" class="history-item" aria-selected="false"/);
    expect(page).not.toContain('Uncommitted changes');
  });

  it('writes each version source to a file the page links to', async () => {
    const history = new Map([
      ['flow', [version('flowchart TD\n  A-->C', 2), version('flowchart TD\n  A-->B', 1)]],
    ]);
    await buildSite({ diagrams: [flow], outDir, history });

    const page = await read('d/flow.html');
    const files = [...page.matchAll(/data-code="(v\/[0-9a-f]{16}\.txt)"/g)].map((m) => m[1] ?? '');
    expect(files).toHaveLength(2);
    expect(await read(join('d', files[0] ?? ''))).toBe('flowchart TD\n  A-->C');
    expect(await read(join('d', files[1] ?? ''))).toBe('flowchart TD\n  A-->B');
  });

  it('lists uncommitted changes first when the working copy differs', async () => {
    const history = new Map([['flow', [version('flowchart TD\n  A-->B', 1)]]]);
    await buildSite({ diagrams: [flow], outDir, history });

    const page = await read('d/flow.html');
    const subjects = [...page.matchAll(/class="history-subject">([^<]*)</g)].map((m) => m[1]);
    expect(subjects).toEqual(['Uncommitted changes', 'commit 1']);
    expect(page).toContain('Working copy, not committed yet');
  });

  it('pre-renders every PlantUML version once, and keeps old failures out of errors', async () => {
    const calls: string[] = [];
    const counting: PlantUmlRenderer = {
      name: 'counting',
      render: async (code) => {
        calls.push(code);
        return fakePlantUml.render(code);
      },
    };
    const history = new Map([
      [
        'context',
        [
          version('@startuml\nA -> C\n@enduml', 3),
          version('@startuml\nbroken\n@enduml', 2),
          version('@startuml\nA -> B\n@enduml', 1),
        ],
      ],
    ]);
    // Same code as the current version: shares its render.
    const copy = { ...context, id: 'copy', path: 'copy.puml' };

    const result = await buildSite({
      diagrams: [context, copy],
      outDir,
      plantuml: counting,
      history,
    });

    expect(calls).toHaveLength(3);
    expect(result.errors).toEqual([]);
    expect((await versionsDir()).filter((f) => f.endsWith('.svg'))).toHaveLength(2);

    const page = await read('d/context.html');
    expect([...page.matchAll(/data-image="v\/[0-9a-f]{16}\.svg"/g)]).toHaveLength(2);
    expect(page).toContain('data-error="Syntax error on line 2"');
    expect(page).toContain('class="history-item has-error"');
  });

  it('marks PlantUML versions as failed when no renderer is configured', async () => {
    const history = new Map([['context', [version(context.code, 1)]]]);
    await buildSite({ diagrams: [context], outDir, history });

    expect(await read('d/context.html')).toMatch(
      /data-error="PlantUML rendering is not configured/,
    );
  });

  it('escapes commit details', async () => {
    const history = new Map([
      [
        'flow',
        [version(flow.code, 1, { subject: '<script>alert(1)</script>', author: '"><img src=x>' })],
      ],
    ]);
    await buildSite({ diagrams: [flow], outDir, history });

    const page = await read('d/flow.html');
    expect(page).not.toContain('<script>alert');
    expect(page).not.toContain('<img src=x>');
  });

  it('has no history panel when no history is given', async () => {
    await buildSite({ diagrams: [flow], outDir });

    const page = await read('d/flow.html');
    expect(page).not.toContain('id="history"');
    expect(page).not.toContain('data-action="history"');
    await expect(versionsDir()).rejects.toThrow();
  });
});

describe('buildSite with a model', () => {
  const checkout = diagram({
    id: 'checkout',
    title: 'Checkout',
    path: 'payments/checkout.mmd',
    category: 'payments',
    code: 'flowchart LR\n  web[Web App] -->|pays| pay[Payment Service]\n  pay -->|SQL| db[(Orders DB)]',
    metadata: { owner: 'payments-team', domain: 'payments', tags: ['pci'] },
  });
  const context = diagram({
    id: 'context',
    title: 'Context',
    path: 'platform/context.mmd',
    category: 'platform',
    code: 'flowchart LR\n  web[Web App] --> pay[payment service]\n  plan[Payment Service]',
    metadata: { owner: 'platform-team' },
  });
  const plan = diagram({
    id: 'plan',
    title: 'Plan',
    path: 'plan.mmd',
    code: 'gantt\n  title Plan',
  });
  const build = () => buildSite({ diagrams: [checkout, context, plan], outDir });

  it('writes a page per element: where it appears, and what it relates to', async () => {
    const result = await build();
    expect(result.elements).toBe(3);
    expect((await readdir(join(outDir, 'e'))).sort()).toEqual([
      'orders-db.html',
      'payment-service.html',
      'web-app.html',
    ]);

    const page = await read('e/payment-service.html');
    expect(page).toContain('<h1>Payment Service</h1>');
    expect(page).toContain('Element · 2 diagrams · 2 relations');
    expect(page).toContain('href="../d/checkout.html"');
    expect(page).toContain('payments/checkout.mmd:2');
    expect(page).toContain('platform/context.mmd:2 · as “payment service”');
    expect(page).toMatch(/<dt class="label">Also written as<\/dt><dd>payment service<\/dd>/);
    expect(page).toMatch(/<dt class="label">Owners<\/dt><dd>payments-team, platform-team<\/dd>/);
    // Outgoing first, then incoming, each linking to the other element and the diagrams.
    const targets = [...page.matchAll(/class="relation-target" href="([^"]+)"/g)].map((m) => m[1]);
    expect(targets).toEqual(['orders-db.html', 'web-app.html']);
    expect(page).toContain('<span class="relation-details">SQL</span>');
    expect(page).toContain('<span class="relation-details">pays</span>');
    expect(page).toMatch(
      /in <a class="where-link" href="..\/d\/checkout.html">Checkout<\/a>, <a class="where-link" href="..\/d\/context.html">Context<\/a>/,
    );
  });

  it('lists every element by kind', async () => {
    await build();
    const page = await read('elements.html');
    expect(page).toContain('3 elements · 2 relations');
    const names = [...page.matchAll(/class="card-title">([^<]*)</g)].map((m) => m[1]);
    expect(names).toEqual(['Orders DB', 'Payment Service', 'Web App']);
    expect(page).toContain('href="e/orders-db.html"');
    // Nothing hidden until searched: a search box, and a chip per kind present.
    expect(page).toContain('id="list-search"');
    expect(page).not.toMatch(/class="card element-card"[^>]*hidden/);
    expect(page).toContain('data-kind-filter="database"');
    expect(page).toContain('<span class="card-path">2 diagrams · 2 relations</span>');
  });

  it('shows no tabs when the site has only diagrams', async () => {
    await buildSite({ diagrams: [diagram({ code: 'sequenceDiagram' })], outDir });
    expect(await read('index.html')).not.toContain('class="site-tabs"');
  });

  it('puts diagrams, elements and decisions behind tabs, with a way back from every page', async () => {
    await build();
    const tabs = (page: string) =>
      [...page.matchAll(/<a class="tab( is-active)?" href="([^"]+)"/g)].map(
        (m) => `${m[2]}${m[1] ? '*' : ''}`,
      );
    expect(tabs(await read('index.html'))).toEqual(['index.html*', 'elements.html']);
    expect(tabs(await read('elements.html'))).toEqual(['index.html', 'elements.html*']);
    const element = await read('e/payment-service.html');
    expect(tabs(element)).toEqual(['../index.html', '../elements.html*']);
    expect(element).toContain(
      '<a class="back-link" href="../elements.html"><span aria-hidden="true">←</span> Elements</a>',
    );
    expect(element).toContain('data-jump="../elements.html"');
    expect(element).toContain('class="home" href="../index.html"');
  });

  it('makes diagrams findable by element, and filterable by owner, domain and tag', async () => {
    await build();
    const index = await read('index.html');
    expect(index).toContain(
      '<a class="tab" href="elements.html">Elements <span class="count">3</span></a>',
    );
    expect(index).not.toContain('element-results');
    expect(index).toMatch(
      /data-search="[^"]*checkout[^"]*orders db payment service payment service web app"/,
    );
    expect(index).toContain(
      'data-id="checkout" data-owner="payments-team" data-domain="payments" data-tags="[&quot;pci&quot;]"',
    );
    const options = (name: string) =>
      [
        ...(index.match(new RegExp(`data-filter="${name}">([^]*?)</select>`))?.[1] ?? '').matchAll(
          /value="([^"]*)"/g,
        ),
      ].map((m) => m[1]);
    expect(options('owner')).toEqual(['', 'payments-team', 'platform-team']);
    expect(options('domain')).toEqual(['', 'payments']);
    expect(options('tag')).toEqual(['', 'pci']);
  });

  it('leaves filters out when no diagram has metadata', async () => {
    await buildSite({ diagrams: [diagram({})], outDir });
    expect(await read('index.html')).not.toContain('class="filters"');
  });

  it('lists a diagram’s elements in a panel, linking to their pages', async () => {
    await build();
    const page = await read('d/context.html');
    expect(page).toContain('data-action="elements"');
    const links = [...page.matchAll(/class="element-link" href="([^"]+)"/g)].map((m) => m[1]);
    expect(links).toEqual(['../e/web-app.html', '../e/payment-service.html']);
    expect(await read('d/plan.html')).not.toContain('data-action="elements"');
  });

  it('escapes element names and keeps every page self-contained', async () => {
    const evil = diagram({
      id: 'evil',
      code: 'flowchart LR\n  a["Tom & Jerry <3"] --> b',
    });
    await buildSite({ diagrams: [evil], outDir });
    for (const file of ['index.html', 'elements.html', 'e/b.html', 'e/tom-jerry-3.html']) {
      const page = await read(file);
      expect(page).not.toContain('Jerry <3');
      // The index has the name only in a card's lower-cased search text.
      expect(page).toMatch(/Tom &amp; Jerry &lt;3/i);
      expect(page).toContain('http-equiv="Content-Security-Policy"');
      expect(page).not.toMatch(/(?:href|src)="\//);
    }
  });
});
