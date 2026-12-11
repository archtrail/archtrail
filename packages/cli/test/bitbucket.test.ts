import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { COMMENT_MARKER } from '../src/bitbucket.js';
import { type CliIo, main } from '../src/index.js';

let cwd: string;
let out: string[];
let err: string[];
let server: Server;
let api: string;
let requests: { method: string; url: string; headers: IncomingHttpHeaders; body: string }[];
let comments: {
  id: number;
  deleted?: boolean;
  content: { raw: string };
  user?: { uuid: string };
}[];
/** Comments per page; the API's `next` link points at the following page. */
let pageSize: number;
/** Where `next` links point, to test that other hosts are not followed. */
let nextOrigin: string | undefined;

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
const box = (id: string, label: string, x: number) =>
  `<mxCell id="${id}" value="${label}" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="80" height="40" as="geometry"/></mxCell>`;
const drawio = (cells: string) =>
  `<mxfile><diagram id="p" name="Shop"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`;

const io = (env: CliIo['env']): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env,
  cwd,
});

const pipelineEnv = (over: CliIo['env'] = {}): CliIo['env'] => ({
  BITBUCKET_WORKSPACE: 'acme',
  BITBUCKET_REPO_SLUG: 'shop',
  BITBUCKET_REPO_FULL_NAME: 'acme/shop',
  BITBUCKET_PR_ID: '7',
  BITBUCKET_PR_DESTINATION_BRANCH: 'main',
  BITBUCKET_BRANCH: 'feature/SHOP-12-api',
  BITBUCKET_COMMIT: git('rev-parse', 'HEAD'),
  BITBUCKET_GIT_HTTP_ORIGIN: 'http://bitbucket.org/acme/shop',
  BITBUCKET_BUILD_NUMBER: '31',
  ARCHTRAIL_BITBUCKET_TOKEN: 'bb-test',
  ARCHTRAIL_BITBUCKET_API_URL: api,
  ...over,
});

