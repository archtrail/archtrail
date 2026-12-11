import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, main } from '../src/index.js';

let cwd: string;
let out: string[];
let err: string[];

const io = (env: CliIo['env'] = {}): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env,
  cwd,
});

// Isolated from the developer's global git config (signing, hooks, default branch).
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Ada',
  GIT_AUTHOR_EMAIL: 'ada@example.com',
  GIT_COMMITTER_NAME: 'Ada',
  GIT_COMMITTER_EMAIL: 'ada@example.com',
};

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' }).trim();

const write = async (relPath: string, content: string) => {
  await mkdir(join(cwd, 'docs/architecture', relPath, '..'), { recursive: true });
  await writeFile(join(cwd, 'docs/architecture', relPath), content);
};

const commit = (message: string) => {
  git('add', '-A');
  git('commit', '-q', '-m', message);
};

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-diff-'));
  out = [];
  err = [];
  git('init', '-q', '-b', 'main');
  await write('shop.mmd', 'flowchart LR\n  web[Web App] -->|orders| api[Orders API]\n');
  await write('old.mmd', 'flowchart LR\n  a[Legacy] --> b[Mainframe]\n');
  commit('first');
  git('checkout', '-q', '-b', 'feature');
  await write(
    'shop.mmd',
    'flowchart LR\n  web[Web App] -->|places orders| api[Orders API]\n  api --> fraud[Fraud Check]\n',
  );
  await rm(join(cwd, 'docs/architecture/old.mmd'));
  await write('new.mmd', 'flowchart LR\n  x[Billing] --> y[Ledger]\n');
  commit('second');
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

