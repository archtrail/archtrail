import { drawioPages } from './drawio.js';
import { extractModel } from './extract.js';
import { checkElementNames, type ElementIdentity, EMPTY_IDENTITY } from './identity.js';
import { sourceOf } from './includes.js';
import { blankDirectives } from './mermaid-model.js';
import type { DiagramModel } from './model.js';
import { extensionOf } from './parse.js';
import { describeFileAccess, plantUmlFileAccess } from './plantuml-includes.js';
import { parseStructurizr, StructurizrSyntaxError } from './structurizr.js';
import type { DiagramMetadata, DiagramSource } from './types.js';

/**
 * `error` and `warning` are problems to fix (`warning` fails only in strict mode);
 * `info` is something worth knowing that needs no action, such as a diagram outside the
 * syntax subset.
 */
export type IssueSeverity = 'error' | 'warning' | 'info';

/** A problem found in a diagram source, without rendering it. */
export interface ValidationIssue {
  severity: IssueSeverity;
  /** Stable rule name, for filtering and for machine-readable output. */
  rule: string;
  /** Id of the diagram the issue is about; absent for issues about other files. */
  id?: string;
  /** Path of the file, relative to the scanned root. */
  path: string;
  /** Line in that file, counting from 1. For diagram issues, where the diagram starts. */
  line?: number;
  message: string;
}

const SUPPORTED_SYNTAX_URL =
  'https://archtrail.github.io/archtrail/p/reference-supported-syntax.html';

/**
 * Mermaid diagram types, lower-cased, as the first keyword of a diagram.
 * Unknown types are reported as warnings only: Mermaid adds new ones regularly.
 */
const MERMAID_TYPES = new Set([
  'architecture',
  'architecture-beta',
  'block',
  'block-beta',
  'c4component',
  'c4container',
  'c4context',
  'c4deployment',
  'c4dynamic',
  'classdiagram',
  'classdiagram-v2',
  'erdiagram',
  'flowchart',
  'flowchart-elk',
  'gantt',
  'gitgraph',
  'graph',
  'info',
  'journey',
  'kanban',
  'mindmap',
  'packet',
  'packet-beta',
  'pie',
  'quadrantchart',
  'radar-beta',
  'requirementdiagram',
  'sankey',
  'sankey-beta',
  'sequencediagram',
  'statediagram',
  'statediagram-v2',
  'timeline',
  'treemap',
  'treemap-beta',
  'xychart',
  'xychart-beta',
  'zenuml',
]);

/**
 * Checks diagram sources for problems that can be found without rendering:
 * required metadata, empty diagrams, unbalanced PlantUML `@start`/`@end` markers, unknown Mermaid
 * diagram types and titles used by more than one diagram. It also extracts each
 * diagram's model, and reports statements left out of it, diagrams outside the syntax
 * subset, and element names that look like typos of each other across diagrams.
 *
 * Syntax errors inside a diagram are only found by rendering it; the CLI's
 * `validate` command does that for PlantUML when a renderer is configured.
 *
 * @returns Issues in the order of `diagrams`, then duplicate titles, then element names.
 */
