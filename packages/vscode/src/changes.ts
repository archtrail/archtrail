import {
  type DiagramChangeStatus,
  type DiagramFormat,
  type DiagramMarks,
  type DiagramSource,
  type DiffRelation,
  diagramMarks,
  diffArchitecture,
  type ModelDiff,
  parseDiagramFile,
} from '@archtrail/core';

/** One side of a changed diagram: its code and what to mark on its drawing. */
export interface ChangeSide {
  code: string;
  marks: DiagramMarks;
}

/** A diagram of the file that differs from the base. */
export interface DiagramChange {
  id: string;
  title: string;
  format: DiagramFormat;
  status: DiagramChangeStatus;
  /** Absent for an added diagram. */
  before?: ChangeSide;
  /** Absent for a removed diagram. */
  after?: ChangeSide;
  /** What changed, one line each, as in the pull request comment. */
  lines: string[];
  /** Why the model could not be compared, when it could not. */
  unsupported?: string;
}

/**
 * What changed in the diagrams of one file since the base.
 *
 * @param baseText - The file in the base, or `undefined` when it is new.
 * @param headText - The file as it is now (unsaved edits included).
 */
export function fileChanges(
  path: string,
  baseText: string | undefined,
  headText: string,
): DiagramChange[] {
  const base = baseText === undefined ? [] : parseDiagramFile(path, baseText);
  const head = parseDiagramFile(path, headText);
  const baseById = byId(base);
  const headById = byId(head);
  return diffArchitecture(base, head).diagrams.map((diagram) => {
    const before = baseById.get(diagram.id);
    const after = headById.get(diagram.id);
    const marks = diagramMarks(diagram, before, after);
    return {
      id: diagram.id,
      title: diagram.title,
      format: diagram.format,
      status: diagram.status,
      ...(before && { before: { code: before.code, marks: marks.before } }),
      ...(after && { after: { code: after.code, marks: marks.after } }),
      lines: diagram.model ? describe(diagram.model) : [],
      ...(diagram.unsupported !== undefined && { unsupported: diagram.unsupported }),
    };
  });
}

/** The model diff as lines: `+` added, `−` removed, `~` changed. */
export function describe(model: ModelDiff): string[] {
  const lines: string[] = [];
  for (const element of model.elements.added) lines.push(`+ ${element.label} (${element.kind})`);
  for (const element of model.elements.removed) lines.push(`− ${element.label} (${element.kind})`);
  for (const { element, changes } of model.elements.changed) {
    const fields = changes.map(
      (change) => `${change.field} ${fromTo(change.before, change.after)}`,
    );
    lines.push(`~ ${element.label}: ${fields.join('; ')}`);
  }
  for (const relation of model.relations.added) lines.push(`+ ${arrow(relation)}`);
  for (const relation of model.relations.removed) lines.push(`− ${arrow(relation)}`);
  for (const { relation, changes } of model.relations.changed) {
    const fields = changes.map(
      (change) => `${change.field} ${fromTo(change.before, change.after)}`,
    );
    lines.push(`~ ${arrow(relation)}: ${fields.join('; ')}`);
  }
  return lines;
}

function arrow(relation: DiffRelation): string {
  const label = relation.label ? `: ${relation.label}` : '';
  return `${relation.fromLabel} → ${relation.toLabel}${label}`;
}

function fromTo(before: string | undefined, after: string | undefined): string {
  return `${before === undefined ? '(none)' : `"${before}"`} → ${after === undefined ? '(none)' : `"${after}"`}`;
}

function byId(diagrams: readonly DiagramSource[]): Map<string, DiagramSource> {
  return new Map(diagrams.map((diagram) => [diagram.id, diagram]));
}
