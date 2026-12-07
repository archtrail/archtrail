import { extractModel } from './extract.js';
import { type ElementIdentity, EMPTY_IDENTITY, resolveKey } from './identity.js';
import type { ElementKind, ModelElement, ModelRelation } from './model.js';
import { buildProjectModel, type ProjectModel } from './project-model.js';
import type { DiagramFormat, DiagramSource } from './types.js';

/** An element as one side of the diff sees it. */
export interface DiffElement {
  /** Key, with synonyms resolved. */
  key: string;
  label: string;
  kind: ElementKind;
  technology?: string;
  description?: string;
  /** Key of the enclosing boundary. */
  parent?: string;
}

/** A relation as one side of the diff sees it. */
export interface DiffRelation {
  /** Key of the source element, with synonyms resolved. */
  from: string;
  /** Key of the target element, with synonyms resolved. */
  to: string;
  /** Names of the two elements, as that side writes them. */
  fromLabel: string;
  toLabel: string;
  label?: string;
  technology?: string;
}

/** One property that differs between the base and the head. */
export interface FieldChange<F extends string = string> {
  field: F;
  /** Absent when the base did not have it. */
  before?: string;
  /** Absent when the head does not have it. */
  after?: string;
}

export interface ElementChange {
  /** The element in the head. */
  element: DiffElement;
  changes: FieldChange<'label' | 'kind' | 'technology' | 'description' | 'parent'>[];
}

export interface RelationChange {
  /** The relation in the head. */
  relation: DiffRelation;
  changes: FieldChange<'label' | 'technology'>[];
}

/** What changed in the model of one diagram. Every list is empty when nothing did. */
export interface ModelDiff {
  elements: { added: DiffElement[]; removed: DiffElement[]; changed: ElementChange[] };
  relations: { added: DiffRelation[]; removed: DiffRelation[]; changed: RelationChange[] };
}

export type DiagramChangeStatus = 'added' | 'removed' | 'modified';

/** A diagram that is new, gone, or whose code changed. */
export interface DiagramDiff {
  /** Diagram id: the same id in the base and the head means the same diagram. */
  id: string;
  status: DiagramChangeStatus;
  /** Title in the head, or in the base for a removed diagram. */
  title: string;
  /** Present when a modified diagram's title changed. */
  previousTitle?: string;
  path: string;
  format: DiagramFormat;
  /**
   * The model diff. For an added diagram everything is added, for a removed one
   * everything is removed. A modified diagram can have an empty model diff: its layout,
   * styling or comments changed, not what it says.
   *
   * Absent when the diagram is outside the supported syntax on the side that matters
   * (both sides, for a modified diagram); `unsupported` says why.
   */
  model?: ModelDiff;
  unsupported?: string;
  /**
   * AI coding agents that made or co-authored a commit changing the diagram's file in the
   * range, by name. Filled in by the CLI from git, never by {@link diffArchitecture}.
   */
  agents?: string[];
}

/** The difference between two versions of a project's architecture. */
export interface ArchitectureDiff {
  /** Only diagrams that changed, sorted by path then id. */
  diagrams: DiagramDiff[];
  /**
   * Project-wide: elements that appear in no diagram of the base and in some diagram of
   * the head (added), and the reverse (removed). An element moved from one diagram to
   * another is neither.
   */
  elements: { added: DiffElement[]; removed: DiffElement[] };
  /** Project-wide, like `elements`: arrows between two elements that are new or gone. */
  relations: { added: DiffRelation[]; removed: DiffRelation[] };
}

export interface DiffOptions {
  /**
   * Synonyms and distinct names. Both sides are read with the same identity, normally
   * the head's, so that declaring a synonym does not show up as a renamed element.
   */
  identity?: ElementIdentity;
}

/**
 * Compares two versions of a project's diagrams: which diagrams were added, removed or
 * modified, and for each, which elements and relations were added, removed or changed.
 * Diagrams are matched by id, which comes from the file path: a renamed file is one
 * diagram removed and one added.
 */