export function validateDiagrams(
  diagrams: readonly DiagramSource[],
  options: ValidateOptions = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const models: { diagram: DiagramSource; model: DiagramModel }[] = [];
  const skippedSeen = new Set<string>();
  const accessSeen = new Set<string>();
  for (const diagram of diagrams) {
    const report = (severity: IssueSeverity, rule: string, message: string) =>
      issues.push({ severity, rule, ...locate(diagram), message });

    for (const field of options.requiredMetadata ?? []) {
      const value = diagram.metadata?.[field];
      if (value === undefined || (Array.isArray(value) && value.length === 0)) {
        report(
          'error',
          'missing-metadata',
          `No ${field}. Set it in an architecture.yml file or, for Markdown, in the front matter.`,
        );
      }
    }

    if (diagram.code.trim() === '') {
      report('error', 'empty', 'The diagram is empty.');
      continue;
    }
    const before = issues.length;
    if (diagram.format === 'plantuml') {
      checkPlantUmlMarkers(diagram.code, report);
      for (const access of plantUmlFileAccess(diagram.code, {
        allow: options.allowIncludes ?? [],
      })) {
        const { path, line } = sourceOf(diagram, access.line);
        // A file several diagrams include: say it once.
        const seen = `${path}:${line}:${access.target}`;
        if (accessSeen.has(seen)) continue;
        accessSeen.add(seen);
        issues.push({
          severity: 'error',
          rule: 'plantuml-file-access',
          id: diagram.id,
          path,
          line,
          message: describeFileAccess(access),
        });
      }
    } else if (diagram.format === 'mermaid') checkMermaidType(diagram.code, report);
    else if (diagram.format === 'structurizr') {
      const problem = structurizrProblem(diagram.code);
      if (problem) {
        const { path, line } = sourceOf(diagram, problem.line);
        issues.push({
          severity: 'error',
          rule: 'structurizr',
          id: diagram.id,
          path,
          line,
          message: problem.message,
        });
      }
    } else if (diagram.format === 'drawio') checkDrawio(diagram.code, report);
    // A diagram with a structural error already has an issue that says more.
    if (issues.slice(before).some((issue) => issue.severity === 'error')) continue;

    const result = extractModel(diagram);
    if (result.supported) {
      models.push({ diagram, model: result.model });
      for (const { line, text, drawing, path = diagram.path } of result.model.skipped) {
        // The views of one Structurizr workspace share its model, and diagrams may include
        // one file: say it once.
        const seen = `${path}:${line}`;
        if (skippedSeen.has(seen)) continue;
        skippedSeen.add(seen);
        issues.push({
          severity: drawing ? 'info' : 'warning',
          rule: 'model-skipped',
          id: diagram.id,
          path,
          line,
          message: drawing
            ? `Not part of the model: "${text}". If it is a relation, connect both ends to labelled shapes. Supported syntax: ${SUPPORTED_SYNTAX_URL}`
            : `Not part of the model: "${text}". The diagram still renders, but archtrail does not know which elements or relations this line adds. Supported syntax: ${SUPPORTED_SYNTAX_URL}`,
        });
      }
    } else if (issues.length === before) {
      // An unknown Mermaid type is already reported as a warning.
      report('info', 'model-unsupported', `No model: ${result.reason}. The diagram still renders.`);
    }
  }
  issues.push(...duplicateTitles(diagrams));
  issues.push(...checkElementNames(models, options.identity ?? EMPTY_IDENTITY));
  return issues;
}

export interface ValidateOptions {
  /** Metadata fields every diagram must have, e.g. `['owner']`. */
  requiredMetadata?: readonly (keyof DiagramMetadata)[];
  /** Synonyms and distinct names, from `discoverProject`. */
  identity?: ElementIdentity;
  /** URL and absolute path prefixes PlantUML diagrams may include; see {@link plantUmlFileAccess}. */
  allowIncludes?: readonly string[];
}

type Report = (severity: IssueSeverity, rule: string, message: string) => void;

/**
 * A `.drawio` file that cannot be read is an error. A `.drawio.svg` without the diagram
 * inside still shows its picture, so it is only a warning.
 */
function checkDrawio(code: string, report: Report): void {
  try {
    drawioPages(code);
  } catch (error) {
    const picture = /^(?:<\?xml[^>]*>\s*)?(?:<!DOCTYPE[^>]*>\s*)?<svg\b/i.test(code);
    report(picture ? 'warning' : 'error', 'drawio', (error as Error).message);
  }
}

/** Why a Structurizr workspace cannot be read, if it cannot. */
function structurizrProblem(code: string): { line: number; message: string } | undefined {
  try {
    parseStructurizr(code);
    return undefined;
  } catch (error) {
    if (!(error instanceof StructurizrSyntaxError)) throw error;
    return { line: error.line, message: error.message.replace(/^line \d+: /, '') };
  }
}

