import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { type ParseArgsConfig, parseArgs } from 'node:util';
import {
  DEFAULT_DECISION_DIRS,
  type Decision,
  type DiagramSource,
  describeFileAccess,
  discoverProject,
  type ElementIdentity,
  type Page,
  plantUmlFileAccess,
  readDecisions,
  readPages,
  type SystemInfo,
  useStandardLibrary,
  type ValidationIssue,
} from '@archtrail/core';
import {
  browserMermaidRenderer,
  type CachedPlantUmlRenderer,
  cachedRenderer,
  type DiagramRenderer,
  javaPlantUmlRenderer,
  krokiRenderer,
  localD2Renderer,
  type PlantUmlRenderer,
  serverPlantUmlRenderer,
} from '@archtrail/viewer';
import { type ArchtrailConfig, loadConfig } from './config.js';
import { type CliIo, UsageError } from './io.js';

export const DEFAULT_SOURCE_DIR = 'docs/architecture';
export const DEFAULT_CACHE_DIR = '.archtrail-cache';

/** Options every command that reads diagrams accepts. */
export const SOURCE_OPTIONS = {
  'plantuml-jar': { type: 'string' },
  'plantuml-server': { type: 'string' },
  kroki: { type: 'string' },
  'allow-public-server': { type: 'boolean' },
  'allow-include': { type: 'string', multiple: true },
  // No default: an absent flag lets the config file decide.
  cache: { type: 'boolean' },
  'cache-dir': { type: 'string' },
  decisions: { type: 'string' },
  pages: { type: 'string' },
  config: { type: 'string', short: 'c' },
  help: { type: 'boolean', short: 'h' },
} as const satisfies ParseArgsConfig['options'];

export const SOURCE_OPTIONS_HELP = `      --plantuml-jar <path>  Render PlantUML with a local plantuml.jar (env: PLANTUML_JAR)
      --plantuml-server <url>
                             Render PlantUML with your own PlantUML server (env: PLANTUML_SERVER)
      --kroki <url>          Render PlantUML with your own Kroki server: no Java needed
                             (env: KROKI_URL)
      --allow-public-server  Allow kroki.io or plantuml.com, which receive the diagram source
      --allow-include <prefix>
                             Let PlantUML diagrams !include URLs or absolute paths that start
                             with this prefix; repeat for more (default: none, only the
                             standard library and files inside the current directory)
      --cache-dir <dir>      Keep rendered diagrams here between builds
                             (default: ${DEFAULT_CACHE_DIR})
      --no-cache             Render every diagram, without reading or writing the cache
      --decisions <dir>      Architecture Decision Records, MADR or adr-tools (default: the
                             directory in .adr-dir, else the first of docs/adr,
                             docs/decisions, doc/adr, adr, … that exists)
      --pages <dir>          Markdown pages for the site's Docs tab (default: pages in the
                             config file, else none)
  -c, --config <file>        Config file (default: archtrail.config.yml, .yaml or .json
                             in the current directory, if present)
  -h, --help                 Show this help`;

export const PLANTUML_SKIPPED =
  'PlantUML rendering skipped: pass --plantuml-jar, --plantuml-server or --kroki, or set plantuml or kroki in the config file.';

/**
 * Servers run by third parties for everyone. They receive the full source of every
 * diagram they render, so they are used only on explicit request.
 */
const PUBLIC_SERVERS = ['kroki.io', 'plantuml.com'];

/** `parseArgs` with usage mistakes turned into {@link UsageError}. */
export function parseCommandArgs<T extends NonNullable<ParseArgsConfig['options']>>(
  args: string[],
  options: T,
) {
  try {
    return parseArgs({ args, allowPositionals: true, allowNegative: true, options });
  } catch (error) {
    throw new UsageError(usageMessage(error as Error & { code?: string }));
  }
}

/** Node's own wording, minus its advice about `--`, which archtrail's commands do not need. */
function usageMessage(error: Error & { code?: string }): string {
  if (error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
    const option = /^Unknown option '([^']+)'/.exec(error.message)?.[1];
    if (option !== undefined) return `Unknown option '${option}'.`;
  }
  return error.message;
}

