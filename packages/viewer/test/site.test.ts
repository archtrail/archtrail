import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DiagramSource } from '@archtrail/core';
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

  it('writes the index, one page per diagram, assets and a JSON listing', async () => {
    const result = await buildSite({ diagrams, outDir, title: 'Acme', plantuml: fakePlantUml });

    expect(result).toEqual({ pages: 2, errors: [] });
    expect((await readdir(outDir)).sort()).toEqual(['assets', 'd', 'diagrams.json', 'index.html']);
    expect((await readdir(join(outDir, 'd'))).sort()).toEqual([
      'payments-flow.html',
      'platform-context.html',
      'platform-context.svg',
    ]);
    expect((await readdir(join(outDir, 'assets'))).sort()).toEqual(['viewer.css', 'viewer.js']);
    expect(JSON.parse(await read('diagrams.json'))).toEqual([
      {
        id: 'payments-flow',
        title: 'Payment Flow',
        format: 'mermaid',
        path: 'payments/flow.mmd',
        category: 'payments',
      },
      {
        id: 'platform-context',
        title: 'Platform Context',
        format: 'plantuml',
        path: 'platform/context.puml',
        category: 'platform',
      },
    ]);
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