export function diffArchitecture(
  base: readonly DiagramSource[],
  head: readonly DiagramSource[],
  options: DiffOptions = {},
): ArchitectureDiff {
  const identity = options.identity ?? EMPTY_IDENTITY;
  const baseById = new Map(base.map((diagram) => [diagram.id, diagram]));
  const headById = new Map(head.map((diagram) => [diagram.id, diagram]));

  const diagrams: DiagramDiff[] = [];
  for (const after of head) {
    const before = baseById.get(after.id);
    if (!before) diagrams.push(diagramDiff('added', undefined, after, identity));
    else if (before.code !== after.code || before.title !== after.title) {
      diagrams.push(diagramDiff('modified', before, after, identity));
    }
  }
  for (const before of base) {
    if (!headById.has(before.id))
      diagrams.push(diagramDiff('removed', before, undefined, identity));
  }
  diagrams.sort((a, b) => byCodeUnit(a.path, b.path) || byCodeUnit(a.id, b.id));

  const baseModel = buildProjectModel(base, identity);
  const headModel = buildProjectModel(head, identity);
  return {
    diagrams,
    elements: {
      added: missingElements(headModel, baseModel),
      removed: missingElements(baseModel, headModel),
    },
    relations: {
      added: missingRelations(headModel, baseModel),
      removed: missingRelations(baseModel, headModel),
    },
  };
}

/** True when nothing changed. */
export function isEmptyDiff(diff: ArchitectureDiff): boolean {
  return diff.diagrams.length === 0;
}

/** True when the model diff lists no change. */
export function isEmptyModelDiff(model: ModelDiff): boolean {
  const { elements: e, relations: r } = model;
  return (
    e.added.length + e.removed.length + e.changed.length === 0 &&
    r.added.length + r.removed.length + r.changed.length === 0
  );
}

interface SideModel {
  elements: DiffElement[];
  relations: DiffRelation[];
}

type SideResult = { supported: true; model: SideModel } | { supported: false; reason: string };

function diagramDiff(
  status: DiagramChangeStatus,
  before: DiagramSource | undefined,
  after: DiagramSource | undefined,
  identity: ElementIdentity,
): DiagramDiff {
  const current = (after ?? before) as DiagramSource;
  const result: DiagramDiff = {
    id: current.id,
    status,
    title: current.title,
    ...(before && after && before.title !== after.title && { previousTitle: before.title }),
    path: current.path,
    format: current.format,
  };

  const empty: SideResult = { supported: true, model: { elements: [], relations: [] } };
  const baseSide = before ? sideModel(before, identity) : empty;
  const headSide = after ? sideModel(after, identity) : empty;
  if (!baseSide.supported || !headSide.supported) {
    // A diagram that only now enters (or leaves) the supported syntax is compared
    // against an empty model, so its elements still show up.
    if (status === 'modified' && baseSide.supported !== headSide.supported) {
      result.model = compareModels(
        baseSide.supported ? baseSide.model : empty.model,
        headSide.supported ? headSide.model : empty.model,
      );
      return result;
    }
    result.unsupported = !headSide.supported
      ? headSide.reason
      : (baseSide as { reason: string }).reason;
    return result;
  }
  result.model = compareModels(baseSide.model, headSide.model);
  return result;
}

function sideModel(diagram: DiagramSource, identity: ElementIdentity): SideResult {
  const result = extractModel(diagram);
  if (!result.supported) return result;

  const elements = new Map<string, DiffElement>();
  for (const element of result.model.elements) {
    const key = resolveKey(identity, element.key);
    // Synonyms in one diagram are one element there: keep the first.
    if (!elements.has(key)) elements.set(key, toDiffElement(element, key, identity));
  }
  const labelOf = (key: string) => elements.get(key)?.label ?? key;
  const relations = result.model.relations.map((relation) =>
    toDiffRelation(relation, identity, labelOf),
  );
  return { supported: true, model: { elements: [...elements.values()], relations } };
}

function toDiffElement(element: ModelElement, key: string, identity: ElementIdentity): DiffElement {
  return {
    key,
    label: element.label,
    kind: element.kind,
    ...(element.technology !== undefined && { technology: element.technology }),
    ...(element.description !== undefined && { description: element.description }),
    ...(element.parent !== undefined && { parent: resolveKey(identity, element.parent) }),
  };
}

