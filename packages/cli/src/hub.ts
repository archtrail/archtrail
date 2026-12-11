import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import {
  type ArchitectureDiff,
  buildProjectModel,
  createManifest,
  diffArchitecture,
  discoverProject,
  discoverProjectAtRevision,
  findTicketKeys,
  isEmptyDiff,
  listCommits,
  type Manifest,
  readDecisions,
  readRepositoryInfo,
} from '@archtrail/core';
import {
  buildHubIndex,
  fetchManifest,
  HUB_CONFIG_FILES,
  type HubConfig,
  HubConfigError,
  type HubInput,
  type HubIssue,
  type HubSource,
  parseHubConfig,
  sourceLabel,
} from '@archtrail/hub';
import { buildHubSite } from '@archtrail/viewer';
import { loadConfig } from './config.js';
import { writeJobSummary } from './github.js';
import { type CliIo, UsageError } from './io.js';
import { plural } from './markdown-text.js';
import { concerned, deliver, newEvent } from './notify.js';
import { DEFAULT_SOURCE_DIR, findDecisionsDir, parseCommandArgs } from './options.js';

export const DEFAULT_HUB_OUT_DIR = '_hub';

export const HUB_HELP = `Usage: archtrail hub build [options]

Builds the hub: one static site for the architecture of many repositories, with a plan
of every system by domain, the dependencies between them, owners and search.

Repositories are listed in archtrail.hub.yml:

  title: Acme Architecture
  repositories:
    - acme/payments                 # cloned; the hub reads its diagrams
    - repository: acme/orders
      ref: main                     # branch or tag (default: the default branch)
      source: docs/architecture     # default: its archtrail config, else ${DEFAULT_SOURCE_DIR}
      site: https://acme.github.io/orders/   # link diagrams to its published site
    - url: https://acme.github.io/shop/architecture.json   # a published manifest

Options:
  -c, --config <file>    Hub file (default: ${HUB_CONFIG_FILES.join(' or ')})
  -o, --out <dir>        Output directory (default: ${DEFAULT_HUB_OUT_DIR})
  -t, --title <text>     Hub title (default: the title in the hub file)
      --concurrency <n>  Repositories read at the same time (default: 4)
      --fail-on-error    Exit with 1 when a repository could not be read; the site is
                         still built from the others
      --previous <file|url>
                         The hub.json of the previous build, such as the published one:
                         repositories whose commit changed since are compared with it
      --notify           Send architecture.merged to ARCHTRAIL_WEBHOOK_URL, when set, for
                         every cloned repository whose model changed since --previous,
                         as the Action does for one repository (signed with
                         ARCHTRAIL_WEBHOOK_SECRET when set)
  -h, --help             Show this help

Repositories are cloned over HTTPS from GITHUB_SERVER_URL (default https://github.com)
with the token in ARCHTRAIL_HUB_TOKEN, else GITHUB_TOKEN, when one is set. Private
repositories need a token that can read them. Nothing is rendered: the hub links to
each repository's site or files.`;

