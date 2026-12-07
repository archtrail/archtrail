import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Decision, type DiagramSource, parsePage, readPages } from '../src/index.js';

describe('parsePage', () => {
  it('takes the title from the first heading and the order from the file name', () => {
    expect(parsePage('02-getting-started.md', '# Getting started\n\nInstall it.\n')).toEqual({
      id: 'getting-started',
      title: 'Getting started',
      order: 2,
      path: '02-getting-started.md',
      body: 'Install it.\n',
    });
  });

  it('prefers front matter, and names untitled pages after their file', () => {
    const page = parsePage(
      'guides/ci_setup.md',
      '---\ntitle: CI\norder: 5\ndescription: Run it in a pipeline\n---\n\nText.\n',
    );
    expect(page).toMatchObject({ id: 'guides-ci-setup', title: 'CI', order: 5 });
    expect(page.description).toBe('Run it in a pipeline');
    expect(parsePage('guides/ci_setup.md', 'Text.\n').title).toBe('Ci setup');
  });

  it('keeps a heading that is not the first thing on the page', () => {
    const page = parsePage('intro.md', 'Some text.\n\n# Later\n');
    expect(page.title).toBe('Intro');
    expect(page.body).toContain('# Later');
  });

  it('makes the README or index at the top the home page', () => {
    expect(parsePage('README.md', '# Docs\n').id).toBe('index');
    expect(parsePage('index.md', '# Docs\n').id).toBe('index');
    expect(parsePage('guides/README.md', '# Guides\n').id).toBe('guides-readme');
  });
});

describe('readPages', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'archtrail-pages-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const write = async (path: string, content: string | Buffer) => {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  };

  const flow: DiagramSource = {
    id: 'architecture-flow',
    title: 'Flow',
    format: 'mermaid',
    path: 'architecture/flow.mmd',
    category: 'architecture',
    code: 'flowchart TD\n  A-->B',
  };

  it('orders pages and resolves links to pages, diagrams, decisions and images', async () => {
    await write(
      'README.md',
      '# Home\n\nSee [install](01-install.md#linux) and [CI](guides/ci.md).\n',
    );
    await write(
      '01-install.md',
      '# Install\n\n![Index](images/index.png) [flow](architecture/flow.mmd)\n',
    );
    await write('guides/ci.md', '# CI\n\n[Why](../adr/0001-x.md) [missing](nowhere.md)\n');
    await write('images/index.png', Buffer.from([0x89, 0x50]));
    const decision = { id: 'adr-0001', file: join(dir, 'adr', '0001-x.md') } as Decision;

    const { pages, issues } = await readPages(dir, {
      sourceDir: dir,
      diagrams: [flow],
      decisions: [decision],
    });

    expect(issues).toEqual([]);
    expect(pages.map((page) => page.id)).toEqual(['index', 'install', 'guides-ci']);
    const [home, install, ci] = pages;
    expect(home?.links).toEqual({
      '01-install.md#linux': 'p/install.html#linux',
      'guides/ci.md': 'p/guides-ci.html',
    });
    expect(install?.links).toEqual({ 'architecture/flow.mmd': 'd/architecture-flow.html' });
    expect(install?.diagrams).toEqual(['architecture-flow']);
    expect(install?.images).toEqual({ 'images/index.png': join(dir, 'images', 'index.png') });
    expect(ci?.links).toEqual({ '../adr/0001-x.md': 'adr/adr-0001.html' });
  });

  it('warns about missing images and images outside the pages directory', async () => {
    await write('docs/page.md', '# Page\n\n![a](gone.png) ![b](../secret.png)\n');
    await write('secret.png', 'x');
    const { pages, issues } = await readPages(join(dir, 'docs'), { sourceDir: dir, diagrams: [] });
    expect(pages[0]?.images).toEqual({});
    expect(issues.map((issue) => [issue.path, issue.rule, issue.message])).toEqual([
      ['docs/page.md', 'page', 'The image gone.png does not exist.'],
      [
        'docs/page.md',
        'page',
        'The image ../secret.png is outside the pages directory; the site shows its text.',
      ],
    ]);
  });

  it('keeps ids unique', async () => {
    await write('a-b.md', '# One\n');
    await write('a/b.md', '# Two\n');
    const { pages } = await readPages(dir, { sourceDir: dir, diagrams: [] });
    expect(pages.map((page) => page.id).sort()).toEqual(['a-b', 'a-b-2']);
  });
});