export interface Project {
  config: ArchtrailConfig | undefined;
  sourceDir: string;
  diagrams: DiagramSource[];
  /** Problems in metadata files and front matter. */
  metadataIssues: ValidationIssue[];
  /** Synonyms and distinct element names from `architecture.yml` files. */
  identity: ElementIdentity;
  /** The system the diagrams describe, from `architecture.yml` or Backstage. */
  system: SystemInfo | undefined;
  /** URL and absolute path prefixes PlantUML diagrams may include. */
  allowIncludes: string[];
  /** Reads and writes the render cache, unless it is turned off. */
  plantuml: CachedPlantUmlRenderer | PlantUmlRenderer | undefined;
  /**
   * Renders Mermaid at build time, with the same choice as PlantUML: a browser for a local
   * jar, Kroki for Kroki. The browser only starts on the first render; close it when done.
   */
  mermaid: DiagramRenderer | undefined;
  /** Renders D2: Kroki next to Kroki, else the local `d2` executable (ARCHTRAIL_D2, or the PATH). */
  d2: DiagramRenderer;
  /** Render cache directory, when the cache is on. */
  cacheDir: string | undefined;
  /** The decisions directory, when there is one. */
  decisionsDir: string | undefined;
  /** Decision records read from it. */
  decisions: Decision[];
  /** The pages directory, when there is one. */
  pagesDir: string | undefined;
  /** Pages read from it, for the Docs tab. */
  pages: Page[];
}

export type SourceValues = {
  config?: string | undefined;
  'plantuml-jar'?: string | undefined;
  'plantuml-server'?: string | undefined;
  kroki?: string | undefined;
  'allow-public-server'?: boolean | undefined;
  'allow-include'?: string[] | undefined;
  cache?: boolean | undefined;
  'cache-dir'?: string | undefined;
  decisions?: string | undefined;
  pages?: string | undefined;
};

/**
 * Loads the config file and resolves the diagrams directory: the positional argument,
 * else `source` in the config file, else {@link DEFAULT_SOURCE_DIR}.
 */
export async function loadSource(
  values: Pick<SourceValues, 'config'>,
  positionals: string[],
  io: CliIo,
): Promise<{ config: ArchtrailConfig | undefined; sourceDir: string }> {
  if (positionals.length > 1) {
    throw new UsageError(`Expected at most one diagrams directory, got: ${positionals.join(' ')}`);
  }
  const config = await loadConfig(io.cwd, values.config);
  // stderr, so machine-readable output on stdout (validate --json) stays parseable.
  if (config) io.stderr(`Using config ${config.file}`);

  const sourceDir =
    (positionals[0] === undefined ? undefined : resolve(io.cwd, positionals[0])) ??
    config?.source ??
    resolve(io.cwd, DEFAULT_SOURCE_DIR);
  return { config, sourceDir };
}

/**
 * Loads the config file, resolves the diagrams directory and PlantUML renderer, and
 * discovers the diagrams. Shared by every command that reads diagrams.
 */
export async function loadProject(
  values: SourceValues,
  positionals: string[],
  io: CliIo,
): Promise<Project> {
  const { config, sourceDir } = await loadSource(values, positionals, io);
  const { plantuml, mermaid, d2, cacheDir } = createRenderers(values, config, io);

  const {
    diagrams,
    issues: metadataIssues,
    identity,
    system,
  } = await discoverProject(sourceDir, {
    ...(config?.ignore && { ignore: config.ignore }),
  });
  if (diagrams.length === 0) io.stderr(`warning: no diagrams found in ${sourceDir}`);

  const decisionsDir = await findDecisionsDir(values, config, io);
  let decisions: Decision[] = [];
  if (decisionsDir) {
    const read = await readDecisions(decisionsDir, { sourceDir, diagrams });
    decisions = read.decisions;
    metadataIssues.push(...read.issues);
  }

  const pagesDir = await findPagesDir(values, config, io);
  let pages: Page[] = [];
  if (pagesDir) {
    const read = await readPages(pagesDir, { sourceDir, diagrams, decisions });
    pages = read.pages;
    metadataIssues.push(...read.issues);
  }

  return {
    config,
    sourceDir,
    diagrams,
    metadataIssues,
    identity,
    system,
    allowIncludes: allowedIncludes(values, config),
    plantuml,
    mermaid,
    d2,
    cacheDir,
    decisionsDir,
    decisions,
    pagesDir,
    pages,
  };
}

/**
 * The pages directory: `--pages`, else `pages` in the config file. There is no default:
 * a docs directory often holds files that are not meant for the site.
 */
export async function findPagesDir(
  values: Pick<SourceValues, 'pages'>,
  config: ArchtrailConfig | undefined,
  io: CliIo,
): Promise<string | undefined> {
  if (values.pages !== undefined) {
    const dir = resolve(io.cwd, values.pages);
    if (!(await isDirectory(dir))) throw new UsageError(`Not a directory: ${dir}`);
    return dir;
  }
  if (config?.pages === undefined) return undefined;
  if (await isDirectory(config.pages)) return config.pages;
  io.stderr(`warning: the pages directory ${config.pages} does not exist`);
  return undefined;
}