describe('diff', () => {
  it('lists changes per diagram, then a summary', async () => {
    expect(await main(['diff', 'main..feature'], io())).toBe(0);
    expect(out.join('\n')).toBe(
      [
        '+ new  new.mmd: 2 elements, 1 relation',
        '- old  old.mmd: 2 elements, 1 relation',
        '~ shop  shop.mmd',
        '    + Fraud Check',
        '    + Orders API → Fraud Check',
        '    ~ Web App → Orders API: label "orders" → "places orders"',
        '',
        '3 diagrams changed (1 added, 1 removed, 1 modified); across the project, elements: 3 new, 2 gone, relations: 2 new, 1 gone.',
      ].join('\n'),
    );
  });

  it('compares with the working tree when only a base is given', async () => {
    await write('shop.mmd', 'flowchart LR\n  web[Web App] -->|places orders| api[Orders API]\n');
    expect(await main(['diff', 'HEAD'], io())).toBe(0);
    expect(out.join('\n')).toMatch(/^~ shop {2}shop\.mmd\n {4}- Fraud Check\n/);
  });

  it('compares from where the branch started with three dots', async () => {
    git('checkout', '-q', 'main');
    await write('main-only.mmd', 'flowchart LR\n  m --> n\n');
    commit('on main');
    git('checkout', '-q', 'feature');

    await main(['diff', 'main...feature', '--json'], io());
    const three = JSON.parse(out.join('\n'));
    out = [];
    await main(['diff', 'main..feature', '--json'], io());
    const two = JSON.parse(out.join('\n'));

    const ids = (result: { diagrams: { id: string }[] }) => result.diagrams.map((d) => d.id);
    expect(ids(three)).toEqual(['new-mmd', 'old-mmd', 'shop-mmd']);
    expect(ids(two)).toEqual(['main-only-mmd', 'new-mmd', 'old-mmd', 'shop-mmd']);
    expect(three.head).toBe('feature');
    expect(three.base).toMatch(/^[0-9a-f]{40}$/);
  });

  it('says so when nothing changed', async () => {
    expect(await main(['diff', 'feature'], io())).toBe(0);
    expect(out).toEqual(['No architecture changes between feature and the working tree.']);
  });

  it('writes Markdown, escaped, and adds it to the job summary', async () => {
    await write('new.mmd', 'flowchart LR\n  x["Billing *v2*"] --> y[Ledger]\n');
    const summary = join(cwd, 'summary.md');
    expect(
      await main(['diff', 'feature', '-f', 'markdown'], io({ GITHUB_STEP_SUMMARY: summary })),
    ).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('**new** · `new.mmd` · modified');
    expect(text).toContain('- Added **Billing \\*v2\\***');
    expect(text).toContain('- Removed **Billing**');
    expect(await readFile(summary, 'utf8')).toBe(`${text}\n\n`);
  });

  it('reports a revision that does not exist', async () => {
    expect(await main(['diff', 'nope'], io())).toBe(1);
    expect(err.at(-1)).toBe('error: Not a commit in this repository: nope');
  });

  it('needs a base', async () => {
    expect(await main(['diff'], io())).toBe(2);
    expect(err.join('\n')).toMatch(/Name the version to compare against/);
  });

  it('writes marked before and after images with --images', async () => {
    // A stand-in for Kroki: draws each `id[Label]` node of a flowchart as Mermaid does.
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => {
        body += chunk;
      });
      request.on('end', () => {
        const nodes = [...body.matchAll(/(\w+)\[([^\]]+)\]/g)].map(
          ([, id, label], i) =>
            `<g class="node default" id="flowchart-${id}-${i}" transform="translate(${100 * i + 50}, 60)"><rect x="-40" y="-15" width="80" height="30"/><text>${label}</text></g>`,
        );
        response
          .writeHead(200, { 'Content-Type': 'image/svg+xml' })
          .end(`<svg viewBox="0 0 400 120">${nodes.join('')}</svg>`);
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const kroki = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      expect(
        await main(
          ['diff', 'main..feature', '--images', 'img', '--kroki', kroki, '--no-cache', '--json'],
          io(),
        ),
      ).toBe(0);
    } finally {
      await new Promise((done) => server.close(done));
    }

    expect((await readdir(join(cwd, 'img'))).sort()).toEqual([
      'new-mmd.after.svg',
      'old-mmd.before.svg',
      'shop-mmd.after.svg',
      'shop-mmd.before.svg',
    ]);
    const after = await readFile(join(cwd, 'img/shop-mmd.after.svg'), 'utf8');
    expect(after).toMatch(/>NEW<\/text>/);
    expect(after).toContain('mask="url(#archtrail-after-ghost)"');
    const result = JSON.parse(out.join('\n'));
    expect(result.diagrams.find((d: { id: string }) => d.id === 'shop-mmd').images).toEqual({
      before: 'shop-mmd.before.svg',
      after: 'shop-mmd.after.svg',
    });
    expect(err).toContain(`Wrote 4 images to ${join(cwd, 'img')}`);
  });
  it('re-renders a saved diff with --from-json, with image links from --images-url', async () => {
    await main(['diff', 'main..feature', '--json'], io());
    const saved = JSON.parse(out.join('\n'));
    expect(saved.range).toBe('main..feature');
    saved.diagrams.find((d: { id: string }) => d.id === 'shop-mmd').images = {
      before: 'shop.before.svg',
      after: 'shop.after.svg',
    };
    await writeFile(join(cwd, 'diff.json'), JSON.stringify(saved));

    out = [];
    const args = ['diff', '--from-json', 'diff.json', '-f', 'markdown'];
    expect(await main([...args, '--images-url', 'https://example.com/pr-1/'], io())).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('Comparing `main..feature` with feature.');
    expect(text).toContain(
      '| Before | After |\n| --- | --- |\n| ![Before: shop](https://example.com/pr-1/shop.before.svg) | ![After: shop](https://example.com/pr-1/shop.after.svg) |',
    );

    out = [];
    expect(await main(['diff', '--from-json', 'diff.json'], io())).toBe(0);
    expect(out.join('\n')).toMatch(/^\+ new {2}new\.mmd/);
  });

  it('refuses a saved diff with unexpected content', async () => {
    const bad = {
      range: 'a..b',
      base: 'a',
      head: 'b',
      diagrams: [
        {
          id: 'x',
          status: 'added',
          title: 'X',
          path: 'x.mmd',
          format: 'mermaid',
          images: { after: '../../evil.svg' },
        },
      ],
      elements: { added: [], removed: [] },
      relations: { added: [], removed: [] },
    };
    await writeFile(join(cwd, 'bad.json'), JSON.stringify(bad));
    expect(await main(['diff', '--from-json', 'bad.json'], io())).toBe(2);
    expect(err.join('\n')).toContain('diagrams[0].images.after is not an image file name');

    bad.diagrams[0] = { ...bad.diagrams[0], images: {}, status: 'renamed' } as never;
    await writeFile(join(cwd, 'bad.json'), JSON.stringify(bad));
    expect(await main(['diff', '--from-json', 'bad.json'], io())).toBe(2);
    expect(err.join('\n')).toContain('diagrams[0].status must be one of added, removed, modified');

    await writeFile(join(cwd, 'bad.json'), '{');
    expect(await main(['diff', '--from-json', 'bad.json'], io())).toBe(2);
    expect(await main(['diff', 'main', '--from-json', 'bad.json'], io())).toBe(2);
  });
});

