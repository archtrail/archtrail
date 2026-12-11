import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NOTE_MARKER } from '../src/gitlab.js';
import { type CliIo, main } from '../src/index.js';

let cwd: string;
let out: string[];
let err: string[];
let server: Server;
let api: string;
let requests: { method: string; url: string; headers: IncomingHttpHeaders; body: string }[];
let notes: { id: number; body: string; system: boolean; author?: { id: number } }[];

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

let base: string;

const io = (env: CliIo['env']): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env,
  cwd,
});

const ciEnv = (over: CliIo['env'] = {}): CliIo['env'] => ({
  CI_API_V4_URL: api,
  CI_SERVER_URL: api.replace('/api/v4', ''),
  CI_PROJECT_ID: '42',
  CI_PROJECT_URL: `${api.replace('/api/v4', '')}/acme/shop`,
  CI_PROJECT_PATH: 'acme/shop',
  CI_MERGE_REQUEST_IID: '7',
  CI_MERGE_REQUEST_DIFF_BASE_SHA: base,
  CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main',
  CI_MERGE_REQUEST_TITLE: 'Add the API',
  CI_COMMIT_SHA: git('rev-parse', 'HEAD'),
  CI_PIPELINE_URL: 'https://gitlab.example/acme/shop/-/pipelines/1',
  ARCHTRAIL_GITLAB_TOKEN: 'glpat-test',
  ...over,
});

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-gitlab-'));
  out = [];
  err = [];
  requests = [];
  notes = [];
  git('init', '-q', '-b', 'main');
  await write('docs/architecture/shop.drawio', drawio(box('web', 'Web', 0)));
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  base = git('rev-parse', 'HEAD');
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
      if (request.headers['private-token'] !== 'glpat-test') return json(401, {});
      if (url.startsWith('/api/v4/projects/42/uploads')) {
        const name = /filename="([^"]+)"/.exec(body)?.[1] ?? 'x';
        return json(201, {
          url: `/uploads/abc/${name}`,
          full_path: `/-/project/42/uploads/abc/${name}`,
        });
      }
      if (url === '/api/v4/user') return json(200, { id: 7 });
      if (url.startsWith('/api/v4/projects/42/merge_requests/7/notes')) {
        if (request.method === 'GET') return json(200, notes);
        if (request.method === 'POST') {
          const note = {
            id: 100 + notes.length,
            body: JSON.parse(body).body,
            system: false,
            author: { id: 7 },
          };
          notes.push(note);
          return json(201, note);
        }
        if (request.method === 'PUT') {
          const id = Number(url.split('/').pop());
          const note = notes.find((n) => n.id === id);
          if (note && note.author?.id !== 7) return json(403, {});
          if (note) note.body = JSON.parse(body).body;
          return json(200, note);
        }
      }
      return json(404, {});
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v4`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(cwd, { recursive: true, force: true });
});

describe('gitlab comment', () => {
  it('writes one note with uploaded images, and updates it on the next push', async () => {
    expect(await main(['gitlab', 'comment'], io(ciEnv()))).toBe(0);
    expect(notes).toHaveLength(1);
    const body = notes[0]?.body ?? '';
    expect(body.startsWith('<!-- archtrail -->\n### Architecture changes')).toBe(true);
    expect(body).toContain('Compared with `main`. Unchanged parts of each diagram are faded');
    expect(body).toContain('Added **API**');
    expect(body).toMatch(
      /!\[After: Shop\]\(http:\/\/127\.0\.0\.1:\d+\/-\/project\/42\/uploads\/abc\/shop-drawio\.after\.svg\)/,
    );
    expect(body).toContain('[pipeline](https://gitlab.example/acme/shop/-/pipelines/1)');
    const uploads = requests.filter((r) => r.url.includes('/uploads'));
    expect(uploads).toHaveLength(2);
    expect(uploads[0]?.body).toContain('<svg');

    expect(await main(['gitlab', 'comment', '--no-images'], io(ciEnv()))).toBe(0);
    expect(notes).toHaveLength(1);
    expect(requests.filter((r) => r.method === 'PUT')).toHaveLength(1);
    expect(notes[0]?.body).not.toContain('uploads');
    expect(notes[0]?.body).not.toContain('faded');
  });

  it("leaves alone a note someone else wrote with archtrail's marker", async () => {
    notes.push({
      id: 1,
      body: `${NOTE_MARKER}
not ours`,
      system: false,
      author: { id: 666 },
    });
    expect(await main(['gitlab', 'comment', '--no-images'], io(ciEnv()))).toBe(0);
    expect(requests.some((r) => r.method === 'PUT')).toBe(false);
    expect(await main(['gitlab', 'comment', '--no-images'], io(ciEnv()))).toBe(0);
    expect(notes).toHaveLength(2);
    expect(notes[0]?.body).toContain('not ours');
  });

  it('writes nothing when nothing changed and there is no earlier note', async () => {
    const env = ciEnv({ CI_MERGE_REQUEST_DIFF_BASE_SHA: git('rev-parse', 'HEAD') });
    expect(await main(['gitlab', 'comment'], io(env))).toBe(0);
    expect(requests.filter((r) => r.method !== 'GET')).toHaveLength(0);
  });

  it('says what is missing outside a merge request pipeline, or without a token', async () => {
    expect(await main(['gitlab', 'comment'], io({}))).toBe(2);
    expect(err.join('\n')).toContain('CI_API_V4_URL is not set');
    err = [];
    expect(await main(['gitlab', 'comment'], io(ciEnv({ ARCHTRAIL_GITLAB_TOKEN: '' })))).toBe(2);
    expect(err.join('\n')).toContain('Set ARCHTRAIL_GITLAB_TOKEN');
  });

  it('explains a token GitLab refuses', async () => {
    expect(await main(['gitlab', 'comment'], io(ciEnv({ ARCHTRAIL_GITLAB_TOKEN: 'wrong' })))).toBe(
      1,
    );
    expect(err.join('\n')).toContain('api scope');
  });
});
