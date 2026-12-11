import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, main } from '../src/index.js';

/** These tests create, clone and push git repositories: slow on loaded CI machines. */
const GIT_TIMEOUT = 60_000;

let cwd: string;
let servers: string;
let out: string[];
let err: string[];
let server: Server;
let baseUrl: string;
let published: Record<string, unknown>;

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Ada',
  GIT_AUTHOR_EMAIL: 'ada@example.com',
  GIT_COMMITTER_NAME: 'Ada',
  GIT_COMMITTER_EMAIL: 'ada@example.com',
};

/** A local "GitHub": GITHUB_SERVER_URL points at a directory of bare repositories. */
const io = (env: Record<string, string> = {}): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env: { ...GIT_ENV, GITHUB_SERVER_URL: pathToFileURL(servers).href, ...env },
  cwd,
});

async function repository(name: string, files: Record<string, string>): Promise<void> {
  const work = join(servers, `${name}-work`);
  await mkdir(work, { recursive: true });
  const git = (...args: string[]) => execFileSync('git', args, { cwd: work, env: GIT_ENV });
  git('init', '-q', '-b', 'main');
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(work, path, '..'), { recursive: true });
    await writeFile(join(work, path), content);
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'diagrams');
  await mkdir(join(servers, name, '..'), { recursive: true });
  execFileSync('git', ['clone', '-q', '--bare', work, join(servers, `${name}.git`)], {
    env: GIT_ENV,
  });
}

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-hub-'));
  servers = await mkdtemp(join(tmpdir(), 'archtrail-hub-git-'));
  out = [];
  err = [];
  published = {};
  server = createServer((request, response) => {
    const body = published[request.url ?? ''];
    if (body === undefined) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((done) => server.close(done));
  await rm(cwd, { recursive: true, force: true });
  await rm(servers, { recursive: true, force: true });
});

