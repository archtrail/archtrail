import type { DiagramMetadata, DiagramSource } from './types.js';

export type IssueSeverity = 'error' | 'warning';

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
 * diagram types and titles used by more than one diagram.
 *
 * Syntax errors inside a diagram are only found by rendering it; the CLI's
 * `validate` command does that for PlantUML when a renderer is configured.
 *
 * @returns Issues in the order of `diagrams`, then duplicate titles.
 */
export function validateDiagrams(
  diagrams: readonly DiagramSource[],
  options: ValidateOptions = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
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
    if (diagram.format === 'plantuml') checkPlantUmlMarkers(diagram.code, report);
    else checkMermaidType(diagram.code, report);
  }
  issues.push(...duplicateTitles(diagrams));
  return issues;
}

export interface ValidateOptions {
  /** Metadata fields every diagram must have, e.g. `['owner']`. */
  requiredMetadata?: readonly (keyof DiagramMetadata)[];
}

type Report = (severity: IssueSeverity, rule: string, message: string) => void;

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
  const body = code.replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '');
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
    for (const diagram of group) {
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
