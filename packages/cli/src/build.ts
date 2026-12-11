import { join, resolve } from 'node:path';
import {
  type DiagramHistory,
  type DiagramSource,
  readDiagramHistory,
  readRepositoryInfo,
  type ValidationIssue,
} from '@archtrail/core';
import {
  type BuildSiteResult,
  buildSite,
  type PlantUmlRenderer,
  pruneRenderCache,
} from '@archtrail/viewer';
import { issueTable, workspacePath, writeJobSummary } from './github.js';
import type { CliIo } from './io.js';
import { plural } from './markdown-text.js';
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
config file. PlantUML diagrams are rendered only when a jar, PlantUML server or Kroki
server is given; rendered diagrams are cached, so unchanged ones are not rendered again.
Cache entries unused for 30 days are removed. Mermaid diagrams render in the browser.`;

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

  const {
    config,
    sourceDir,
    diagrams,
    metadataIssues,
    identity,
    system,
    plantuml,
    d2,
    cacheDir,
    decisions,
    pages,
  } = await loadProject(values, positionals, io);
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
    identity,
    decisions,
    pages,
    ...(config?.home && { home: config.home }),
    ...(system && { system }),
    ...(title !== undefined && { title }),
    ...(themeColor !== undefined && { themeColor }),
    ...(plantuml && { plantuml }),
    d2,
    ...(history && { history: history.versions }),
  });

  const versions = history ? ` and ${plural(result.versions, 'version')}` : '';
  io.stdout(`Built ${plural(result.pages, 'diagram page')}${versions} into ${outDir}`);
  if (cacheDir) {
    for (const [name, renderer] of [
      ['PlantUML', plantuml],
      ['D2', d2],
    ] as const) {
      if (!renderer || !('stats' in renderer)) continue;
      const { hits, misses } = renderer.stats;
      if (hits + misses > 0) {
        io.stdout(`${name}: ${misses} rendered, ${hits} from the cache in ${cacheDir}`);
      }
    }
    await pruneRenderCache(cacheDir);
  }
  if (
    !plantuml &&
    diagrams.some((diagram) => diagram.format === 'plantuml' || diagram.format === 'structurizr')
  ) {
    io.stderr(`warning: ${PLANTUML_SKIPPED}`);
  }
  for (const error of result.errors) io.stderr(`error: ${error.path}: ${error.message}`);

  await writeJobSummary(
    buildSummary({ diagrams, result, metadataIssues, outDir, history, plantuml, sourceDir }, io),
    io,
  );
  return result.errors.length > 0 ? 1 : 0;
}

/** The job summary of a build: what was built, and every problem that needs attention. */
function buildSummary(
  build: {
    diagrams: readonly DiagramSource[];
    result: BuildSiteResult;
    metadataIssues: readonly ValidationIssue[];
    outDir: string;
    history: DiagramHistory | undefined;
    plantuml: PlantUmlRenderer | undefined;
    sourceDir: string;
  },
  io: CliIo,
): string {
  const { diagrams, result, metadataIssues, history, plantuml, sourceDir } = build;
  const count = (format: string) => diagrams.filter((d) => d.format === format).length;
  const lines = new Map(diagrams.map((diagram) => [diagram.id, diagram.line]));
  const problems: ValidationIssue[] = [
    ...result.errors.map((error) => {
      const line = lines.get(error.id);
      return {
        severity: 'error' as const,
        rule: 'render',
        id: error.id,
        path: error.path,
        ...(line !== undefined && { line }),
        message: error.message,
      };
    }),
    ...metadataIssues,
  ];

  const rows = [
    ['Diagram pages', String(result.pages)],
    ['Element pages', String(result.elements)],
    ['Decision pages', String(result.decisions)],
    ...(result.docs > 0 ? [['Docs pages', String(result.docs)] as [string, string]] : []),
    ['Mermaid', String(count('mermaid'))],
    [
      'PlantUML',
      plantuml || count('plantuml') === 0
        ? String(count('plantuml'))
        : `${count('plantuml')} (not rendered)`,
    ],
    ...(count('structurizr') > 0
      ? [
          [
            'Structurizr views',
            plantuml ? String(count('structurizr')) : `${count('structurizr')} (not rendered)`,
          ] as [string, string],
        ]
      : []),
    ...(count('d2') > 0 ? [['D2', String(count('d2'))] as [string, string]] : []),
    ...(count('drawio') > 0 ? [['draw.io', String(count('drawio'))] as [string, string]] : []),
    ...(history ? [['Versions in history', String(result.versions)]] : []),
    ['Render errors', String(result.errors.length)],
    ['Metadata warnings', String(metadataIssues.length)],
    ['Output', `\`${workspacePath(build.outDir, io)}\``],
  ];
  const status = result.errors.length > 0 ? '✗ Built with errors' : '✓ Built';
  return [
    '### archtrail build',
    '',
    status,
    '',
    '| | |',
    '| --- | --- |',
    ...rows.map(([label, value]) => `| ${label} | ${value} |`),
    '',
    issueTable(problems, (issue) => workspacePath(join(sourceDir, issue.path), io)),
  ].join('\n');
}