describe('archtrail hub build', () => {
  it(
    'clones repositories, downloads manifests and builds the hub site',
    async () => {
      await repository('acme/payments', {
        'archtrail.config.yml': 'source: docs/arch\ntitle: Payments docs\ndecisions: docs/adr\n',
        'docs/arch/architecture.yml': 'owner: payments-team\ndomain: commerce\nsystem: Payments\n',
        'docs/arch/context.mmd': 'flowchart LR\n  api[Payments API] --> ledger[Ledger]\n',
        'docs/adr/0001-use-kafka.md': '# 1. Use Kafka\n\nStatus: accepted\n',
      });
      await repository('acme/orders', {
        'catalog-info.yaml':
          'kind: Component\nmetadata: {name: orders}\nspec: {owner: orders-team, system: commerce}\n',
        'docs/architecture/flow.mmd': 'flowchart LR\n  checkout[Checkout] --> payments[Payments]\n',
      });
      published['/ledger/architecture.json'] = {
        $schema: 'x',
        schemaVersion: 1,
        generator: { name: 'archtrail', version: '0.5.0' },
        generatedAt: '2026-12-07T10:00:00.000Z',
        title: 'Ledger',
        system: { name: 'Ledger', key: 'ledger', domain: 'finance' },
        diagrams: [],
      };
      await writeFile(
        join(cwd, 'archtrail.hub.yml'),
        `title: Acme
repositories:
  - acme/payments
  - repository: acme/orders
    ref: main
  - url: ${baseUrl}/ledger/architecture.json
`,
      );

      expect(await main(['hub', 'build'], io())).toBe(0);
      expect(err).toEqual([`Using hub file ${join(cwd, 'archtrail.hub.yml')}`]);
      expect(out.at(-1)).toMatch(
        /^Built the hub: 3 systems and 2 dependencies from 3 of 3 repositories into /,
      );

      const hub = JSON.parse(await readFile(join(cwd, '_hub', 'hub.json'), 'utf8'));
      expect(hub.title).toBe('Acme');
      expect(hub.systems.map((s: { key: string; source: string }) => [s.key, s.source])).toEqual([
        ['ledger', `${baseUrl}/ledger/architecture.json`],
        ['orders', 'acme/orders'],
        ['payments', 'acme/payments'],
      ]);
      expect(hub.edges.map((e: { from: string; to: string }) => `${e.from}→${e.to}`)).toEqual([
        'orders→payments',
        'payments→ledger',
      ]);
      const payments = JSON.parse(await readFile(join(cwd, '_hub', 'm', 'payments.json'), 'utf8'));
      expect(payments).toMatchObject({
        title: 'Payments docs',
        system: { name: 'Payments', owner: 'payments-team' },
        repository: { directory: 'docs/arch', branch: 'main' },
        decisions: [{ title: 'Use Kafka' }],
      });
      expect(payments.repository.url).toBeUndefined(); // a file:// remote has no web URL
      const orders = JSON.parse(await readFile(join(cwd, '_hub', 'm', 'orders.json'), 'utf8'));
      expect(orders.system).toMatchObject({
        name: 'orders',
        owner: 'orders-team',
        domain: 'commerce',
      });
      await readFile(join(cwd, '_hub', 's', 'payments.html'), 'utf8');
    },
    GIT_TIMEOUT,
  );

  it(
    'builds from what it can read, and reports the rest',
    async () => {
      await repository('acme/escape', {
        'archtrail.config.yml': 'source: ../../outside\n',
      });
      await repository('acme/empty', { 'README.md': '# Empty\n' });
      await writeFile(
        join(cwd, 'hub.yml'),
        `repositories:
  - acme/missing
  - acme/escape
  - repository: acme/empty
    source: nowhere
    ref: main
  - url: ${baseUrl}/gone/architecture.json
`,
      );
      const summary = join(cwd, 'summary.md');
      await writeFile(summary, '');

      expect(
        await main(
          ['hub', 'build', '-c', 'hub.yml', '-o', 'site'],
          io({ GITHUB_STEP_SUMMARY: summary, GITHUB_TOKEN: 's3cret-token' }),
        ),
      ).toBe(0);
      const errors = err.filter((line) => line.startsWith('error:'));
      expect(errors).toHaveLength(4);
      expect(errors.join('\n')).toMatch(/acme\/missing: git clone failed: fatal: /);
      expect(errors.join('\n')).toContain('The diagrams directory is outside the repository');
      expect(errors.join('\n')).toContain(
        'No diagrams directory nowhere; set source in the hub file.',
      );
      expect(errors.join('\n')).toContain('answered HTTP 404');
      expect(errors.join('\n')).not.toContain('s3cret-token');
      const home = await readFile(join(cwd, 'site', 'index.html'), 'utf8');
      expect(home).toContain('4 problems while collecting');
      expect(await readFile(summary, 'utf8')).toContain('| ✗ | `acme/missing` |');

      err = [];
      expect(
        await main(['hub', 'build', '-c', 'hub.yml', '-o', 'site', '--fail-on-error'], io()),
      ).toBe(1);
    },
    GIT_TIMEOUT,
  );

  it(
    'sends architecture.merged for repositories that changed since the previous build',
    async () => {
      await repository('acme/shop', {
        '.github/CODEOWNERS': '/docs/ @acme/architects\n',
        'docs/architecture/flow.mmd': 'flowchart LR\n  web[Web] --> api[API]\n',
      });
      await repository('acme/quiet', {
        'docs/architecture/flow.mmd': 'flowchart LR\n  a[A] --> b[B]\n',
      });
      await writeFile(
        join(cwd, 'archtrail.hub.yml'),
        'repositories:\n  - acme/shop\n  - acme/quiet\n  - url: ' +
          baseUrl +
          '/none/architecture.json\n',
      );
      const received: { headers: Record<string, unknown>; body: Record<string, unknown> }[] = [];
      server.removeAllListeners('request');
      server.on('request', (request, response) => {
        let body = '';
        request.on('data', (chunk) => {
          body += chunk;
        });
        request.on('end', () => {
          if (request.method === 'POST') {
            received.push({ headers: request.headers, body: JSON.parse(body) });
            response.writeHead(204).end();
          } else response.writeHead(404).end();
        });
      });
      const env = { ARCHTRAIL_WEBHOOK_URL: `${baseUrl}/hook`, ARCHTRAIL_WEBHOOK_SECRET: 'k' };

      // First build: nothing to compare with yet.
      expect(await main(['hub', 'build', '--previous', 'prev/hub.json', '--notify'], io(env))).toBe(
        0,
      );
      expect(err).toContain('No previous hub at prev/hub.json: nothing to compare with yet.');
      await mkdir(join(cwd, 'prev'));
      await writeFile(join(cwd, 'prev', 'hub.json'), await readFile(join(cwd, '_hub', 'hub.json')));

      // acme/shop gains a database; acme/quiet gets a commit that leaves its model alone.
      const push = (name: string, path: string, content: string, message = 'change') => {
        const work = join(servers, `${name}-work`);
        const git = (...args: string[]) => execFileSync('git', args, { cwd: work, env: GIT_ENV });
        return writeFile(join(work, path), content).then(() => {
          git('add', '-A');
          git('commit', '-q', '-m', message);
          git('push', '-q', join(servers, `${name}.git`), 'main');
        });
      };
      await push(
        'acme/shop',
        'docs/architecture/flow.mmd',
        'flowchart LR\n  web[Web] --> api[API]\n  api --> db[(Orders DB)]\n',
        'PAY-12 keep orders in their own database',
      );
      await push('acme/quiet', 'README.md', 'notes\n');

      out = [];
      expect(await main(['hub', 'build', '--previous', 'prev/hub.json', '--notify'], io(env))).toBe(
        0,
      );
      expect(out).toContain('Sent 1 of 1 architecture.merged events');
      expect(received).toHaveLength(1);
      const event = received[0]?.body as {
        event: string;
        repository: string;
        owners: string[];
        diagrams: { path: string; status: string }[];
        diff: { range: string; tickets: string[]; elements: { added: { label: string }[] } };
      };
      expect(event).toMatchObject({
        event: 'architecture.merged',
        repository: 'acme/shop',
        owners: ['@acme/architects'],
        diagrams: [{ path: 'flow.mmd', status: 'modified' }],
      });
      expect(event.diff.elements.added.map((e) => e.label)).toEqual(['Orders DB']);
      expect(event.diff.tickets).toEqual(['PAY-12']);
      expect(event.diff.range).toMatch(/^[0-9a-f]{40}\.\.[0-9a-f]{40}$/);
      expect(received[0]?.headers['x-archtrail-signature-256']).toMatch(/^sha256=/);

      // Without a webhook URL, --notify only says so.
      err = [];
      expect(await main(['hub', 'build', '--previous', 'prev/hub.json', '--notify'], io())).toBe(0);
      expect(err).toContain('No ARCHTRAIL_WEBHOOK_URL: no events sent.');
      expect(await main(['hub', 'build', '--notify'], io(env))).toBe(2);
    },
    GIT_TIMEOUT,
  );

  it('explains usage mistakes', async () => {
    expect(await main(['hub'], io())).toBe(2);
    expect(err.at(-1)).toContain('Missing subcommand: archtrail hub build');
    expect(await main(['hub', 'publish'], io())).toBe(2);
    expect(await main(['hub', 'build', '--concurrency', '0'], io())).toBe(2);
    expect(await main(['hub', 'build'], io())).toBe(2);
    expect(err.at(-1)).toContain('No hub file: create archtrail.hub.yml');
    await writeFile(join(cwd, 'archtrail.hub.yml'), 'repositories: [nope]\n');
    expect(await main(['hub', 'build'], io())).toBe(1);
    expect(err.at(-1)).toContain('repositories[0].repository must be owner/name');
    out = [];
    expect(await main(['hub', '--help'], io())).toBe(0);
    expect(out[0]).toContain('Usage: archtrail hub build');
  });
});
