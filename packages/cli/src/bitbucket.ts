import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mergeBase } from '@archtrail/core';
import { diffCommand, diffMarkdown } from './diff.js';
import { type CliIo, UsageError } from './io.js';
import { notifyCommand } from './notify.js';
import { loadSource, parseCommandArgs } from './options.js';
import { reviewContext } from './review.js';
import { HttpError, updateFirst } from './review-comment.js';
import { parseSavedDiff } from './saved-diff.js';

export const BITBUCKET_HELP = `Usage: archtrail bitbucket comment [dir] [options]

Comments on a Bitbucket Cloud pull request with what it changes in the architecture:
one comment, updated on every push.

Runs in a pull request pipeline (the pull-requests section of bitbucket-pipelines.yml)
and reads Bitbucket's pipeline variables. Compares with the merge base of the
destination branch, which must be fetched (origin/<branch>), and the commit built.
Needs ARCHTRAIL_BITBUCKET_TOKEN: a repository access token with the pullrequest:write
scope, as a secured repository variable. With an API token instead, also set
ARCHTRAIL_BITBUCKET_USER to its account's email.
Guide: https://archtrail.github.io/archtrail/p/guides-bitbucket.html

Bitbucket has no attachments for pull request comments, so the comment has no images
unless they are published somewhere: write them with --images <dir> (as pipeline
artifacts, for instance) and give their base URL with --images-url.

Options:
      --base <ref>             Compare with the merge base of this ref instead of
                               origin/<destination branch>
      --images <dir>           Write before and after SVGs of each changed diagram
      --images-url <url>       Where those images are published, to show them
      --strict                 Apply the strict rules of the config file; exit with 1
                               when code changed without its diagrams
      --to <list>              When the model changed, also send architecture.changed
                               to these connectors: webhook, slack, teams (see notify)
      --plantuml-jar <path>, --plantuml-server <url>, --kroki <url>,
      --allow-public-server    Rendering, as for build
  -c, --config <file>          Config file
  -h, --help                   Show this help`;

const BITBUCKET_OPTIONS = {
  base: { type: 'string' },
  images: { type: 'string' },
  'images-url': { type: 'string' },
  strict: { type: 'boolean' },
  to: { type: 'string', multiple: true },
  'plantuml-jar': { type: 'string' },
  'plantuml-server': { type: 'string' },
  kroki: { type: 'string' },
  'allow-public-server': { type: 'boolean' },
  config: { type: 'string', short: 'c' },
  help: { type: 'boolean', short: 'h' },
} as const;

/**
 * Marks archtrail's comment, so the next push updates it instead of adding one: a Markdown
 * link definition, which Bitbucket keeps in the raw text and does not show.
 */
export const COMMENT_MARKER = '[//]: # (archtrail)';
/** Bitbucket does not document a limit; this one is safe. */
const MAX_COMMENT = 30_000;
const DEFAULT_API = 'https://api.bitbucket.org/2.0';