const HUB_OPTIONS = {
  config: { type: 'string', short: 'c' },
  out: { type: 'string', short: 'o' },
  title: { type: 'string', short: 't' },
  concurrency: { type: 'string' },
  'fail-on-error': { type: 'boolean' },
  previous: { type: 'string' },
  notify: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

export async function hubCommand(args: string[], io: CliIo, version: string): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, HUB_OPTIONS);
  if (values.help) {
    io.stdout(HUB_HELP);
    return 0;
  }
  const [action, ...extra] = positionals;
  if (action !== 'build' || extra.length > 0) {
    throw new UsageError(
      action === undefined
        ? 'Missing subcommand: archtrail hub build'
        : `Unknown hub subcommand: ${positionals.join(' ')}`,
    );
  }
  const concurrency = Number(values.concurrency ?? 4);
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new UsageError(
      `--concurrency must be a positive whole number, got ${values.concurrency}`,
    );
  }

  const webhook = io.env.ARCHTRAIL_WEBHOOK_URL || undefined;
  if (webhook !== undefined && !/^https?:\/\//.test(webhook)) {
    throw new UsageError(`ARCHTRAIL_WEBHOOK_URL is not an http(s) URL: ${webhook}`);
  }
  if (values.notify && values.previous === undefined) {
    throw new UsageError('--notify needs --previous: changes are found by comparing with it.');
  }

  const { config, file } = await loadHubConfig(io, values.config);
  io.stderr(`Using hub file ${file}`);
  const outDir = resolve(io.cwd, values.out ?? DEFAULT_HUB_OUT_DIR);
  const title = values.title ?? config.title;

  const previous =
    values.previous === undefined
      ? new Map<string, string>()
      : await previousCommits(values.previous, io);
  const issues: HubIssue[] = [];
  const changes: Change[] = [];
  const results = await mapLimit(config.sources, concurrency, async (source) => {
    const label = sourceLabel(source);
    try {
      const { input, change } = await collect(source, io, version, previous.get(label));
      io.stdout(`  read    ${label} (${plural(input.manifest.diagrams.length, 'diagram')})`);
      if (change) changes.push(change);
      return input;
    } catch (error) {
      const message = (error as Error).message;
      io.stderr(`error: ${label}: ${message}`);
      issues.push({ severity: 'error', source: label, message });
      return undefined;
    }
  });
  const inputs = results.filter((input): input is HubInput => input !== undefined);

  const index = buildHubIndex(inputs, { issues, ...(title !== undefined && { title }) });
  for (const issue of index.issues.slice(issues.length)) {
    io.stderr(`warning: ${issue.source}: ${issue.message}`);
  }
  const result = await buildHubSite({ index, outDir, generatorVersion: version });
  io.stdout(
    `Built the hub: ${plural(result.systems, 'system')} and ${plural(result.edges, 'dependency', 'dependencies')} from ${inputs.length} of ${plural(config.sources.length, 'repository', 'repositories')} into ${outDir}`,
  );

  let undelivered = 0;
  if (values.notify && webhook === undefined) {
    io.stderr('No ARCHTRAIL_WEBHOOK_URL: no events sent.');
  } else if (values.notify) {
    for (const change of changes) {
      const event = newEvent('architecture.merged', version, change.repository);
      Object.assign(event, change.concerns, { diff: change.diff });
      if (!(await deliver(webhook as string, event, JSON.stringify(event), io, fetch)))
        undelivered++;
    }
    io.stdout(
      `Sent ${changes.length - undelivered} of ${changes.length} architecture.merged events`,
    );
  } else if (changes.length > 0) {
    io.stdout(`${changes.length} repositories changed their architecture since the previous build`);
  }

  await writeJobSummary(hubSummary(config.sources, inputs, index.issues, result), io);
  return (issues.length > 0 && values['fail-on-error']) || undelivered > 0 ? 1 : 0;
}

/** A cloned repository whose model changed since the previous build. */
interface Change {
  repository: string;
  diff: ArchitectureDiff & { range: string; base: string; head: string; tickets: string[] };
  concerns: Awaited<ReturnType<typeof concerned>>;
}