function checkPlantUmlMarkers(code: string, report: Report): void {
  const markers = [...code.matchAll(/^[ \t]*@(start|end)([a-z]+)\b/gim)].map((match) => ({
    kind: (match[1] as string).toLowerCase(),
    type: (match[2] as string).toLowerCase(),
  }));
  if (markers.length === 0) {
    report(
      'warning',
      'plantuml-markers',
      'No @startuml/@enduml. Some PlantUML renderers need them; add them to be safe.',
    );
    return;
  }

  let open: string | undefined;
  for (const { kind, type } of markers) {
    if (kind === 'start') {
      if (open !== undefined) {
        report(
          'error',
          'plantuml-markers',
          `@start${type} before the @end${open} of the previous diagram.`,
        );
        return;
      }
      open = type;
    } else if (open === undefined) {
      report('error', 'plantuml-markers', `@end${type} without a matching @start${type}.`);
      return;
    } else if (open !== type) {
      report('error', 'plantuml-markers', `@start${open} is closed by @end${type}.`);
      return;
    } else {
      open = undefined;
    }
  }
  if (open !== undefined) report('error', 'plantuml-markers', `@start${open} has no @end${open}.`);
}

function checkMermaidType(code: string, report: Report): void {
  const body = blankDirectives(code.replace(/^---\n[\s\S]*?\n---(?:\n|$)/, ''));
  const firstLine = body
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '' && !line.startsWith('%%'));
  if (firstLine === undefined) {
    report('error', 'empty', 'The diagram has only front matter or comments.');
    return;
  }
  const keyword = (firstLine.split(/[\s:;{]/)[0] ?? '').toLowerCase();
  if (!MERMAID_TYPES.has(keyword)) {
    report(
      'warning',
      'mermaid-type',
      `Unknown Mermaid diagram type "${keyword}". The first line should name the type, such as flowchart or sequenceDiagram.`,
    );
  }
}

/** Where an issue about `diagram` points: its id, file and starting line. */
function locate(diagram: DiagramSource): Pick<ValidationIssue, 'id' | 'path' | 'line'> {
  return {
    id: diagram.id,
    path: diagram.path,
    ...(diagram.line !== undefined && { line: diagram.line }),
  };
}

function duplicateTitles(diagrams: readonly DiagramSource[]): ValidationIssue[] {
  const byTitle = new Map<string, DiagramSource[]>();
  for (const diagram of diagrams) {
    const key = diagram.title.trim().toLowerCase();
    byTitle.set(key, [...(byTitle.get(key) ?? []), diagram]);
  }

  const issues: ValidationIssue[] = [];
  for (const group of byTitle.values()) {
    if (group.length < 2) continue;
    // A title taken from the file name (`architecture.drawio` in two folders), or
    // Structurizr's default for a view, was never written by the author: only titles they
    // wrote are worth a warning.
    for (const diagram of group.filter((diagram) => !defaultTitle(diagram))) {
      const others = group.filter((other) => other !== diagram).map((other) => other.path);
      issues.push({
        severity: 'warning',
        rule: 'duplicate-title',
        ...locate(diagram),
        message: `Title "${diagram.title}" is also used by ${others.join(', ')}. Search results and links are easier to tell apart with distinct titles.`,
      });
    }
  }
  return issues;
}

/**
 * Whether the title is one archtrail gave: the file name, as a diagram without a title of
 * its own gets (`api`, `api (2)`), or Structurizr's for an untitled view (`[Container] Shop`).
 */
function defaultTitle(diagram: DiagramSource): boolean {
  if (
    diagram.format === 'structurizr' &&
    /^\[(?:System Landscape|System Context|Container|Component|Dynamic)\]/.test(diagram.title)
  ) {
    return true;
  }
  const name = diagram.path.slice(diagram.path.lastIndexOf('/') + 1);
  const base = name
    .slice(0, name.length - extensionOf(name).length)
    .trim()
    .toLowerCase();
  const title = diagram.title.trim().toLowerCase();
  return (
    title === base || (title.startsWith(`${base} (`) && /^ \(\d+\)$/.test(title.slice(base.length)))
  );
}
