import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type ArchitectureReport, type CliIo, main } from '../src/index.js';

let cwd: string;
let out: string[];
let err: string[];
let api: Server;
let apiUrl: string;
let requests: string[];

const io = (env: CliIo['env'] = {}): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env,
  cwd,
});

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
  await mkdir(join(cwd, relPath, '..'), { recursive: true });
  await writeFile(join(cwd, relPath), content);
};
const commit = (message: string) => {
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD');
};

let merge: string;
let squash: string;

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-report-'));
  out = [];
  err = [];
  requests = [];
  git('init', '-q', '-b', 'main');
  await write('docs/architecture/shop.mmd', 'flowchart LR\n  web[Web App] --> api[Orders API]\n');
  await write('README.md', 'hello');
  commit('first');
  git('tag', 'v1');
  await write('README.md', 'hello again');
  commit('docs only');

  git('checkout', '-q', '-b', 'feature');
  await write(
    'docs/architecture/shop.mmd',
    'flowchart LR\n  web[Web App] --> api[Orders API]\n  api --> fraud[Fraud Check]\n',
  );
  commit('PAY-7: fraud check');
  await write('docs/architecture/billing.mmd', 'flowchart LR\n  b[Billing] --> l[Ledger]\n');
  commit('billing');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-ff', 'feature', '-m', 'Merge pull request #5 from acme/feature');
  merge = git('rev-parse', 'HEAD');

  await write('docs/architecture/shop.mmd', 'flowchart LR\n  web[Web App] --> api[Orders API]\n');
  squash = commit('Drop the fraud check (#6)');
  git('tag', 'v2');

  await write(
    'docs/adr/0001-use-a-ledger.md',
    '# 1. Use a ledger\n\nStatus: Accepted\n\nSee [billing](../architecture/billing.mmd).\n',
  );
  await write('.github/CODEOWNERS', '/docs/architecture/ @acme/architects\n');
  commit('adr');

  // A stand-in for the GitHub API.
  api = createServer((request, response) => {
    const url = request.url ?? '';
    requests.push(url);
    const send = (data: unknown) =>
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (url === `/repos/acme/shop/commits/${merge}/pulls`)
      return send([{ number: 5, merged_at: 'x' }]);
    if (url === `/repos/acme/shop/commits/${squash}/pulls`)
      return send([{ number: 6, merged_at: 'x' }]);
    if (url.startsWith('/repos/acme/shop/commits/')) return send([]);
    if (url === '/repos/acme/shop/pulls/5') {
      return send({
        title: 'Fraud check and billing',
        html_url: 'https://github.com/acme/shop/pull/5',
        user: { login: 'ada' },
        merged_by: { login: 'bob' },
      });
    }
    if (url === '/repos/acme/shop/pulls/5/reviews?per_page=100') {
      return send([
        { user: { login: 'carol' }, state: 'CHANGES_REQUESTED' },
        { user: { login: 'bob' }, state: 'APPROVED' },
        { user: { login: 'carol' }, state: 'APPROVED' },
        { user: { login: 'carol' }, state: 'COMMENTED' },
        { user: { login: 'dave' }, state: 'APPROVED' },
        { user: { login: 'dave' }, state: 'DISMISSED' },
      ]);
    }
    response.writeHead(404).end('{}');
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => api.close(resolve));
  await rm(cwd, { recursive: true, force: true });
});

const github = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'acme/shop', GITHUB_API_URL: '' };

describe('report', () => {
  it('lists every change per diagram, with pull requests and approvals from GitHub', async () => {
    expect(await main(['report', '--json'], io({ ...github, GITHUB_API_URL: apiUrl }))).toBe(0);
    const report = JSON.parse(out.join('\n')) as ArchitectureReport;
    expect(report.range).toBeNull();
    expect(report.repository).toBe('acme/shop');
    // first, the merge, the squash; "docs only" and "adr" do not touch the diagrams.
    expect(report.commits).toBe(3);

    const [billing, shop] = report.diagrams;
    expect(billing).toMatchObject({
      id: 'billing-mmd',
      owners: ['@acme/architects'],
      exists: true,
      decisions: [{ id: 'adr-0001', title: 'Use a ledger', status: 'accepted' }],
    });
    expect(billing?.changes).toEqual([
      expect.objectContaining({
        commit: merge,
        status: 'added',
        summary: 'added: 2 elements, 1 relation',
        pullRequest: {
          number: 5,
          title: 'Fraud check and billing',
          url: 'https://github.com/acme/shop/pull/5',
          author: 'ada',
          mergedBy: 'bob',
          approvers: ['bob', 'carol'],
        },
      }),
    ]);
    expect(shop?.changes.map((c) => [c.summary, c.pullRequest?.number])).toEqual([
      ['−1 element, −1 relation', 6],
      ['+1 element, +1 relation', 5],
      ['added: 2 elements, 1 relation', undefined],
    ]);
  });

  it('covers a range, finds pull requests in messages without GitHub, and links tickets', async () => {
    await writeFile(
      join(cwd, 'archtrail.config.yml'),
      'tickets:\n  url: https://acme.atlassian.net/browse/{key}\n',
    );
    expect(await main(['report', 'v1..v2', '-o', 'out/report.md'], io())).toBe(0);
    const text = await readFile(join(cwd, 'out/report.md'), 'utf8');
    expect(text).toContain('# Architecture report');
    expect(text).toContain('3 changes to 2 diagrams in `v1..v2`');
    expect(text).toContain('_Approvals were not read');
    expect(text).toContain(
      '| Date | Change | Commit | Author | Pull request | Approved by | Tickets |',
    );
    expect(text).toMatch(
      /\| −1 element, −1 relation \| `[0-9a-f]{7}` Drop the fraud check \(\\#6\) \| Ada \| #6 \| — \| — \|/,
    );
    // PAY-7 is in a commit the merge brought, not in the merge commit's message.
    expect(text).toContain(
      `| +1 element, +1 relation | \`${merge.slice(0, 7)}\` Merge pull request \\#5 from acme/feature | Ada | #5 | — | [PAY-7](https://acme.atlassian.net/browse/PAY-7) |`,
    );
    expect(requests).toEqual([]);
  });

  it('reports a range that ends before a diagram was removed', async () => {
    git('rm', '-q', 'docs/architecture/billing.mmd');
    commit('drop billing');
    expect(await main(['report', 'v2..', '--json'], io())).toBe(0);
    const report = JSON.parse(out.join('\n')) as ArchitectureReport;
    expect(report.diagrams.map((d) => [d.id, d.exists, d.changes[0]?.status])).toEqual([
      ['billing-mmd', false, 'removed'],
    ]);
  });

  it('refuses a three-dot range', async () => {
    expect(await main(['report', 'v1...v2'], io())).toBe(2);
  });
});