export interface Renderers {
  /** Reads and writes the render cache, unless it is turned off. */
  plantuml: CachedPlantUmlRenderer | PlantUmlRenderer | undefined;
  /** Mermaid at build time; a browser starts on the first render, so close it when done. */
  mermaid: DiagramRenderer | undefined;
  /** D2: Kroki next to Kroki, else the local `d2` executable. */
  d2: DiagramRenderer;
  /** Render cache directory, when the cache is on. */
  cacheDir: string | undefined;
}

/**
 * The PlantUML and Mermaid renderers chosen by flags, environment and config file, with
 * the render cache in front of them unless it is turned off.
 */
export function createRenderers(
  values: SourceValues,
  config: ArchtrailConfig | undefined,
  io: CliIo,
): Renderers {
  const choice = chooseRenderer(values, config, io);
  const allow = allowedIncludes(values, config);
  const renderer = choice && plantUmlRenderer(choice, values, config, io, allow);
  // D2 renders with the local `d2` even without a PlantUML or Mermaid renderer, so the
  // cache is there whether or not one is configured.
  const cacheDir = renderCacheDir(values, config, io);
  const cached = <T extends DiagramRenderer>(r: T | undefined) =>
    r && cacheDir ? cachedRenderer(r, { dir: cacheDir }) : r;
  const plantuml = cached(renderer);
  return {
    plantuml: plantuml && guardIncludes(plantuml, allow),
    mermaid: cached(choice && mermaidRenderer(choice, io)),
    d2: ((r) => (cacheDir ? cachedRenderer(r, { dir: cacheDir }) : r))(d2Renderer(choice, io)),
    cacheDir,
  };
}

/**
 * The decisions directory: `--decisions`, else `decisions` in the config file, else the
 * directory adr-tools records in `.adr-dir`, else the first of {@link DEFAULT_DECISION_DIRS}
 * that exists. Relative paths are resolved against the working directory.
 */
