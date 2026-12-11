import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, main, type WebhookEvent } from '../src/index.js';
import { retryAfter } from '../src/notify.js';

const schema = JSON.parse(
  await readFile(new URL('../schema/webhook-event.schema.json', import.meta.url), 'utf8'),
);
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats.default(ajv);
const validate = ajv.compile(schema);

let cwd: string;
let out: string[];
let err: string[];
let server: Server;
let url: string;
let received: { headers: IncomingHttpHeaders; body: string }[];
let statuses: number[];
let replies: string[];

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

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-notify-'));
  out = [];
  err = [];
  received = [];
  statuses = [];
  git('init', '-q', '-b', 'main');
  await write('.github/CODEOWNERS', '/docs/architecture/ @acme/architects\n');
  await write('docs/architecture/shop.mmd', 'flowchart LR\n  web[Web] --> api[API]\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  await write(
    'docs/architecture/shop.mmd',
    'flowchart LR\n  web[Web] --> api[API]\n  api --> db[(DB)]\n',
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'second');
  await main(['diff', 'HEAD~1..HEAD', '--json'], io());
  await writeFile(join(cwd, 'diff.json'), out.join('\n'));
  out = [];
  replies = [];

  server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => {
      received.push({ headers: request.headers, body });
      response.writeHead(statuses.shift() ?? 204).end(replies.shift());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(cwd, { recursive: true, force: true });
});

describe('notify', () => {
  it('sends architecture.changed, signed, with the owners it concerns', async () => {
    const env = { ARCHTRAIL_WEBHOOK_SECRET: 's3cret', GITHUB_REPOSITORY: 'acme/shop' };
    const args = ['notify', 'architecture.changed', '--url', url, '--from-json', 'diff.json'];
    expect(
      await main([...args, '--pull-request', '12', '--pull-request-title', 'DB'], io(env)),
    ).toBe(0);

    const [delivery] = received;
    const event = JSON.parse(delivery?.body ?? '') as WebhookEvent;
    expect(validate(event), JSON.stringify(validate.errors)).toBe(true);
    expect(delivery?.headers['x-archtrail-event']).toBe('architecture.changed');
    expect(delivery?.headers['x-archtrail-delivery']).toBe(event.id);
    expect(delivery?.headers['x-archtrail-signature-256']).toBe(
      `sha256=${createHmac('sha256', 's3cret')
        .update(delivery?.body ?? '')
        .digest('hex')}`,
    );
    expect(event).toMatchObject({
      event: 'architecture.changed',
      repository: 'acme/shop',
      pullRequest: { number: 12, title: 'DB' },
      owners: ['@acme/architects'],
      diagrams: [{ id: 'shop-mmd', status: 'modified', owners: ['@acme/architects'] }],
    });
    expect(event.diff?.diagrams).toHaveLength(1);
  });

  it('retries server errors, not client errors', async () => {
    statuses = [502, 500, 200];
    const args = ['notify', 'architecture.merged', '--url', url, '--from-json', 'diff.json'];
    expect(await main(args, io())).toBe(0);
    expect(received).toHaveLength(3);
    expect(received[0]?.headers['x-archtrail-signature-256']).toBeUndefined();

    received = [];
    statuses = [404];
    expect(await main(args, io())).toBe(1);
    expect(received).toHaveLength(1);
    expect(err.join('\n')).toContain('architecture.merged not delivered: HTTP 404');
  });

  it('sends report.published, and prints instead with --dry-run', async () => {
    await main(['report', '--json', '-o', 'report.json'], io());
    const args = ['notify', 'report.published', '--report', 'report.json', '--release-tag', 'v1.0'];
    expect(await main([...args, '--dry-run'], io())).toBe(0);
    const event = JSON.parse(out.join('\n')) as WebhookEvent;
    expect(validate(event), JSON.stringify(validate.errors)).toBe(true);
    expect(event).toMatchObject({ event: 'report.published', release: { tag: 'v1.0' } });
    expect(event.report?.diagrams[0]?.id).toBe('shop-mmd');
    expect(received).toEqual([]);

    expect(await main([...args, '--url', url], io())).toBe(0);
    expect(received).toHaveLength(1);
  });

  it('checks its arguments', async () => {
    expect(await main(['notify', 'architecture.renamed', '--url', url], io())).toBe(2);
    expect(await main(['notify', 'architecture.changed', '--from-json', 'diff.json'], io())).toBe(
      2,
    );
    expect(await main(['notify', 'report.published', '--url', url], io())).toBe(2);
    expect(
      await main(
        ['notify', 'architecture.changed', '--url', 'ftp://x', '--from-json', 'diff.json'],
        io(),
      ),
    ).toBe(2);
  });
});

