import { resolve } from 'node:path';
import { type DiagramHistory, readDiagramHistory, readRepositoryInfo } from '@archtrail/core';
import { buildSite } from '@archtrail/viewer';
import type { CliIo } from './io.js';
import {
  DEFAULT_SOURCE_DIR,
  loadProject,
  PLANTUML_SKIPPED,
  parseCommandArgs,
  SOURCE_OPTIONS,
  SOURCE_OPTIONS_HELP,
  warnAboutMetadata,
} from './options.js';

export { DEFAULT_SOURCE_DIR };
export const DEFAULT_OUT_DIR = '_site';

export const BUILD_HELP = `Usage: archtrail build [dir] [options]

Builds a static site from the diagrams in <dir> (default: ${DEFAULT_SOURCE_DIR}).

Options:
  -o, --out <dir>            Output directory (default: ${DEFAULT_OUT_DIR})
  -t, --title <text>         Site title (default: Architecture Diagrams)
      --no-history           Skip the per-diagram version history from git
${SOURCE_OPTIONS_HELP}

Options given on the command line win over environment variables, which win over the
config file. PlantUML diagrams are rendered only when a jar or server is given.
Mermaid diagrams render in the browser.`;

const BUILD_OPTIONS = {
  ...SOURCE_OPTIONS,
  out: { type: 'string', short: 'o' },
  title: { type: 'string', short: 't' },
  // No default: an absent flag lets the config file decide.
  history: { type: 'boolean' },
} as const;

export async function buildCommand(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, BUILD_OPTIONS);
  if (values.help) {
    io.stdout(BUILD_HELP);
    return 0;
  }

  const { config, sourceDir, diagrams, metadataIssues, plantuml } = await loadProject(
    values,
    positionals,
    io,
  );
  warnAboutMetadata(metadataIssues, io);
  const outDir =
    (values.out === undefined ? undefined : resolve(io.cwd, values.out)) ??
    config?.out ??
    resolve(io.cwd, DEFAULT_OUT_DIR);
  const title = values.title ?? config?.title;
  const themeColor = config?.theme?.color;

  let history: DiagramHistory | undefined;
  if (values.history ?? config?.history ?? true) {
    history = await readDiagramHistory(sourceDir, diagrams);
    if (history.warning) io.stderr(`warning: ${history.warning}`);
  }

  const result = await buildSite({
    diagrams,
    outDir,
    repository: await readRepositoryInfo(sourceDir),
    ...(title !== undefined && { title }),
    ...(themeColor !== undefined && { themeColor }),
    ...(plantuml && { plantuml }),
    ...(history && { history: history.versions }),
  });

  const versions = history ? ` and ${result.versions} versions` : '';
  io.stdout(`Built ${result.pages} diagram pages${versions} into ${outDir}`);
  if (!plantuml && diagrams.some((diagram) => diagram.format === 'plantuml')) {
    io.stderr(`warning: ${PLANTUML_SKIPPED}`);
  }
  for (const error of result.errors) io.stderr(`error: ${error.path}: ${error.message}`);
  return result.errors.length > 0 ? 1 : 0;
}