export async function findDecisionsDir(
  values: Pick<SourceValues, 'decisions'>,
  config: ArchtrailConfig | undefined,
  io: CliIo,
): Promise<string | undefined> {
  if (values.decisions !== undefined) {
    const dir = resolve(io.cwd, values.decisions);
    if (!(await isDirectory(dir))) throw new UsageError(`Not a directory: ${dir}`);
    return dir;
  }
  if (config?.decisions === false) return undefined;
  if (config?.decisions !== undefined) {
    if (await isDirectory(config.decisions)) return config.decisions;
    io.stderr(`warning: the decisions directory ${config.decisions} does not exist`);
    return undefined;
  }
  try {
    const recorded = (await readFile(resolve(io.cwd, '.adr-dir'), 'utf8')).trim();
    if (recorded && (await isDirectory(resolve(io.cwd, recorded)))) {
      return resolve(io.cwd, recorded);
    }
  } catch {
    // No .adr-dir: look in the usual places.
  }
  for (const candidate of DEFAULT_DECISION_DIRS) {
    const dir = resolve(io.cwd, candidate);
    if (await isDirectory(dir)) return dir;
  }
  return undefined;
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

type RendererChoice =
  | { kind: 'jar'; path: string }
  | { kind: 'plantuml-server'; url: string }
  | { kind: 'kroki'; url: string };

/**
 * Picks the PlantUML renderer from, in order: command-line flags, environment variables,
 * the config file. Two renderers given as flags are an error; a higher level replaces the
 * lower one entirely, so a CI-wide default can be overridden per call.
 */
function plantUmlRenderer(
  choice: RendererChoice,
  values: SourceValues,
  config: ArchtrailConfig | undefined,
  io: CliIo,
  allowIncludes: readonly string[],
): PlantUmlRenderer {
  if (choice.kind === 'jar') {
    return javaPlantUmlRenderer({
      jarPath: choice.path,
      includeRoot: io.cwd,
      allowUrls: allowIncludes.filter((prefix) => /^[a-z][a-z\d+.-]*:\/\//i.test(prefix)),
    });
  }

  checkPublicServer(choice.url, values['allow-public-server'] ?? config?.allowPublicServer);
  return choice.kind === 'kroki'
    ? krokiRenderer({ serverUrl: choice.url })
    : serverPlantUmlRenderer({ serverUrl: choice.url });
}

function chooseRenderer(
  values: SourceValues,
  config: ArchtrailConfig | undefined,
  io: CliIo,
): RendererChoice | undefined {
  const flags: RendererChoice[] = [
    ...(values['plantuml-jar'] === undefined
      ? []
      : [{ kind: 'jar' as const, path: resolve(io.cwd, values['plantuml-jar']) }]),
    ...(values['plantuml-server'] === undefined
      ? []
      : [{ kind: 'plantuml-server' as const, url: values['plantuml-server'] }]),
    ...(values.kroki === undefined ? [] : [{ kind: 'kroki' as const, url: values.kroki }]),
  ];
  if (flags.length > 1) {
    throw new UsageError('Pass only one of --plantuml-jar, --plantuml-server and --kroki.');
  }
  if (flags[0]) return flags[0];

  if (io.env.PLANTUML_JAR) return { kind: 'jar', path: resolve(io.cwd, io.env.PLANTUML_JAR) };
  if (io.env.PLANTUML_SERVER) return { kind: 'plantuml-server', url: io.env.PLANTUML_SERVER };
  if (io.env.KROKI_URL) return { kind: 'kroki', url: io.env.KROKI_URL };

  if (config?.plantuml?.jar) return { kind: 'jar', path: config.plantuml.jar };
  if (config?.plantuml?.server) return { kind: 'plantuml-server', url: config.plantuml.server };
  if (config?.kroki?.server) return { kind: 'kroki', url: config.kroki.server };
  return undefined;
}

/**
 * The Mermaid renderer that goes with the PlantUML choice: a headless browser next to a
 * local jar (ARCHTRAIL_BROWSER, a browser on the machine, or a download on first use),
 * Kroki next to Kroki. A PlantUML server cannot render Mermaid.
 */
function mermaidRenderer(choice: RendererChoice, io: CliIo): DiagramRenderer | undefined {
  if (choice.kind === 'kroki')
    return krokiRenderer({ serverUrl: choice.url, diagramType: 'mermaid' });
  if (choice.kind === 'plantuml-server') return undefined;
  return browserMermaidRenderer({
    ...(io.env.ARCHTRAIL_BROWSER && { executablePath: io.env.ARCHTRAIL_BROWSER }),
    onDownload: (message) => io.stderr(message),
  });
}

/**
 * The D2 renderer: Kroki next to Kroki, else the local `d2` executable (ARCHTRAIL_D2, or
 * `d2` on the PATH), whatever renders PlantUML.
 */
function d2Renderer(choice: RendererChoice | undefined, io: CliIo): DiagramRenderer {
  if (choice?.kind === 'kroki') return krokiRenderer({ serverUrl: choice.url, diagramType: 'd2' });
  return localD2Renderer(io.env.ARCHTRAIL_D2 ? { binPath: io.env.ARCHTRAIL_D2 } : {});
}

/** Refuses a public rendering server unless the user allowed it explicitly. */
function checkPublicServer(url: string, allowed: boolean | undefined): void {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new UsageError(`Not a valid server URL: ${url}`);
  }
  const isPublic = PUBLIC_SERVERS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  if (isPublic && allowed !== true) {
    throw new UsageError(
      `${host} is a public server: it would receive the source of every diagram. ` +
        'Run your own server (docker run -p 8000:8000 yuzutech/kroki), or pass ' +
        '--allow-public-server (allowPublicServer: true in the config file) to use it anyway.',
    );
  }
}

/** The render cache directory, or `undefined` when the cache is turned off. */
function renderCacheDir(
  values: SourceValues,
  config: ArchtrailConfig | undefined,
  io: CliIo,
): string | undefined {
  if (values.cache === false) return undefined;
  if (values['cache-dir'] !== undefined) return resolve(io.cwd, values['cache-dir']);
  if (config?.cache === false && values.cache !== true) return undefined;
  return config?.cache || resolve(io.cwd, DEFAULT_CACHE_DIR);
}

/** Prints metadata problems as warnings: they never stop a build, `validate` fails on them. */
export function warnAboutMetadata(issues: readonly ValidationIssue[], io: CliIo): void {
  for (const issue of issues) io.stderr(`warning: ${issue.path}: ${issue.message}`);
}

/** `--allow-include` flags, else `allowIncludes` in the config file, else nothing. */
export function allowedIncludes(
  values: Pick<SourceValues, 'allow-include'>,
  config: ArchtrailConfig | undefined,
): string[] {
  return values['allow-include'] ?? config?.allowIncludes ?? [];
}

/**
 * Refuses PlantUML that reads URLs or files outside the project before any renderer, or
 * the render cache, sees it. The jar also runs in PlantUML's own sandbox, but a server or
 * Kroki follows the settings of whoever runs it.
 */
function guardIncludes<T extends DiagramRenderer>(renderer: T, allow: readonly string[]): T {
  return Object.assign(Object.create(renderer) as T, {
    render: (code: string) => {
      const refused = plantUmlFileAccess(code, { allow });
      if (refused.length > 0) {
        return Promise.reject(
          new Error(refused.map((access) => describeFileAccess(access)).join('\n')),
        );
      }
      return renderer.render(useStandardLibrary(code));
    },
  });
}
