import { join } from 'node:path';
import { type DiagramSource, type ValidationIssue, validateDiagrams } from '@archtrail/core';
import type { PlantUmlRenderer } from '@archtrail/viewer';
import { annotation, issueTable, workspacePath, writeJobSummary } from './github.js';
import { type CliIo, UsageError } from './io.js';
import {
  DEFAULT_SOURCE_DIR,
  loadProject,
  PLANTUML_SKIPPED,
  parseCommandArgs,
  SOURCE_OPTIONS,
  SOURCE_OPTIONS_HELP,
} from './options.js';

export const VALIDATE_HELP = `Usage: archtrail validate [dir] [options]

Checks the diagrams in <dir> (default: ${DEFAULT_SOURCE_DIR}) without building a site:
invalid metadata, missing required metadata (metadata.required in the config file),
empty diagrams, unbalanced PlantUML @start/@end markers, unknown Mermaid diagram
types and duplicate titles. With a PlantUML jar or server, PlantUML diagrams are
also rendered, which finds syntax errors.

Options:
      --strict               Fail on warnings too
  -f, --format <name>        Output format (default: text):
                               text    one line per issue, then a summary
                               json    the whole result as JSON
                               github  GitHub Actions annotations, shown on the
                                       pull request next to the diagram
      --json                 Same as --format json
${SOURCE_OPTIONS_HELP}

In GitHub Actions (GITHUB_STEP_SUMMARY set), the result is also added to the job
summary, whatever the format.

Exit code 1 when there are errors (or warnings, with --strict).`;

const VALIDATE_OPTIONS = {
  ...SOURCE_OPTIONS,
  strict: { type: 'boolean' },
  format: { type: 'string', short: 'f' },
  json: { type: 'boolean' },
} as const;

const FORMATS = ['text', 'json', 'github'] as const;
type Format = (typeof FORMATS)[number];

const RENDER_CONCURRENCY = 4;

export async function validateCommand(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, VALIDATE_OPTIONS);
  if (values.help) {
    io.stdout(VALIDATE_HELP);
    return 0;
  }

  const format = outputFormat(values);
  const { config, sourceDir, diagrams, metadataIssues, plantuml } = await loadProject(
    values,
    positionals,
    io,
  );
  const issues = [
    ...metadataIssues,
    ...validateDiagrams(diagrams, {
      ...(config?.metadata?.required && { requiredMetadata: config.metadata.required }),
    }),
  ];
  const rendered = plantuml ? await renderPlantUml(diagrams, issues, plantuml) : 0;
  if (!plantuml && diagrams.some((diagram) => diagram.format === 'plantuml')) {
    io.stderr(`warning: ${PLANTUML_SKIPPED} PlantUML syntax was not checked.`);
  }

  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.length - errors;
  const failed = errors > 0 || (values.strict === true && warnings > 0);

  const result = summary(diagrams.length, errors, warnings, failed);
  const repoPath = (issue: ValidationIssue) => workspacePath(join(sourceDir, issue.path), io);

  if (format === 'json') {
    io.stdout(
      JSON.stringify(
        { valid: !failed, diagrams: diagrams.length, rendered, errors, warnings, issues },
        null,
        2,
      ),
    );
  } else if (format === 'github') {
    for (const issue of sortByPath(issues)) io.stdout(annotation(issue, repoPath(issue)));
    io.stdout(result);
  } else {
    for (const issue of sortByPath(issues)) {
      const location = issue.line === undefined ? issue.path : `${issue.path}:${issue.line}`;
      io.stdout(`${location}: ${issue.severity} [${issue.rule}] ${issue.message}`);
    }
    io.stdout(result);
  }

  await writeJobSummary(
    [
      '### archtrail validate',
      '',
      result,
      ...(rendered > 0
        ? ['', `${rendered} PlantUML diagrams rendered to check their syntax.`]
        : []),
      '',
      issueTable(sortByPath(issues), repoPath),
    ].join('\n'),
    io,
  );
  return failed ? 1 : 0;
}

function outputFormat(values: { format?: string | undefined; json?: boolean | undefined }): Format {
  if (values.json && values.format !== undefined && values.format !== 'json') {
    throw new UsageError(`--json and --format ${values.format} contradict each other.`);
  }
  const format = values.format ?? (values.json ? 'json' : 'text');
  if (!(FORMATS as readonly string[]).includes(format)) {
    throw new UsageError(`Unknown format "${format}". Use one of: ${FORMATS.join(', ')}.`);
  }
  return format as Format;
}

/** Renders every PlantUML diagram, adding a `plantuml-render` error for each failure. */
async function renderPlantUml(
  diagrams: readonly DiagramSource[],
  issues: ValidationIssue[],
  renderer: PlantUmlRenderer,
): Promise<number> {
  // Diagrams that already failed a structural check would only fail again.
  const broken = new Set(
    issues.filter((issue) => issue.severity === 'error').map((issue) => issue.id),
  );
  const queue = diagrams.filter((d) => d.format === 'plantuml' && !broken.has(d.id));
  const total = queue.length;

  const worker = async () => {
    for (let diagram = queue.shift(); diagram; diagram = queue.shift()) {
      try {
        await renderer.render(diagram.code);
      } catch (error) {
        issues.push({
          severity: 'error',
          rule: 'plantuml-render',
          id: diagram.id,
          path: diagram.path,
          ...(diagram.line !== undefined && { line: diagram.line }),
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  };
  await Promise.all(Array.from({ length: RENDER_CONCURRENCY }, worker));
  return total;
}

function sortByPath(issues: readonly ValidationIssue[]): ValidationIssue[] {
  // Stable sort: issues of one file keep the order the checks produced them in.
  return [...issues].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function summary(diagrams: number, errors: number, warnings: number, failed: boolean): string {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const counts = `${plural(errors, 'error')}, ${plural(warnings, 'warning')} in ${plural(diagrams, 'diagram')}`;
  return failed ? `✗ ${counts}` : `✓ ${counts}`;
}