export async function bitbucketCommand(
  args: string[],
  io: CliIo,
  version: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const [sub, ...rest] = args;
  if (sub === undefined || sub === '-h' || sub === '--help') {
    io.stdout(BITBUCKET_HELP);
    return sub === undefined ? 2 : 0;
  }
  if (sub !== 'comment') {
    throw new UsageError(`Unknown bitbucket command: ${sub}. Known: comment.`);
  }
  const { values, positionals } = parseCommandArgs(rest, BITBUCKET_OPTIONS);
  if (values.help) {
    io.stdout(BITBUCKET_HELP);
    return 0;
  }

  const env = io.env;
  const need = (name: string): string => {
    const value = env[name];
    if (!value) {
      throw new UsageError(
        `${name} is not set: run this in a Bitbucket pull request pipeline (the pull-requests section of bitbucket-pipelines.yml).`,
      );
    }
    return value;
  };
  const workspace = need('BITBUCKET_WORKSPACE');
  const repo = need('BITBUCKET_REPO_SLUG');
  const id = need('BITBUCKET_PR_ID');
  const destination = need('BITBUCKET_PR_DESTINATION_BRANCH');
  const head = env.BITBUCKET_COMMIT || 'HEAD';
  const token = env.ARCHTRAIL_BITBUCKET_TOKEN;
  if (!token) {
    throw new UsageError(
      'Set ARCHTRAIL_BITBUCKET_TOKEN: a repository access token with the pullrequest:write scope, as a secured repository variable.',
    );
  }
  const user = env.ARCHTRAIL_BITBUCKET_USER;
  const authorization = user
    ? `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`
    : `Bearer ${token}`;
  const api = (env.ARCHTRAIL_BITBUCKET_API_URL || DEFAULT_API).replace(/\/+$/, '');
  const bitbucket = client(api, authorization, fetchImpl);
  const comments = `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repo)}/pullrequests/${encodeURIComponent(id)}/comments`;

  const baseRef = values.base ?? `origin/${destination}`;
  let base: string;
  try {
    base = await mergeBase(io.cwd, baseRef, head);
  } catch (error) {
    throw new UsageError(
      `Cannot find where this pull request starts (${error instanceof Error ? error.message : String(error)}). Fetch the destination branch first: git fetch origin "+refs/heads/${destination}:refs/remotes/origin/${destination}", with clone depth: full.`,
    );
  }

  const work = await mkdtemp(join(tmpdir(), 'archtrail-bitbucket-'));
  try {
    // --- What changed. --------------------------------------------------------------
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
    const diffExit = await diffCommand(
      [
        `${base}..${head}`,
        ...positionals,
        '--format',
        'json',
        ...(values.images !== undefined ? ['--images', values.images] : []),
        ...(values.strict ? ['--strict'] : []),
        ...passed,
      ],
      quiet,
    );
    const diffFile = join(work, 'diff.json');
    await writeFile(diffFile, json.join('\n'));
    const saved = parseSavedDiff(json.join('\n'), 'the diff');
    const changed = saved.diagrams.length;
    const strict = saved.strict?.length ?? 0;

    const existing = await findComments(bitbucket, api, comments);
    if (changed === 0 && strict === 0 && existing.length === 0) {
      io.stderr('No architecture changes, and no earlier comment to update.');
      return diffExit;
    }

    // --- The comment. -----------------------------------------------------------------
    let body: string;
    if (changed === 0 && strict === 0) {
      body = '### Architecture changes\n\nNo architecture changes in this pull request any more.';
    } else {
      const { config, sourceDir } = await loadSource(values, positionals, quiet);
      const context = await reviewContext(saved, {
        sourceDir,
        config,
        ...(saved.tickets && { tickets: saved.tickets }),
        ...(env.BITBUCKET_BRANCH && { ticketText: [env.BITBUCKET_BRANCH] }),
      });
      const imagesUrl = values['images-url']?.replace(/\/+$/, '');
      const markdown = diffMarkdown(saved, saved.range, head, imagesUrl, context);
      // Replace the heading and range line with one about the pull request.
      const sections = markdown.trim().split('\n\n').slice(2);
      body = [
        '### Architecture changes',
        `Compared with \`${destination.replaceAll('`', "'")}\`.${imagesUrl ? ' Unchanged parts of each diagram are faded; changes are framed and tagged **NEW**, **CHANGED** or **REMOVED**.' : ''}`,
        ...sections,
      ].join('\n\n');
    }
    const pipelineUrl =
      env.BITBUCKET_GIT_HTTP_ORIGIN && env.BITBUCKET_BUILD_NUMBER
        ? `${env.BITBUCKET_GIT_HTTP_ORIGIN.replace(/^http:/, 'https:')}/pipelines/results/${env.BITBUCKET_BUILD_NUMBER}`
        : undefined;
    const footer = `*[archtrail](https://github.com/archtrail/archtrail) · commit ${head.slice(0, 8)}${pipelineUrl ? ` · [pipeline](${pipelineUrl})` : ''}*`;
    const room = MAX_COMMENT - COMMENT_MARKER.length - footer.length - 100;
    if (body.length > room) {
      body = `${body.slice(0, room)}\n\n…the diff is too long for a comment; the pipeline has all of it.`;
    }
    const content = { content: { raw: `${COMMENT_MARKER}\n\n${body}\n\n${footer}` } };

    const updated = await updateFirst(existing, (commentId) =>
      bitbucket('PUT', `${comments}/${commentId}`, content),
    );
    if (!updated) await bitbucket('POST', comments, content);
    io.stderr(`${updated ? 'Updated' : 'Wrote'} the comment on pull request #${id}`);

    // --- Connectors. ------------------------------------------------------------------
    if (values.to && changed > 0) {
      const origin = env.BITBUCKET_GIT_HTTP_ORIGIN?.replace(/^http:/, 'https:');
      const notifyIo: CliIo = {
        ...io,
        env: { ...env, GITHUB_REPOSITORY: env.BITBUCKET_REPO_FULL_NAME ?? env.GITHUB_REPOSITORY },
      };
      const sent = await notifyCommand(
        [
          'architecture.changed',
          '--from-json',
          diffFile,
          '--pull-request',
          id,
          ...(origin ? ['--pull-request-url', `${origin}/pull-requests/${id}`] : []),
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

type BitbucketClient = (method: string, path: string, body?: unknown) => Promise<unknown>;

function client(api: string, authorization: string, fetchImpl: typeof fetch): BitbucketClient {
  return async (method, path, body) => {
    const url = /^https?:\/\//.test(path) ? path : `${api}${path}`;
    const response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: authorization,
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    if (!response.ok) {
      const hint =
        response.status === 401 || response.status === 403
          ? ' (check that ARCHTRAIL_BITBUCKET_TOKEN has the pullrequest:write scope)'
          : '';
      throw new HttpError(
        `Bitbucket ${method} ${new URL(url).pathname}: HTTP ${response.status}${hint}`,
        response.status,
      );
    }
    return text ? JSON.parse(text) : undefined;
  };
}

interface CommentPage {
  values: {
    id: number;
    deleted?: boolean;
    content?: { raw?: string };
    user?: { uuid?: string };
  }[];
  next?: string;
}

/**
 * Comments that may be archtrail's, oldest first: those that start with the marker,
 * written by the token's user when Bitbucket says who that is. Anyone can write the
 * marker, so the caller updates the first one it may edit.
 */
async function findComments(
  bitbucket: BitbucketClient,
  api: string,
  comments: string,
): Promise<number[]> {
  const me = await bitbucket('GET', '/user')
    .then((user) => (user as { uuid?: string } | undefined)?.uuid)
    .catch(() => undefined);
  const origin = new URL(api).origin;
  const found: number[] = [];
  let next: string | undefined = `${comments}?pagelen=100`;
  for (let page = 0; next && page < 50; page++) {
    const result = (await bitbucket('GET', next)) as CommentPage;
    for (const comment of result.values) {
      if (comment.deleted || !comment.content?.raw?.startsWith(COMMENT_MARKER)) continue;
      if (me === undefined || comment.user?.uuid === me) found.push(comment.id);
    }
    // Only follow pages on the API itself: the token goes with every request.
    next = result.next && new URL(result.next).origin === origin ? result.next : undefined;
  }
  return found;
}