const COMMENTS_PATH = '/2.0/repositories/acme/shop/pullrequests/7/comments';

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-bitbucket-'));
  out = [];
  err = [];
  requests = [];
  comments = [];
  pageSize = 100;
  nextOrigin = undefined;
  git('init', '-q', '-b', 'main');
  await write('docs/architecture/shop.drawio', drawio(box('web', 'Web', 0)));
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  // The destination branch as a pipeline fetches it.
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('switch', '-q', '-c', 'feature/SHOP-12-api');
  await write(
    'docs/architecture/shop.drawio',
    drawio(box('web', 'Web', 0) + box('api', 'API', 200)),
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'second');

  server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => {
      const url = request.url ?? '';
      requests.push({ method: request.method ?? '', url, headers: request.headers, body });
      const json = (status: number, value: unknown) =>
        response
          .writeHead(status, { 'Content-Type': 'application/json' })
          .end(JSON.stringify(value));
      const auth = request.headers.authorization;
      const basic = `Basic ${Buffer.from('ada@example.com:bb-test').toString('base64')}`;
      if (auth !== 'Bearer bb-test' && auth !== basic) return json(401, {});
      if (url === '/2.0/user') return json(200, { uuid: '{bot}' });
      if (!url.startsWith(COMMENTS_PATH)) return json(404, {});
      if (request.method === 'GET') {
        const page = Number(new URL(url, 'http://x').searchParams.get('page') ?? '1');
        const values = comments.slice((page - 1) * pageSize, page * pageSize);
        const more = page * pageSize < comments.length;
        const origin = nextOrigin ?? api.replace('/2.0', '');
        return json(200, {
          values,
          ...(more && { next: `${origin}${COMMENTS_PATH}?pagelen=${pageSize}&page=${page + 1}` }),
        });
      }
      if (request.method === 'POST') {
        const comment = {
          id: 500 + comments.length,
          content: JSON.parse(body).content,
          user: { uuid: '{bot}' },
        };
        comments.push(comment);
        return json(201, comment);
      }
      if (request.method === 'PUT') {
        const id = Number(url.split('/').pop());
        const comment = comments.find((c) => c.id === id);
        if (comment && comment.user?.uuid !== '{bot}') return json(403, {});
        if (comment) comment.content = JSON.parse(body).content;
        return json(200, comment);
      }
      return json(405, {});
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/2.0`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(cwd, { recursive: true, force: true });
});

describe('bitbucket comment', () => {
  it('writes one comment, and updates it on the next push', async () => {
    expect(await main(['bitbucket', 'comment'], io(pipelineEnv()))).toBe(0);
    expect(comments).toHaveLength(1);
    const raw = comments[0]?.content.raw ?? '';
    expect(raw.startsWith(`${COMMENT_MARKER}\n\n### Architecture changes`)).toBe(true);
    expect(raw).toContain('Compared with `main`.');
    expect(raw).toContain('Added **API**');
    expect(raw).not.toContain('![');
    expect(raw).toContain('[pipeline](https://bitbucket.org/acme/shop/pipelines/results/31)');
    expect(requests[0]?.headers.authorization).toBe('Bearer bb-test');

    // Someone else commented in between; archtrail's comment is on the second page.
    comments.push({ id: 900, content: { raw: 'LGTM' } }, { id: 901, content: { raw: 'nit' } });
    comments.unshift(
      { id: 1, content: { raw: 'first!' } },
      { id: 2, deleted: true, content: { raw: COMMENT_MARKER } },
    );
    pageSize = 2;
    expect(await main(['bitbucket', 'comment'], io(pipelineEnv()))).toBe(0);
    expect(comments).toHaveLength(5);
    const puts = requests.filter((r) => r.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0]?.url).toBe(`${COMMENTS_PATH}/500`);
  });

  it('shows images published at --images-url, and writes them with --images', async () => {
    const images = join(cwd, 'images');
    const args = ['bitbucket', 'comment', '--images', images];
    const env = pipelineEnv();
    expect(await main([...args, '--images-url', 'https://cdn.example/pr-7/'], io(env))).toBe(0);
    expect(await readdir(images)).toEqual(expect.arrayContaining(['shop-drawio.after.svg']));
    expect(comments[0]?.content.raw).toContain(
      '![After: Shop](https://cdn.example/pr-7/shop-drawio.after.svg)',
    );
    expect(comments[0]?.content.raw).toContain('faded');
  });

  it('signs in with an API token and its account', async () => {
    const env = pipelineEnv({ ARCHTRAIL_BITBUCKET_USER: 'ada@example.com' });
    expect(await main(['bitbucket', 'comment'], io(env))).toBe(0);
    expect(requests[0]?.headers.authorization).toMatch(/^Basic /);
  });

  it('writes nothing when nothing changed and there is no earlier comment', async () => {
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    expect(await main(['bitbucket', 'comment'], io(pipelineEnv()))).toBe(0);
    expect(requests.filter((r) => r.method !== 'GET')).toHaveLength(0);
    expect(err.join('\n')).toContain('No architecture changes');
  });

  it('says the comment is moot once the changes are gone', async () => {
    expect(await main(['bitbucket', 'comment'], io(pipelineEnv()))).toBe(0);
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    expect(await main(['bitbucket', 'comment'], io(pipelineEnv()))).toBe(0);
    expect(comments[0]?.content.raw).toContain(
      'No architecture changes in this pull request any more.',
    );
  });

  it('does not send the token to another host', async () => {
    comments.push({ id: 1, content: { raw: 'a' } }, { id: 2, content: { raw: 'b' } });
    pageSize = 1;
    nextOrigin = 'https://evil.example';
    expect(await main(['bitbucket', 'comment'], io(pipelineEnv()))).toBe(0);
    // Not found on the first page and the next one is elsewhere: a new comment.
    expect(
      requests.filter((r) => r.method === 'GET' && r.url.startsWith(COMMENTS_PATH)),
    ).toHaveLength(1);
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1);
  });

  it("leaves alone a comment someone else wrote with archtrail's marker", async () => {
    comments.push({
      id: 1,
      content: {
        raw: `${COMMENT_MARKER}

not ours`,
      },
      user: { uuid: '{mallory}' },
    });
    expect(await main(['bitbucket', 'comment'], io(pipelineEnv()))).toBe(0);
    expect(requests.some((r) => r.method === 'PUT')).toBe(false);
    expect(comments).toHaveLength(2);
    expect(await main(['bitbucket', 'comment'], io(pipelineEnv()))).toBe(0);
    expect(comments).toHaveLength(2);
    expect(comments[0]?.content.raw).toContain('not ours');
  });

  it('compares with --base when given', async () => {
    const env = pipelineEnv({ BITBUCKET_PR_DESTINATION_BRANCH: 'develop' });
    expect(await main(['bitbucket', 'comment', '--base', 'main'], io(env))).toBe(0);
    expect(comments[0]?.content.raw).toContain('Compared with `develop`.');
  });

  it('says what is missing outside a pull request pipeline, or without a token', async () => {
    expect(await main(['bitbucket', 'comment'], io({}))).toBe(2);
    expect(err.join('\n')).toContain('BITBUCKET_WORKSPACE is not set');
    err = [];
    expect(
      await main(['bitbucket', 'comment'], io(pipelineEnv({ ARCHTRAIL_BITBUCKET_TOKEN: '' }))),
    ).toBe(2);
    expect(err.join('\n')).toContain('Set ARCHTRAIL_BITBUCKET_TOKEN');
  });

  it('explains how to fetch the destination branch', async () => {
    const env = pipelineEnv({ BITBUCKET_PR_DESTINATION_BRANCH: 'release' });
    expect(await main(['bitbucket', 'comment'], io(env))).toBe(2);
    expect(err.join('\n')).toContain(
      'git fetch origin "+refs/heads/release:refs/remotes/origin/release"',
    );
  });

  it('explains a token Bitbucket refuses', async () => {
    const env = pipelineEnv({ ARCHTRAIL_BITBUCKET_TOKEN: 'wrong' });
    expect(await main(['bitbucket', 'comment'], io(env))).toBe(1);
    expect(err.join('\n')).toContain('pullrequest:write');
  });

  it('prints its help', async () => {
    expect(await main(['bitbucket'], io({}))).toBe(2);
    expect(out.join('\n')).toContain('Usage: archtrail bitbucket comment');
    expect(await main(['bitbucket', 'comment', '--help'], io({}))).toBe(0);
    expect(await main(['bitbucket', 'nope'], io({}))).toBe(2);
  });
});
