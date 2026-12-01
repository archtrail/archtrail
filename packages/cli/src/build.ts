import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type DiagramHistory, discoverDiagrams, readDiagramHistory } from '@archtrail/core';
import {
  buildSite,
  javaPlantUmlRenderer,
  type PlantUmlRenderer,
  serverPlantUmlRenderer,
} from '@archtrail/viewer';
import { type CliIo, UsageError } from './io.js';

export const DEFAULT_SOURCE_DIR = 'docs/architecture';
export const DEFAULT_OUT_DIR = '_site';

export const BUILD_HELP = `Usage: archtrail build [dir] [options]

Builds a static site from the diagrams in <dir> (default: ${DEFAULT_SOURCE_DIR}).

Options:
  -o, --out <dir>            Output directory (default: ${DEFAULT_OUT_DIR})
  -t, --title <text>         Site title (default: Architecture Diagrams)
      --plantuml-jar <path>  Render PlantUML with a local plantuml.jar (env: PLANTUML_JAR)
      --plantuml-server <url>
                             Render PlantUML with your own PlantUML server (env: PLANTUML_SERVER)
      --no-history           Skip the per-diagram version history from git
  -h, --help                 Show this help

PlantUML diagrams are rendered only when a jar or server is given.
Mermaid diagrams render in the browser.`;

export async function buildCommand(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseBuildArgs(args);
  if (values.help) {
    io.stdout(BUILD_HELP);
    return 0;
  }
  if (positionals.length > 1) {
    throw new UsageError(`Expected at most one diagrams directory, got: ${positionals.join(' ')}`);
  }

  const sourceDir = resolve(io.cwd, positionals[0] ?? DEFAULT_SOURCE_DIR);
  const outDir = resolve(io.cwd, values.out ?? DEFAULT_OUT_DIR);
  const plantuml = plantUmlRenderer(values, io);

  const diagrams = await discoverDiagrams(sourceDir);
  if (diagrams.length === 0) io.stderr(`warning: no diagrams found in ${sourceDir}`);

  let history: DiagramHistory | undefined;
  if (values.history) {
    history = await readDiagramHistory(sourceDir, diagrams);
    if (history.warning) io.stderr(`warning: ${history.warning}`);
  }

  const result = await buildSite({
    diagrams,
    outDir,
    ...(values.title !== undefined && { title: values.title }),
    ...(plantuml && { plantuml }),
    ...(history && { history: history.versions }),
  });

  const versions = history ? ` and ${result.versions} versions` : '';
  io.stdout(`Built ${result.pages} diagram pages${versions} into ${outDir}`);
  if (!plantuml && diagrams.some((diagram) => diagram.format === 'plantuml')) {
    io.stderr('warning: PlantUML rendering skipped: pass --plantuml-jar or --plantuml-server.');
  }
  for (const error of result.errors) io.stderr(`error: ${error.path}: ${error.message}`);
  return result.errors.length > 0 ? 1 : 0;
}

function parseBuildArgs(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      allowNegative: true,
      options: {
        out: { type: 'string', short: 'o' },
        title: { type: 'string', short: 't' },
        'plantuml-jar': { type: 'string' },
        'plantuml-server': { type: 'string' },
        history: { type: 'boolean', default: true },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

function plantUmlRenderer(
  values: { 'plantuml-jar'?: string | undefined; 'plantuml-server'?: string | undefined },
  io: CliIo,
): PlantUmlRenderer | undefined {
  const jar = values['plantuml-jar'];
  const server = values['plantuml-server'];
  if (jar !== undefined && server !== undefined) {
    throw new UsageError('Pass either --plantuml-jar or --plantuml-server, not both.');
  }
  // Flags win over the environment, so a CI-wide default can be overridden per call.
  if (jar !== undefined) return javaPlantUmlRenderer({ jarPath: resolve(io.cwd, jar) });
  if (server !== undefined) return serverPlantUmlRenderer({ serverUrl: server });
  if (io.env.PLANTUML_JAR) {
    return javaPlantUmlRenderer({ jarPath: resolve(io.cwd, io.env.PLANTUML_JAR) });
  }
  if (io.env.PLANTUML_SERVER) return serverPlantUmlRenderer({ serverUrl: io.env.PLANTUML_SERVER });
  return undefined;
}