function toDiffRelation(
  relation: ModelRelation,
  identity: ElementIdentity,
  labelOf: (key: string) => string,
): DiffRelation {
  const from = resolveKey(identity, relation.from);
  const to = resolveKey(identity, relation.to);
  return {
    from,
    to,
    fromLabel: labelOf(from),
    toLabel: labelOf(to),
    ...(relation.label !== undefined && { label: relation.label }),
    ...(relation.technology !== undefined && { technology: relation.technology }),
  };
}

const ELEMENT_FIELDS = ['label', 'kind', 'technology', 'description', 'parent'] as const;
const RELATION_FIELDS = ['label', 'technology'] as const;

function compareModels(base: SideModel, head: SideModel): ModelDiff {
  const baseElements = new Map(base.elements.map((element) => [element.key, element]));
  const headKeys = new Set(head.elements.map((element) => element.key));

  const elements: ModelDiff['elements'] = { added: [], removed: [], changed: [] };
  for (const element of head.elements) {
    const before = baseElements.get(element.key);
    if (!before) {
      elements.added.push(element);
      continue;
    }
    const changes = fieldChanges(before, element, ELEMENT_FIELDS);
    if (changes.length > 0) elements.changed.push({ element, changes });
  }
  elements.removed = base.elements.filter((element) => !headKeys.has(element.key));

  return { elements, relations: compareRelations(base.relations, head.relations) };
}

/**
 * Relations have no identity of their own, and a sequence diagram can send the same
 * message twice, so they are compared as lists: identical relations cancel out first,
 * then what is left between the same two elements is paired up, in order, as changed.
 */
function compareRelations(
  base: readonly DiffRelation[],
  head: readonly DiffRelation[],
): ModelDiff['relations'] {
  const exact = (r: DiffRelation) => `${r.from}\n${r.to}\n${r.label ?? ''}\n${r.technology ?? ''}`;
  const ends = (r: DiffRelation) => `${r.from}\n${r.to}`;

  const unmatched = new Map<string, DiffRelation[]>();
  for (const relation of base) push(unmatched, exact(relation), relation);
  const added: DiffRelation[] = [];
  for (const relation of head) {
    if (!unmatched.get(exact(relation))?.shift()) added.push(relation);
  }
  const removed = [...unmatched.values()].flat();
  // Keep the base order for removed relations.
  removed.sort((a, b) => base.indexOf(a) - base.indexOf(b));

  const removedByEnds = new Map<string, DiffRelation[]>();
  for (const relation of removed) push(removedByEnds, ends(relation), relation);
  const result: ModelDiff['relations'] = { added: [], removed: [], changed: [] };
  const paired = new Set<DiffRelation>();
  for (const relation of added) {
    const before = removedByEnds.get(ends(relation))?.shift();
    if (before) {
      paired.add(before);
      result.changed.push({ relation, changes: fieldChanges(before, relation, RELATION_FIELDS) });
    } else {
      result.added.push(relation);
    }
  }
  result.removed = removed.filter((relation) => !paired.has(relation));
  return result;
}

function fieldChanges<T extends object, F extends keyof T & string>(
  before: T,
  after: T,
  fields: readonly F[],
): FieldChange<F>[] {
  const changes: FieldChange<F>[] = [];
  for (const field of fields) {
    const a = before[field] as string | undefined;
    const b = after[field] as string | undefined;
    if (a === b) continue;
    changes.push({
      field,
      ...(a !== undefined && { before: a }),
      ...(b !== undefined && { after: b }),
    });
  }
  return changes;
}

function missingElements(from: ProjectModel, other: ProjectModel): DiffElement[] {
  const keys = new Set(other.elements.map((element) => element.key));
  return from.elements
    .filter((element) => !keys.has(element.key))
    .map((element) => ({
      key: element.key,
      label: element.label,
      kind: element.kind,
      ...(element.technology !== undefined && { technology: element.technology }),
      ...(element.description !== undefined && { description: element.description }),
    }));
}

