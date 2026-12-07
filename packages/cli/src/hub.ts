import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import {
  buildProjectModel,
  createManifest,
  discoverProject,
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

  const { config, file } = await loadHubConfig(io, values.config);
  io.stderr(`Using hub file ${file}`);
  const outDir = resolve(io.cwd, values.out ?? DEFAULT_HUB_OUT_DIR);
  const title = values.title ?? config.title;

  const issues: HubIssue[] = [];
  const results = await mapLimit(config.sources, concurrency, async (source) => {
    const label = sourceLabel(source);
    try {
      const input = await collect(source, io, version);
      io.stdout(`  read    ${label} (${input.manifest.diagrams.length} diagrams)`);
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
    `Built the hub: ${result.systems} systems and ${result.edges} dependencies from ${inputs.length} of ${config.sources.length} repositories into ${outDir}`,
  );

  await writeJobSummary(hubSummary(config.sources, inputs, index.issues, result), io);
  return issues.length > 0 && values['fail-on-error'] ? 1 : 0;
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

async function collect(source: HubSource, io: CliIo, version: string): Promise<HubInput> {
  if (source.kind === 'url') {
    return { source: source.url, manifest: await fetchManifest(source.url), site: source.site };
  }
  const manifest = await manifestFromClone(source, io, version);
  return {
    source: source.repository,
    manifest,
    ...(source.site !== undefined && { site: source.site }),
  };
}

/** Clones a repository at depth 1 and builds its manifest, without rendering anything. */
export async function manifestFromClone(
  source: Extract<HubSource, { kind: 'repository' }>,
  io: CliIo,
  version: string,
): Promise<Manifest> {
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
    return createManifest({
      diagrams: project.diagrams,
      title: config?.title ?? source.repository.split('/')[1] ?? source.repository,
      generatorVersion: version,
      repository: await readRepositoryInfo(sourceDir),
      ...(project.system && { system: project.system }),
      model: buildProjectModel(project.diagrams, project.identity),
      ...(decisions && { decisions }),
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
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

function git(args: string[], io: CliIo, secret: string | undefined): Promise<void> {
  return new Promise((done, fail) => {
    execFile(
      'git',
      args,
      {
        windowsHide: true,
        env: { ...io.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '' } as NodeJS.ProcessEnv,
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, _stdout, stderr) => {
        if (!error) return done();
        let message =
          String(stderr || error.message)
            .trim()
            .split('\n')
            .pop() ?? 'git clone failed';
        if (secret) message = message.replaceAll(secret, '***');
        fail(new Error(`git clone failed: ${message}`));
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
    `${result.systems} systems, ${result.edges} dependencies, from ${inputs.length} of ${sources.length} repositories.`,
    '',
    '| | Repository | System | Diagrams |',
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}
