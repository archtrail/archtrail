import { join } from 'node:path';
import { type DiagramSource, type ValidationIssue, validateDiagrams } from '@archtrail/core';
import { type DiagramRenderer, structurizrRenderer } from '@archtrail/viewer';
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
types and duplicate titles. It also reads the elements and relations of each diagram
and reports lines it could not read, diagrams outside the supported syntax (as notes)
and element names that look like typos of each other across diagrams. With a renderer, diagrams are also rendered, which finds
syntax errors: PlantUML with the jar, PlantUML server or Kroki; Mermaid with Kroki, or
next to a jar in a headless browser (ARCHTRAIL_BROWSER, a Chrome or Edge on the machine,
or Chrome Headless Shell downloaded on first use).

Options:
      --strict               Fail on warnings too
      --no-mermaid           Do not render Mermaid to check its syntax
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
  mermaid: { type: 'boolean' },
  format: { type: 'string', short: 'f' },
  json: { type: 'boolean' },
} as const;

const FORMATS = ['text', 'json', 'github'] as const;
type Format = (typeof FORMATS)[number];

const RENDER_CONCURRENCY = 4;

/** Errors about a diagram's metadata, which do not keep it from being rendered. */
const METADATA_RULES = new Set(['missing-metadata', 'metadata']);

export async function validateCommand(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, VALIDATE_OPTIONS);
  if (values.help) {
    io.stdout(VALIDATE_HELP);
    return 0;
  }

  const format = outputFormat(values);
  const {
    config,
    sourceDir,
    diagrams,
    metadataIssues,
    identity,
    allowIncludes,
    plantuml,
    mermaid,
    d2,
  } = await loadProject(values, positionals, io);
  const issues = [
    ...metadataIssues,
    ...validateDiagrams(diagrams, {
      identity,
      allowIncludes,
      ...(config?.metadata?.required && { requiredMetadata: config.metadata.required }),
    }),
  ];
  let rendered = plantuml ? await renderAll(diagrams, issues, plantuml, 'plantuml') : 0;
  if (plantuml) {
    rendered += await renderAll(diagrams, issues, structurizrRenderer(plantuml), 'structurizr');
  }
  if (diagrams.some((diagram) => diagram.format === 'd2')) {
    // A missing `d2` is one warning, not an error per diagram.
    const missing = await d2
      .cacheKey?.()
      .then(() => undefined)
      .catch((error: Error) => error.message);
    if (missing) io.stderr(`warning: ${missing} D2 syntax was not checked.`);
    else rendered += await renderAll(diagrams, issues, d2, 'd2');
  }
  if (mermaid && values.mermaid !== false) {
    try {
      rendered += await renderAll(diagrams, issues, mermaid, 'mermaid');
    } finally {
      await mermaid.close?.();
    }
  }
  if (
    !plantuml &&
    diagrams.some((diagram) => diagram.format === 'plantuml' || diagram.format === 'structurizr')
  ) {
    io.stderr(`warning: ${PLANTUML_SKIPPED} PlantUML syntax was not checked.`);
  }

  const count = (severity: ValidationIssue['severity']) =>
    issues.filter((issue) => issue.severity === severity).length;
  const errors = count('error');
  const warnings = count('warning');
  const notes = count('info');
  const failed = errors > 0 || (values.strict === true && warnings > 0);

  const result = summary(diagrams.length, errors, warnings, notes, failed);
  const repoPath = (issue: ValidationIssue) => workspacePath(join(sourceDir, issue.path), io);

  if (format === 'json') {
    io.stdout(
      JSON.stringify(
        { valid: !failed, diagrams: diagrams.length, rendered, errors, warnings, notes, issues },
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
      ...(rendered > 0 ? ['', `${rendered} diagrams rendered to check their syntax.`] : []),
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

/** Renders every diagram of `format`, adding a `<format>-render` error for each failure. */
async function renderAll(
  diagrams: readonly DiagramSource[],
  issues: ValidationIssue[],
  renderer: DiagramRenderer,
  format: DiagramSource['format'],
): Promise<number> {
  // Diagrams that already failed a structural check would only fail again, and a refused
  // include must never reach a renderer. Missing metadata says nothing about the syntax.
  const broken = new Set(
    issues
      .filter((issue) => issue.severity === 'error' && !METADATA_RULES.has(issue.rule))
      .map((issue) => issue.id),
  );
  const queue = diagrams.filter((d) => d.format === format && !broken.has(d.id));
  const total = queue.length;

  const worker = async () => {
    for (let diagram = queue.shift(); diagram; diagram = queue.shift()) {
      try {
        await renderer.render(diagram.code);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const at = format === 'structurizr' ? undefined : lineInCode(message);
        const line = at === undefined ? diagram.line : (diagram.line ?? 1) + at - 1;
        issues.push({
          severity: 'error',
          rule: `${format}-render`,
          id: diagram.id,
          path: diagram.path,
          ...(line !== undefined && { line }),
          message,
        });
      }
    }
  };
  await Promise.all(Array.from({ length: RENDER_CONCURRENCY }, worker));
  return total;
}

/**
 * The line of the diagram code a renderer's error names, counting from 1: PlantUML (as
 * the jar renderer words it), Mermaid and D2. Structurizr is rendered as PlantUML it
 * generates, whose lines are not the file's.
 */
export function lineInCode(message: string): number | undefined {
  const match =
    /^PlantUML syntax error on line (\d+)/.exec(message) ??
    /Parse error on line (\d+)/.exec(message) ??
    /^D2 failed[^:]*: err: failed to compile -: -:(\d+):/.exec(message);
  const line = match ? Number(match[1]) : Number.NaN;
  return line >= 1 ? line : undefined;
}

function sortByPath(issues: readonly ValidationIssue[]): ValidationIssue[] {
  // Stable sort: issues of one file keep the order the checks produced them in.
  return [...issues].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function summary(
  diagrams: number,
  errors: number,
  warnings: number,
  notes: number,
  failed: boolean,
): string {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const notesText = notes > 0 ? `, ${plural(notes, 'note')}` : '';
  const counts = `${plural(errors, 'error')}, ${plural(warnings, 'warning')}${notesText} in ${plural(diagrams, 'diagram')}`;
  return failed ? `✗ ${counts}` : `✓ ${counts}`;
}