function missingRelations(from: ProjectModel, other: ProjectModel): DiffRelation[] {
  const ids = new Set(other.relations.map((relation) => `${relation.from}\n${relation.to}`));
  const labels = new Map(from.elements.map((element) => [element.key, element.label]));
  return from.relations
    .filter((relation) => !ids.has(`${relation.from}\n${relation.to}`))
    .map((relation) => {
      const first = relation.occurrences[0];
      return {
        from: relation.from,
        to: relation.to,
        fromLabel: labels.get(relation.from) ?? relation.from,
        toLabel: labels.get(relation.to) ?? relation.to,
        ...(first?.label !== undefined && { label: first.label }),
        ...(first?.technology !== undefined && { technology: first.technology }),
      };
    });
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export type MarkKind = 'added' | 'changed' | 'removed';

/** What to mark on one rendered diagram, with the ids the diagram source uses. */
export interface DiagramMarks {
  elements: { kind: MarkKind; id: string; label: string }[];
  relations: { kind: MarkKind; from: string; to: string; occurrence: number }[];
}

/**
 * What to mark on the two renderings of a changed diagram: on the base (before),
 * what was removed; on the head (after), what was added or changed. Ids are those of the
 * diagram source (aliases, node ids), which is what rendered SVG carries; `occurrence`
 * says which of several relations between the same two elements is meant.
 */
export function diagramMarks(
  diagram: DiagramDiff,
  base: DiagramSource | undefined,
  head: DiagramSource | undefined,
  options: DiffOptions = {},
): { before: DiagramMarks; after: DiagramMarks } {
  const identity = options.identity ?? EMPTY_IDENTITY;
  const before: DiagramMarks = { elements: [], relations: [] };
  const after: DiagramMarks = { elements: [], relations: [] };
  const model = diagram.model;
  if (!model) return { before, after };

  const beforeSide = base && sourceIds(base, identity);
  const afterSide = head && sourceIds(head, identity);

  const element = (side: SourceIds | undefined, kind: MarkKind, e: DiffElement) => ({
    kind,
    id: side?.ids.get(e.key) ?? e.label,
    label: e.label,
  });
  // A whole new or deleted diagram is all one change: nothing to single out.
  if (diagram.status === 'modified') {
    before.elements = model.elements.removed.map((e) => element(beforeSide, 'removed', e));
    before.relations = relationMarks(beforeSide, 'removed', model.relations.removed);
    after.elements = [
      ...model.elements.added.map((e) => element(afterSide, 'added', e)),
      ...model.elements.changed.map((c) => element(afterSide, 'changed', c.element)),
    ];
    after.relations = [
      ...relationMarks(afterSide, 'added', model.relations.added),
      ...relationMarks(
        afterSide,
        'changed',
        model.relations.changed.map((c) => c.relation),
      ),
    ];
  }
  return { before, after };
}

interface SourceIds {
  /** Element key → id in the source. */
  ids: Map<string, string>;
  relations: DiffRelation[];
}

function sourceIds(diagram: DiagramSource, identity: ElementIdentity): SourceIds | undefined {
  const result = extractModel(diagram);
  if (!result.supported) return undefined;
  const ids = new Map<string, string>();
  for (const element of result.model.elements) {
    const key = resolveKey(identity, element.key);
    if (!ids.has(key)) ids.set(key, element.alias ?? element.label);
  }
  const relations = result.model.relations.map((relation) =>
    toDiffRelation(relation, identity, (key) => key),
  );
  return { ids, relations };
}

/** Marks for relations, each matched to its place among the side's relations. */
function relationMarks(
  side: SourceIds | undefined,
  kind: MarkKind,
  relations: readonly DiffRelation[],
): DiagramMarks['relations'] {
  const used = new Set<number>();
  return relations.map((relation) => {
    const all = side?.relations ?? [];
    let index = all.findIndex(
      (r, i) =>
        !used.has(i) &&
        r.from === relation.from &&
        r.to === relation.to &&
        r.label === relation.label &&
        r.technology === relation.technology,
    );
    if (index < 0)
      index = all.findIndex(
        (r, i) => !used.has(i) && r.from === relation.from && r.to === relation.to,
      );
    if (index >= 0) used.add(index);
    const occurrence =
      index < 0
        ? 0
        : all.slice(0, index).filter((r) => r.from === relation.from && r.to === relation.to)
            .length;
    return {
      kind,
      from: side?.ids.get(relation.from) ?? relation.fromLabel,
      to: side?.ids.get(relation.to) ?? relation.toLabel,
      occurrence,
    };
  });
}