/** The commit each repository was indexed at in a previous `hub.json`, by source. */
async function previousCommits(where: string, io: CliIo): Promise<Map<string, string>> {
  let text: string;
  try {
    if (/^https?:\/\//.test(where)) {
      const response = await fetch(where, { signal: AbortSignal.timeout(30_000) });
      if (response.status === 404) {
        io.stderr(`No previous hub at ${where}: nothing to compare with yet.`);
        return new Map();
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      text = await response.text();
    } else {
      try {
        text = await readFile(resolve(io.cwd, where), 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        io.stderr(`No previous hub at ${where}: nothing to compare with yet.`);
        return new Map();
      }
    }
  } catch (error) {
    io.stderr(`warning: cannot read the previous hub ${where}: ${(error as Error).message}`);
    return new Map();
  }
  const commits = new Map<string, string>();
  try {
    const data = JSON.parse(text) as {
      systems?: { source?: unknown; repository?: { commit?: unknown } }[];
    };
    for (const system of data.systems ?? []) {
      const commit = system.repository?.commit;
      if (
        typeof system.source === 'string' &&
        typeof commit === 'string' &&
        /^[0-9a-f]{7,64}$/.test(commit)
      ) {
        commits.set(system.source, commit);
      }
    }
  } catch {
    io.stderr(`warning: the previous hub ${where} is not a hub.json`);
  }
  return commits;
}

async function loadHubConfig(
  io: CliIo,
  explicit: string | undefined,
): Promise<{ config: HubConfig; file: string }> {
  let file: string | undefined;
  if (explicit !== undefined) file = resolve(io.cwd, explicit);
  else {
    for (const name of HUB_CONFIG_FILES) {
      const candidate = resolve(io.cwd, name);
      if (await exists(candidate)) {
        file = candidate;
        break;
      }
    }
  }
  if (file === undefined) {
    throw new UsageError(`No hub file: create ${HUB_CONFIG_FILES[0]}, or pass --config.`);
  }
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    throw new UsageError(`Cannot read the hub file ${file}`);
  }
  try {
    return { config: parseHubConfig(text), file };
  } catch (error) {
    if (error instanceof HubConfigError) throw new Error(`${file}: ${error.message}`);
    throw error;
  }
}

async function collect(
  source: HubSource,
  io: CliIo,
  version: string,
  previousCommit: string | undefined,
): Promise<{ input: HubInput; change?: Change }> {
  if (source.kind === 'url') {
    return {
      input: { source: source.url, manifest: await fetchManifest(source.url), site: source.site },
    };
  }
  const { manifest, change } = await manifestFromClone(source, io, version, previousCommit);
  return {
    input: {
      source: source.repository,
      manifest,
      ...(source.site !== undefined && { site: source.site }),
    },
    ...(change && { change }),
  };
}

/**
 * Clones a repository at depth 1 and builds its manifest, without rendering anything.
 * With the commit it was indexed at before, also compares the two.
 */
export async function manifestFromClone(
  source: Extract<HubSource, { kind: 'repository' }>,
  io: CliIo,
  version: string,
  previousCommit?: string,
): Promise<{ manifest: Manifest; change?: Change }> {
  const server = (io.env.GITHUB_SERVER_URL ?? 'https://github.com').replace(/\/+$/, '');
  const token = io.env.ARCHTRAIL_HUB_TOKEN || io.env.GITHUB_TOKEN;
  const dir = await mkdtemp(join(tmpdir(), 'archtrail-hub-'));
  try {
    // The token goes in a header for this one command: never in the URL, never in .git/config.
    const auth = token
      ? [
          '-c',
          `http.extraHeader=Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
        ]
      : [];
    await git(
      [
        ...auth,
        'clone',
        '--quiet',
        '--depth',
        '1',
        '--no-tags',
        ...(source.ref !== undefined ? ['--branch', source.ref] : []),
        '--',
        `${server}/${source.repository}.git`,
        dir,
      ],
      io,
      token,
    );

    const config = await loadConfig(dir);
    const sourceDir = inside(
      dir,
      source.source !== undefined
        ? resolve(dir, source.source)
        : (config?.source ?? resolve(dir, DEFAULT_SOURCE_DIR)),
      'The diagrams directory',
    );
    if (!(await exists(sourceDir))) {
      throw new Error(
        `No diagrams directory ${relative(dir, sourceDir).replaceAll('\\', '/')}; set source in the hub file.`,
      );
    }
    const project = await discoverProject(sourceDir, {
      ...(config?.ignore && { ignore: config.ignore }),
    });
    const quiet: CliIo = { ...io, cwd: dir, stdout: () => {}, stderr: () => {} };
    const decisionsDir = await findDecisionsDir({}, config, quiet);
    const decisions =
      decisionsDir && isInside(dir, decisionsDir)
        ? (await readDecisions(decisionsDir, { sourceDir, diagrams: project.diagrams })).decisions
        : undefined;
    const repository = await readRepositoryInfo(sourceDir);

    let change: Change | undefined;
    if (
      previousCommit !== undefined &&
      repository.commit !== undefined &&
      !repository.commit.startsWith(previousCommit)
    ) {
      try {
        await git(
          [...auth, 'fetch', '--quiet', '--depth', '1', 'origin', previousCommit],
          io,
          token,
          dir,
        );
        const base = await discoverProjectAtRevision(sourceDir, previousCommit, {
          ...(config?.ignore && { ignore: config.ignore }),
        });
        const diff = diffArchitecture(base.diagrams, project.diagrams, {
          identity: project.identity,
        });
        if (!isEmptyDiff(diff)) {
          const saved = {
            range: `${previousCommit}..${repository.commit}`,
            base: previousCommit,
            head: repository.commit,
            ...diff,
            tickets: await ticketsSince(previousCommit, auth, io, token, dir),
          };
          change = {
            repository: source.repository,
            diff: saved,
            concerns: await concerned(saved, sourceDir, config),
          };
        }
      } catch (error) {
        io.stderr(
          `warning: ${source.repository}: cannot compare with ${previousCommit.slice(0, 7)}: ${(error as Error).message}`,
        );
      }
    }

    const manifest = createManifest({
      diagrams: project.diagrams,
      title: config?.title ?? source.repository.split('/')[1] ?? source.repository,
      generatorVersion: version,
      repository,
      ...(project.system && { system: project.system }),
      model: buildProjectModel(project.diagrams, project.identity),
      ...(decisions && { decisions }),
    });
    return { manifest, ...(change && { change }) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** How far back the hub reads commit messages for ticket keys. */
const TICKET_HISTORY = 200;

/**
 * Ticket keys in the messages of the commits after `previous`. The clone is shallow, so
 * this deepens it; when `previous` is still out of reach, it gives none rather than guess.
 */
async function ticketsSince(
  previous: string,
  auth: string[],
  io: CliIo,
  token: string | undefined,
  dir: string,
): Promise<string[]> {
  try {
    await git(
      [...auth, 'fetch', '--quiet', '--no-tags', `--deepen=${TICKET_HISTORY}`, 'origin'],
      io,
      token,
      dir,
    );
    await git(['merge-base', '--is-ancestor', previous, 'HEAD'], io, undefined, dir);
    const commits = await listCommits(dir, previous, 'HEAD');
    return findTicketKeys(commits.map((commit) => commit.message));
  } catch {
    return [];
  }
}

/** A repository's config must not send the hub to read files outside the clone. */
function inside(root: string, path: string, what: string): string {
  if (!isInside(root, path)) throw new Error(`${what} is outside the repository: ${path}`);
  return path;
}

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function git(args: string[], io: CliIo, secret: string | undefined, cwd?: string): Promise<void> {
  const what = args.find((arg) => arg === 'clone' || arg === 'fetch') ?? 'git';
  return new Promise((done, fail) => {
    execFile(
      'git',
      args,
      {
        ...(cwd !== undefined && { cwd }),
        windowsHide: true,
        env: { ...io.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '' } as NodeJS.ProcessEnv,
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, _stdout, stderr) => {
        if (!error) return done();
        // git's first `fatal:` or `error:` line says what went wrong; later lines are hints.
        const lines = String(stderr || error.message)
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        let message =
          lines.find((line) => /^(?:fatal|error):/.test(line)) ?? lines.at(-1) ?? 'unknown error';
        if (secret) message = message.replaceAll(secret, '***');
        fail(new Error(`git ${what} failed: ${message}`));
      },
    );
  });
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Runs `run` on every item, at most `limit` at a time, keeping the order of results. */
async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await run(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function hubSummary(
  sources: readonly HubSource[],
  inputs: readonly HubInput[],
  issues: readonly HubIssue[],
  result: { systems: number; edges: number },
): string {
  const read = new Set(inputs.map((input) => input.source));
  const rows = sources.map((source) => {
    const label = sourceLabel(source);
    const input = inputs.find((i) => i.source === label);
    const problem = issues.find((i) => i.source === label && i.severity === 'error');
    return read.has(label)
      ? `| ✓ | \`${label}\` | ${input?.manifest.system?.name ?? ''} | ${input?.manifest.diagrams.length ?? 0} |`
      : `| ✗ | \`${label}\` | ${(problem?.message ?? '').replaceAll('|', '\\|')} | |`;
  });
  return [
    '### archtrail hub',
    '',
    `${plural(result.systems, 'system')}, ${plural(result.edges, 'dependency', 'dependencies')}, from ${inputs.length} of ${plural(sources.length, 'repository', 'repositories')}.`,
    '',
    '| | Repository | System | Diagrams |',
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}
