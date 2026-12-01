import { resolve } from 'node:path';
import { type ParseArgsConfig, parseArgs } from 'node:util';
import { type DiagramSource, discoverProject, type ValidationIssue } from '@archtrail/core';
import {
  javaPlantUmlRenderer,
  type PlantUmlRenderer,
  serverPlantUmlRenderer,
} from '@archtrail/viewer';
import { type ArchtrailConfig, loadConfig } from './config.js';
import { type CliIo, UsageError } from './io.js';

export const DEFAULT_SOURCE_DIR = 'docs/architecture';

/** Options every command that reads diagrams accepts. */
export const SOURCE_OPTIONS = {
  'plantuml-jar': { type: 'string' },
  'plantuml-server': { type: 'string' },
  config: { type: 'string', short: 'c' },
  help: { type: 'boolean', short: 'h' },
} as const satisfies ParseArgsConfig['options'];

export const SOURCE_OPTIONS_HELP = `      --plantuml-jar <path>  Render PlantUML with a local plantuml.jar (env: PLANTUML_JAR)
      --plantuml-server <url>
                             Render PlantUML with your own PlantUML server (env: PLANTUML_SERVER)
  -c, --config <file>        Config file (default: archtrail.config.yml, .yaml or .json
                             in the current directory, if present)
  -h, --help                 Show this help`;

export const PLANTUML_SKIPPED =
  'PlantUML rendering skipped: pass --plantuml-jar or --plantuml-server, or set plantuml in the config file.';

/** `parseArgs` with usage mistakes turned into {@link UsageError}. */
export function parseCommandArgs<T extends NonNullable<ParseArgsConfig['options']>>(
  args: string[],
  options: T,
) {
  try {
    return parseArgs({ args, allowPositionals: true, allowNegative: true, options });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

export interface Project {
  config: ArchtrailConfig | undefined;
  sourceDir: string;
  diagrams: DiagramSource[];
  /** Problems in metadata files and front matter. */
  metadataIssues: ValidationIssue[];
  plantuml: PlantUmlRenderer | undefined;
}

/**
 * Loads the config file, resolves the diagrams directory and PlantUML renderer, and
 * discovers the diagrams. Shared by every command that reads diagrams.
 */
export async function loadProject(
  values: {
    config?: string | undefined;
    'plantuml-jar'?: string | undefined;
    'plantuml-server'?: string | undefined;
  },
  positionals: string[],
  io: CliIo,
): Promise<Project> {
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
  const plantuml = plantUmlRenderer(values, config, io);

  const { diagrams, issues: metadataIssues } = await discoverProject(sourceDir, {
    ...(config?.ignore && { ignore: config.ignore }),
  });
  if (diagrams.length === 0) io.stderr(`warning: no diagrams found in ${sourceDir}`);

  return { config, sourceDir, diagrams, metadataIssues, plantuml };
}

/**
 * Picks the PlantUML renderer from, in order: command-line flags, environment variables,
 * the config file. A jar and a server at the same level are an error; a higher level
 * replaces the lower one entirely, so a CI-wide default can be overridden per call.
 */
function plantUmlRenderer(
  values: { 'plantuml-jar'?: string | undefined; 'plantuml-server'?: string | undefined },
  config: ArchtrailConfig | undefined,
  io: CliIo,
): PlantUmlRenderer | undefined {
  const jar = values['plantuml-jar'];
  const server = values['plantuml-server'];
  if (jar !== undefined && server !== undefined) {
    throw new UsageError('Pass either --plantuml-jar or --plantuml-server, not both.');
  }
  if (jar !== undefined) return javaPlantUmlRenderer({ jarPath: resolve(io.cwd, jar) });
  if (server !== undefined) return serverPlantUmlRenderer({ serverUrl: server });

  if (io.env.PLANTUML_JAR) {
    return javaPlantUmlRenderer({ jarPath: resolve(io.cwd, io.env.PLANTUML_JAR) });
  }
  if (io.env.PLANTUML_SERVER) return serverPlantUmlRenderer({ serverUrl: io.env.PLANTUML_SERVER });

  if (config?.plantuml?.jar) return javaPlantUmlRenderer({ jarPath: config.plantuml.jar });
  if (config?.plantuml?.server) {
    return serverPlantUmlRenderer({ serverUrl: config.plantuml.server });
  }
  return undefined;
}

/** Prints metadata problems as warnings: they never stop a build, `validate` fails on them. */
export function warnAboutMetadata(issues: readonly ValidationIssue[], io: CliIo): void {
  for (const issue of issues) io.stderr(`warning: ${issue.path}: ${issue.message}`);
}