describe('diff for review', () => {
  it('names owners, other diagrams the change reaches, and linked tickets', async () => {
    await mkdir(join(cwd, '.github'), { recursive: true });
    await writeFile(join(cwd, '.github/CODEOWNERS'), '/docs/architecture/shop.mmd @acme/shop\n');
    await write('architecture.yml', 'diagrams:\n  new.mmd:\n    owner: billing-team\n');
    await write('overview.mmd', 'flowchart LR\n  api[Orders API] --> fraud[Fraud Check]\n');
    await writeFile(
      join(cwd, 'archtrail.config.yml'),
      'tickets:\n  url: https://acme.atlassian.net/browse/{key}\n  projects: [PAY]\n',
    );
    commit('PAY-12: overview\n\nAlso OPS-3, which is another project.');

    const args = ['diff', 'main...feature', '-f', 'markdown', '--ticket-text', 'PAY-40 title'];
    expect(await main(args, io())).toBe(0);
    const text = out.join('\n');
    expect(text).toContain(
      'Tickets: [PAY-12](https://acme.atlassian.net/browse/PAY-12), [PAY-40](https://acme.atlassian.net/browse/PAY-40)',
    );
    expect(text).toContain(
      '**shop** · `shop.mmd` · modified\n\nOwners: @acme/shop  \nAlso shown in **overview**: Fraud Check',
    );
    expect(text).toContain('**new** · `new.mmd` · added\n\nOwners: billing-team');
    expect(text).not.toContain('OPS-3');

    out = [];
    await main(['diff', 'main...feature', '--json'], io());
    expect(JSON.parse(out.join('\n')).tickets).toEqual(['PAY-12', 'OPS-3']);
  });

  it('keeps labels from mentioning anyone', async () => {
    await write('new.mmd', 'flowchart LR\n  x["@everyone ping"] --> y[Ledger]\n');
    expect(await main(['diff', 'feature', '-f', 'markdown'], io())).toBe(0);
    expect(out.join('\n')).toContain('**@​everyone ping**');
  });

  it('refuses tickets that are not issue keys in a saved diff', async () => {
    await main(['diff', 'main..feature', '--json'], io());
    const saved = JSON.parse(out.join('\n'));
    saved.tickets = ['PAY-1](https://evil.example)'];
    await writeFile(join(cwd, 'diff.json'), JSON.stringify(saved));
    expect(await main(['diff', '--from-json', 'diff.json', '-f', 'markdown'], io())).toBe(2);
    expect(err.join('\n')).toContain('tickets[0] is not an issue key');
  });
});

