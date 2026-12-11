import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { diffCommand, diffMarkdown } from './diff.js';
import { type CliIo, UsageError } from './io.js';
import { notifyCommand } from './notify.js';
import { loadSource, parseCommandArgs } from './options.js';
import { reviewContext } from './review.js';
import { HttpError, updateFirst } from './review-comment.js';
import { parseSavedDiff } from './saved-diff.js';

export const GITLAB_HELP = `Usage: archtrail gitlab comment [dir] [options]

Comments on a GitLab merge request with what it changes in the architecture: one
note, updated on every push, with before and after images of each changed diagram,
uploaded to the project.

Runs in a merge request pipeline and reads GitLab's predefined CI/CD variables. Needs
ARCHTRAIL_GITLAB_TOKEN: a project access token with the api scope and the Developer
role, as a masked CI/CD variable. The repository needs its full history (GIT_DEPTH: 0).
The template that sets this up: https://archtrail.github.io/archtrail/p/guides-gitlab.html

Options:
      --no-images              Comment without images
      --strict                 Apply the strict rules of the config file; exit with 1
                               when code changed without its diagrams
      --to <list>              When the model changed, also send architecture.changed
                               to these connectors: webhook, slack, teams (see notify)
      --plantuml-jar <path>, --plantuml-server <url>, --kroki <url>,
      --allow-public-server    Rendering, as for build
  -c, --config <file>          Config file
  -h, --help                   Show this help`;

const GITLAB_OPTIONS = {
  images: { type: 'boolean' },
  strict: { type: 'boolean' },
  to: { type: 'string', multiple: true },
  'plantuml-jar': { type: 'string' },
  'plantuml-server': { type: 'string' },
  kroki: { type: 'string' },
  'allow-public-server': { type: 'boolean' },
  config: { type: 'string', short: 'c' },
  help: { type: 'boolean', short: 'h' },
} as const;

/** Marks archtrail's note, so the next push updates it instead of adding one. */
export const NOTE_MARKER = '<!-- archtrail -->';
/** GitLab's limit is 1,000,000 characters. */
const MAX_NOTE = 900_000;

