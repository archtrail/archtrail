import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type DiagramSource, readPages } from '@archtrail/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildSite } from '../src/index.js';
import { renderMarkdown } from '../src/markdown.js';

let dir: string;
let outDir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'archtrail-docs-'));
  outDir = join(dir, '_site');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const write = async (path: string, content: string) => {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
};

const read = (path: string) => readFile(join(outDir, path), 'utf8');

const flow: DiagramSource = {
  id: 'flow',
  title: 'Flow',
  format: 'mermaid',
  path: 'flow.mmd',
  category: 'general',
  code: 'flowchart TD\n  A-->B',
};

async function site(home?: 'docs' | 'diagrams') {
  await write('docs/README.md', '# archtrail\n\nStart with [install](01-install.md#linux).\n');
  await write(
    'docs/01-install.md',
    '# Install\n\n![The index](images/index.png)\n\n## Linux\n\nSee [the flow](../diagrams/flow.mmd).\n',
  );
  await write(
    'docs/guides/ci.md',
    '---\ndescription: In a pipeline\n---\n# CI\n\n[Home](../README.md)\n',
  );
  await write('docs/images/index.png', 'png');
  const { pages, issues } = await readPages(join(dir, 'docs'), {
    sourceDir: join(dir, 'diagrams'),
    diagrams: [flow],
  });
  expect(issues).toEqual([]);
  return buildSite({ diagrams: [flow], outDir, title: 'Acme', pages, ...(home && { home }) });
}

describe('docs pages', () => {
  it('writes a page each, with a Docs tab after the others, and copies their images', async () => {
    const result = await site();
    expect(result.docs).toBe(3);
    expect((await readdir(join(outDir, 'p'))).sort()).toEqual([
      'files',
      'guides-ci.html',
      'index.html',
      'install.html',
    ]);
    expect(await readdir(join(outDir, 'p', 'files'))).toEqual([
      expect.stringMatching(/^[0-9a-f]{8}-index\.png$/),
    ]);

    const index = await read('index.html');
    expect(index).toMatch(/class="tab is-active" href="index\.html"[^>]*>Diagrams/);
    expect(index).toMatch(/<a class="tab" href="p\/index\.html">Docs <span class="count">3/);

    const install = await read('p/install.html');
    expect(install).toContain('<h1>Install</h1>');
    expect(install).toMatch(
      /<img src="\.\.\/p\/files\/[0-9a-f]{8}-index\.png" alt="The index" loading="lazy">/,
    );
    expect(install).toContain('<h2 id="linux">Linux</h2>');
    expect(install).toContain('<a href="../d/flow.html">the flow</a>');
    expect(install).toContain(
      '<a class="docs-link" href="../p/install.html" aria-current="page">Install</a>',
    );
    // The diagram it links to, as a card.
    expect(install).toContain('<a href="../d/flow.html">\n');

    expect(await read('p/index.html')).toContain('<a href="../p/install.html#linux">install</a>');
    const ci = await read('p/guides-ci.html');
    expect(ci).toContain('<p class="label docs-nav-group">Guides</p>');
    expect(ci).toContain('<p class="muted">In a pipeline</p>');
  });

  it('opens on the Docs home page when home is docs', async () => {
    await site('docs');
    const index = await read('index.html');
    expect(index).toContain('<h1>archtrail</h1>');
    expect(index).toContain('<a href="p/install.html#linux">install</a>');
    expect(index).toMatch(/class="tab is-active" href="index\.html"[^>]*>Docs/);
    expect(index.indexOf('>Docs')).toBeLessThan(index.indexOf('>Diagrams'));
    await expect(read('p/index.html')).rejects.toThrow();

    expect(await read('diagrams.html')).toContain('href="d/flow.html"');
    expect(await read('d/flow.html')).toContain('<a class="back" href="../diagrams.html"');
    expect(await read('p/guides-ci.html')).toContain('<a href="../index.html">Home</a>');
    expect(await read('p/install.html')).toMatch(/<img src="\.\.\/p\/files\//);
  });

  it('falls back to the diagrams when there are no pages', async () => {
    await buildSite({ diagrams: [flow], outDir, home: 'docs', pages: [] });
    expect(await read('index.html')).toContain('href="d/flow.html"');
    expect(await read('index.html')).not.toContain('>Docs');
  });
});

describe('renderMarkdown', () => {
  it('gives headings unique GitHub-style ids', () => {
    expect(renderMarkdown('## Why? Because!\n\n## Why? Because!\n', {})).toBe(
      '<h2 id="why-because">Why? Because!</h2>\n<h2 id="why-because-1">Why? Because!</h2>\n',
    );
  });

  it('lets the keyboard scroll code blocks, and escapes them', () => {
    expect(renderMarkdown('```sh "><b>\nrun <x> & go\n```\n', {})).toBe(
      '<pre tabindex="0"><code class="language-sh">run &lt;x&gt; &amp; go</code></pre>\n',
    );
  });

  it('shows images it has a copy of, and the text of the others', () => {
    const html = renderMarkdown(
      '![a](x.png "t") ![b](y.png)',
      {},
      { images: { 'x.png': 'f/x.png' } },
    );
    expect(html).toBe(
      '<p><img src="f/x.png" alt="a" title="t" loading="lazy"> <span class="image-alt">[b]</span></p>\n',
    );
  });
});