describe('diff --strict', () => {
  const config = (rules: string) => writeFile(join(cwd, 'archtrail.config.yml'), rules);

  beforeEach(async () => {
    await config(
      [
        'strict:',
        '  - code: services/payments',
        '    diagrams: payments/**',
        '  - code: ["libs/**/*.ts"]',
      ].join('\n'),
    );
    await mkdir(join(cwd, 'services/payments'), { recursive: true });
    await writeFile(join(cwd, 'services/payments/api.ts'), 'export {};\n');
    commit('payments code');
  });

  it('fails when marked code changed without its diagrams', async () => {
    expect(await main(['diff', 'main...feature', '--strict'], io())).toBe(1);
    expect(out.join('\n')).toContain(
      '✗ strict: services/payments/api.ts changed, but no diagram in payments/** did',
    );

    out = [];
    expect(await main(['diff', 'main...feature', '--strict', '-f', 'markdown'], io())).toBe(1);
    expect(out.join('\n')).toContain(
      '> **Strict mode:** code that the architecture describes changed without its diagrams.',
    );
    expect(out.join('\n')).toContain(
      '- `services/payments/api.ts` changed, but no diagram in `payments/**` did',
    );

    // The verdict travels with the saved diff to the job that comments.
    out = [];
    await main(['diff', 'main...feature', '--strict', '--json'], io());
    await writeFile(join(cwd, 'diff.json'), out.join('\n'));
    out = [];
    expect(await main(['diff', '--from-json', 'diff.json', '-f', 'markdown'], io())).toBe(1);
    expect(out.join('\n')).toContain('**Strict mode:**');
  });

  it('passes when a matching diagram changed too, and checks untracked files', async () => {
    await write('payments/flow.mmd', 'flowchart LR\n  a --> b\n');
    commit('payments diagram');
    expect(await main(['diff', 'main...feature', '--strict'], io())).toBe(0);

    await mkdir(join(cwd, 'libs/ledger'), { recursive: true });
    await writeFile(join(cwd, 'libs/ledger/book.ts'), 'export {};\n');
    expect(await main(['diff', 'feature', '--strict'], io())).toBe(1);
    expect(out.join('\n')).toContain('✗ strict: libs/ledger/book.ts changed, but no diagram did');
  });

  it('only checks with --strict', async () => {
    expect(await main(['diff', 'main...feature'], io())).toBe(0);
    await config('');
    expect(await main(['diff', 'main...feature', '--strict'], io())).toBe(0);
    expect(err.join('\n')).toContain('the config file has no strict rules');
  });
});

describe('diff and AI agents', () => {
  it('marks diagrams that an agent changed, in every format', async () => {
    await write('new.mmd', 'flowchart LR\n  x[Billing] --> y[Ledger]\n  y --> z[Audit Log]\n');
    git('add', '-A');
    git(
      'commit',
      '-q',
      '-m',
      'Log ledger entries\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>',
    );

    expect(await main(['diff', 'main..feature', '--format', 'json'], io())).toBe(0);
    const saved = JSON.parse(out.join('\n'));
    expect(
      saved.diagrams.map((d: { path: string; agents?: string[] }) => [d.path, d.agents]),
    ).toEqual([
      ['new.mmd', ['Claude']],
      ['old.mmd', undefined],
      ['shop.mmd', undefined],
    ]);
    await writeFile(join(cwd, 'diff.json'), out.join('\n'));

    out = [];
    expect(await main(['diff', '--from-json', 'diff.json', '--format', 'markdown'], io())).toBe(0);
    const comment = out.join('\n');
    expect(comment).toContain(
      '> [!NOTE]\n> 1 of 3 diagrams changed by an AI coding agent (Claude). Check that it matches what the code now does.',
    );
    expect(comment).toContain('`new.mmd` · added · changed by an AI agent (Claude)');

    out = [];
    expect(await main(['diff', 'main..feature'], io())).toBe(0);
    expect(out.join('\n')).toContain('new.mmd  (AI agent: Claude)');
  });

  it('recognizes agents named in the config', async () => {
    await writeFile(join(cwd, 'archtrail.config.yml'), 'agents: [archbot@acme.internal]\n');
    await write('shop.mmd', 'flowchart LR\n  web[Web App] --> api[Orders API]\n');
    git('add', '-A');
    execFileSync('git', ['commit', '-q', '-m', 'bot'], {
      cwd,
      env: { ...GIT_ENV, GIT_AUTHOR_NAME: 'ArchBot', GIT_AUTHOR_EMAIL: 'archbot@acme.internal' },
    });
    expect(await main(['diff', 'main..feature', '--json'], io())).toBe(0);
    const saved = JSON.parse(out.join('\n'));
    expect(saved.diagrams.find((d: { path: string }) => d.path === 'shop.mmd').agents).toEqual([
      'archbot@acme.internal',
    ]);
  });

  it('refuses agents that are not names in a saved diff', async () => {
    expect(await main(['diff', 'main..feature', '--json'], io())).toBe(0);
    const saved = JSON.parse(out.join('\n'));
    saved.diagrams[0].agents = [{ name: 'x' }];
    await writeFile(join(cwd, 'bad.json'), JSON.stringify(saved));
    expect(await main(['diff', '--from-json', 'bad.json'], io())).toBe(2);
    expect(err.at(-1)).toContain('diagrams[0].agents[0]');
  });
});