describe('notify --to', () => {
  it('posts a Slack message that mentions the mapped owners, and needs its URL', async () => {
    await write(
      'archtrail.config.yml',
      'connectors:\n  slack:\n    owners:\n      "@acme/architects": S0ARCH\n',
    );
    const args = ['notify', 'architecture.changed', '--to', 'slack', '--from-json', 'diff.json'];
    expect(await main(args, io())).toBe(1);
    expect(err.join('\n')).toContain('Set ARCHTRAIL_SLACK_WEBHOOK_URL.');

    const env = { ARCHTRAIL_SLACK_WEBHOOK_URL: url, GITHUB_REPOSITORY: 'acme/shop' };
    expect(await main([...args, '--pull-request', '12'], io(env))).toBe(0);
    expect(received).toHaveLength(1);
    const message = JSON.parse(received[0]?.body ?? '');
    expect(message.text).toBe('Architecture changed #12 in acme/shop');
    expect(JSON.stringify(message.blocks)).toContain('shop: 1 element added, 1 relation added');
    expect(JSON.stringify(message.blocks)).toContain('Owners: <!subteam^S0ARCH>');
  });

  it('comments on the Jira issues of a merged change, and only of a merged change', async () => {
    await write('docs/architecture/shop.mmd', 'flowchart LR\n  web[Web] --> api[API]\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'PAY-12: drop the database');
    out = [];
    await main(['diff', 'HEAD~1..HEAD', '--json'], io());
    await writeFile(join(cwd, 'merged.json'), out.join('\n'));
    const env = {
      ARCHTRAIL_JIRA_URL: url.replace('/hook', ''),
      ARCHTRAIL_JIRA_EMAIL: 'bot@acme.com',
      ARCHTRAIL_JIRA_TOKEN: 'token',
    };
    const args = (event: string) => ['notify', event, '--to', 'jira', '--from-json', 'merged.json'];

    expect(await main(args('architecture.changed'), io(env))).toBe(0);
    expect(received).toHaveLength(0);

    expect(await main(args('architecture.merged'), io(env))).toBe(0);
    expect(received).toHaveLength(1);
    expect(received[0]?.headers.authorization).toBe(
      `Basic ${Buffer.from('bot@acme.com:token').toString('base64')}`,
    );
    const comment = JSON.parse(received[0]?.body ?? '');
    expect(comment.body.type).toBe('doc');
    expect(JSON.stringify(comment.body)).toContain('1 element removed');
  });

  it('reads what Linear answers, and sends a comment once when the connection fails', async () => {
    await write('docs/architecture/shop.mmd', 'flowchart LR\n  web[Web] --> api[API]\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'PAY-12: drop the database');
    out = [];
    await main(['diff', 'HEAD~1..HEAD', '--json'], io());
    await writeFile(join(cwd, 'merged.json'), out.join('\n'));
    const args = (to: string) => [
      'notify',
      'architecture.merged',
      '--to',
      to,
      '--from-json',
      'merged.json',
    ];

    // GraphQL fails with HTTP 200.
    statuses = [200];
    replies = [JSON.stringify({ errors: [{ message: 'Entity not found: Issue' }] })];
    const linear = { ARCHTRAIL_LINEAR_TOKEN: 'lin', ARCHTRAIL_LINEAR_API_URL: url };
    expect(await main(args('linear'), io(linear))).toBe(1);
    expect(received).toHaveLength(1);
    expect(err.join('\n')).toContain('Linear PAY-12 not delivered: Linear: Entity not found');

    statuses = [200];
    replies = [JSON.stringify({ data: { commentCreate: { success: true } } })];
    expect(await main(args('linear'), io(linear))).toBe(0);

    // Nothing listens there: the comment may not be sent twice, and the cause is named.
    const closed = createServer();
    await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((done) => closed.close(done));
    err = [];
    const jira = { ARCHTRAIL_JIRA_URL: `http://127.0.0.1:${port}`, ARCHTRAIL_JIRA_TOKEN: 'pat' };
    expect(await main(args('jira'), io(jira))).toBe(1);
    expect(err.join('\n')).not.toContain('retrying');
    expect(err.join('\n')).toMatch(/Jira PAY-12 not delivered: fetch failed: ECONNREFUSED/);
  });

  it('waits as long as Retry-After asks, up to 30 seconds', () => {
    expect(retryAfter(null)).toBeUndefined();
    expect(retryAfter('2')).toBe(2000);
    expect(retryAfter('3600')).toBe(30_000);
    expect(retryAfter('Wed, 21 Oct 2026 07:28:05 GMT', Date.parse('2026-10-21T07:28:00Z'))).toBe(
      5000,
    );
    expect(retryAfter('soon')).toBeUndefined();
  });

  it('refuses a connector it does not know', async () => {
    const args = [
      'notify',
      'architecture.changed',
      '--to',
      'slack,fax',
      '--from-json',
      'diff.json',
    ];
    await expect(main(args, io())).resolves.toBe(2);
    expect(err.join('\n')).toContain('Unknown connector "fax"');
  });
});