export async function gitlabCommand(
  args: string[],
  io: CliIo,
  version: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const [sub, ...rest] = args;
  if (sub === undefined || sub === '-h' || sub === '--help') {
    io.stdout(GITLAB_HELP);
    return sub === undefined ? 2 : 0;
  }
  if (sub !== 'comment') throw new UsageError(`Unknown gitlab command: ${sub}. Known: comment.`);
  const { values, positionals } = parseCommandArgs(rest, GITLAB_OPTIONS);
  if (values.help) {
    io.stdout(GITLAB_HELP);
    return 0;
  }

  const env = io.env;
  const need = (name: string): string => {
    const value = env[name];
    if (!value) {
      throw new UsageError(
        `${name} is not set: run this in a GitLab merge request pipeline (rules: - if: $CI_PIPELINE_SOURCE == "merge_request_event").`,
      );
    }
    return value;
  };
  const api = need('CI_API_V4_URL').replace(/\/+$/, '');
  const project = need('CI_PROJECT_ID');
  const iid = need('CI_MERGE_REQUEST_IID');
  const base = need('CI_MERGE_REQUEST_DIFF_BASE_SHA');
  const head = env.CI_COMMIT_SHA || 'HEAD';
  const token = env.ARCHTRAIL_GITLAB_TOKEN || env.GITLAB_TOKEN;
  if (!token) {
    throw new UsageError(
      'Set ARCHTRAIL_GITLAB_TOKEN: a project access token with the api scope, as a masked CI/CD variable.',
    );
  }
  const gitlab = client(api, token, fetchImpl);
  const notes = `/projects/${encodeURIComponent(project)}/merge_requests/${encodeURIComponent(iid)}/notes`;

  const work = await mkdtemp(join(tmpdir(), 'archtrail-gitlab-'));
  try {
    // --- What changed, with images. --------------------------------------------------
    const imagesDir = join(work, 'images');
    const passed = [
      ...(values.config !== undefined ? ['--config', values.config] : []),
      ...(values['plantuml-jar'] !== undefined ? ['--plantuml-jar', values['plantuml-jar']] : []),
      ...(values['plantuml-server'] !== undefined
        ? ['--plantuml-server', values['plantuml-server']]
        : []),
      ...(values.kroki !== undefined ? ['--kroki', values.kroki] : []),
      ...(values['allow-public-server'] ? ['--allow-public-server'] : []),
    ];
    const json: string[] = [];
    const quiet: CliIo = {
      ...io,
      stdout: (text) => json.push(text),
      env: { ...env, GITHUB_STEP_SUMMARY: '' },
    };
    const diffArgs = [
      `${base}..${head}`,
      ...positionals,
      '--format',
      'json',
      ...(values.images === false ? [] : ['--images', imagesDir]),
      ...(values.strict ? ['--strict'] : []),
      ...passed,
    ];
    const diffExit = await diffCommand(diffArgs, quiet);
    const diffFile = join(work, 'diff.json');
    await writeFile(diffFile, json.join('\n'));
    const saved = parseSavedDiff(json.join('\n'), 'the diff');
    const changed = saved.diagrams.length;
    const strict = saved.strict?.length ?? 0;

    const existing = await findNotes(gitlab, notes);
    if (changed === 0 && strict === 0 && existing.length === 0) {
      io.stderr('No architecture changes, and no earlier note to update.');
      return diffExit;
    }

    // --- Images, uploaded to the project. --------------------------------------------
    const urls = new Map<string, string>();
    const server = (env.CI_SERVER_URL || new URL(api).origin).replace(/\/+$/, '');
    const projectUrl = (env.CI_PROJECT_URL || '').replace(/\/+$/, '');
    for (const diagram of saved.diagrams) {
      for (const file of [diagram.images?.before, diagram.images?.after]) {
        if (file === undefined || urls.has(file)) continue;
        const uploaded = await gitlab.upload(
          `/projects/${encodeURIComponent(project)}/uploads`,
          basename(file),
          await readFile(join(imagesDir, file)),
        );
        // GitLab 17 returns a full path; older versions a path under the project.
        const url = uploaded.full_path?.startsWith('/')
          ? `${server}${uploaded.full_path}`
          : `${projectUrl}${uploaded.url}`;
        urls.set(file, url);
      }
    }

    // --- The note. --------------------------------------------------------------------
    let body: string;
    if (changed === 0 && strict === 0) {
      body = '### Architecture changes\n\nNo architecture changes in this merge request any more.';
    } else {
      const { config, sourceDir } = await loadSource(values, positionals, quiet);
      const title = env.CI_MERGE_REQUEST_TITLE;
      const context = await reviewContext(saved, {
        sourceDir,
        config,
        ...(saved.tickets && { tickets: saved.tickets }),
        ...(title && { ticketText: [title.slice(0, 500)] }),
      });
      const markdown = diffMarkdown(saved, saved.range, head, (file) => urls.get(file), context);
      // Replace the heading and range line with one about the merge request.
      const sections = markdown.trim().split('\n\n').slice(2);
      const target = (env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME || 'the target branch').replaceAll(
        '`',
        "'",
      );
      body = [
        '### Architecture changes',
        `Compared with \`${target}\`.${urls.size > 0 ? ' Unchanged parts of each diagram are faded; changes are framed and tagged **NEW**, **CHANGED** or **REMOVED**.' : ''}`,
        ...sections,
      ].join('\n\n');
    }
    const pipeline = env.CI_PIPELINE_URL ? ` · [pipeline](${env.CI_PIPELINE_URL})` : '';
    const footer = `<sub>[archtrail](https://github.com/archtrail/archtrail) · commit ${head.slice(0, 8)}${pipeline}</sub>`;
    const room = MAX_NOTE - NOTE_MARKER.length - footer.length - 100;
    if (body.length > room) {
      body = `${body.slice(0, room)}\n\n…the diff is too long for a note; the pipeline has all of it.`;
    }
    body = `${NOTE_MARKER}\n${body}\n\n${footer}`;

    const updated = await updateFirst(existing, (id) =>
      gitlab.request('PUT', `${notes}/${id}`, { body }),
    );
    if (!updated) await gitlab.request('POST', notes, { body });
    io.stderr(`${updated ? 'Updated' : 'Wrote'} the note on merge request !${iid}`);

    // --- Connectors. ------------------------------------------------------------------
    if (values.to && changed > 0) {
      const mergeRequestUrl = projectUrl ? `${projectUrl}/-/merge_requests/${iid}` : undefined;
      const notifyIo: CliIo = {
        ...io,
        env: { ...env, GITHUB_REPOSITORY: env.CI_PROJECT_PATH ?? env.GITHUB_REPOSITORY },
      };
      const sent = await notifyCommand(
        [
          'architecture.changed',
          '--from-json',
          diffFile,
          '--pull-request',
          iid,
          ...(env.CI_MERGE_REQUEST_TITLE
            ? ['--pull-request-title', env.CI_MERGE_REQUEST_TITLE]
            : []),
          ...(mergeRequestUrl ? ['--pull-request-url', mergeRequestUrl] : []),
          ...values.to.flatMap((to) => ['--to', to]),
          ...(values.config !== undefined ? ['--config', values.config] : []),
        ],
        notifyIo,
        version,
        fetchImpl,
      );
      if (sent !== 0) io.stderr('warning: architecture.changed was not delivered everywhere.');
    }
    return diffExit;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

interface GitLabClient {
  request(method: string, path: string, body?: unknown): Promise<unknown>;
  upload(path: string, name: string, data: Buffer): Promise<{ url: string; full_path?: string }>;
}

function client(api: string, token: string, fetchImpl: typeof fetch): GitLabClient {
  const call = async (method: string, path: string, init: RequestInit): Promise<unknown> => {
    const response = await fetchImpl(`${api}${path}`, {
      ...init,
      method,
      headers: { 'PRIVATE-TOKEN': token, ...(init.headers as Record<string, string>) },
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    if (!response.ok) {
      const hint =
        response.status === 401 || response.status === 403
          ? ' (check that ARCHTRAIL_GITLAB_TOKEN has the api scope and the Developer role)'
          : '';
      throw new HttpError(
        `GitLab ${method} ${path}: HTTP ${response.status}${hint}`,
        response.status,
      );
    }
    return text ? JSON.parse(text) : undefined;
  };
  return {
    request: (method, path, body) =>
      call(method, path, {
        ...(body !== undefined && {
          body: JSON.stringify(body),
          headers: { 'Content-Type': 'application/json' },
        }),
      }),
    upload: async (path, name, data) => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(data)], { type: 'image/svg+xml' }), name);
      return (await call('POST', path, { body: form })) as { url: string; full_path?: string };
    },
  };
}

/**
 * Notes that may be archtrail's, oldest first: those that start with the marker, written
 * by the token's user when GitLab says who that is. Anyone can write the marker, so the
 * caller updates the first one it may edit.
 */
async function findNotes(gitlab: GitLabClient, notes: string): Promise<number[]> {
  const me = await gitlab
    .request('GET', '/user')
    .then((user) => (user as { id?: number } | undefined)?.id)
    .catch(() => undefined);
  const found: number[] = [];
  for (let page = 1; page <= 50; page++) {
    const list = (await gitlab.request(
      'GET',
      `${notes}?per_page=100&page=${page}&sort=asc&order_by=created_at`,
    )) as { id: number; body?: string; system?: boolean; author?: { id?: number } }[];
    for (const note of list) {
      if (note.system || !note.body?.startsWith(NOTE_MARKER)) continue;
      if (me === undefined || note.author?.id === me) found.push(note.id);
    }
    if (list.length < 100) break;
  }
  return found;
}
