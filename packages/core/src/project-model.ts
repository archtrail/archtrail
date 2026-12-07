import { extractModel } from './extract.js';
import { type ElementIdentity, EMPTY_IDENTITY, resolveKey } from './identity.js';
import type { ElementKind } from './model.js';
import type { DiagramSource } from './types.js';

/** Where an element appears: one entry per diagram, at its first line there. */
export interface ElementOccurrence {
  /** Diagram id. */
  diagram: string;
  line: number;
  /** The name as written in that diagram. */
  label: string;
}

/** An element of the whole project: the same element in every diagram that uses it. */
export interface ProjectElement {
  /** Key of the canonical name, with synonyms resolved. */
  key: string;
  /**
   * The canonical name: as declared under `elements.synonyms`, otherwise the name most
   * diagrams use (the first one seen on a tie).
   */
  label: string;
  /** The first kind more specific than `element` any diagram gives it. */
  kind: ElementKind;
  /** The first technology any diagram states. */
  technology?: string;
  /** The first description any diagram gives. */
  description?: string;
  /** Other names it is written as, synonyms and spellings, in order of first use. */
  names: string[];
  /** In the order of the diagrams. */
  occurrences: ElementOccurrence[];
}

export interface RelationOccurrence {
  diagram: string;
  line: number;
  label?: string;
  technology?: string;
  /** A reply in a sequence diagram, not a dependency. */
  reply?: true;
}

/** Every arrow from one element to another, across diagrams. */
export interface ProjectRelation {
  from: string;
  to: string;
  occurrences: RelationOccurrence[];
}

/** What the model knows about one diagram. */
export type DiagramModelSummary =
  | {
      supported: true;
      /** Keys of its elements, with synonyms resolved, in order of appearance. */
      elements: string[];
      /** Number of statements left out of the model. */
      skipped: number;
    }
  | { supported: false; reason: string };

/** The elements and relations of all diagrams, merged by identity. */
export interface ProjectModel {
  /** Sorted by label. */
  elements: ProjectElement[];
  /** Sorted by source, then target label. */
  relations: ProjectRelation[];
  /** By diagram id. */
  diagrams: Map<string, DiagramModelSummary>;
}

/**
 * Extracts the model of every diagram and merges it into one: elements with the same
 * key, or declared synonyms of each other, become one element that lists every diagram
 * it appears in, and relations between the same two elements are merged the same way.
 */
export function buildProjectModel(
  diagrams: readonly DiagramSource[],
  identity: ElementIdentity = EMPTY_IDENTITY,
): ProjectModel {
  const elements = new Map<string, ProjectElement & { counts: Map<string, number> }>();
  const relations = new Map<string, ProjectRelation>();
  const summaries = new Map<string, DiagramModelSummary>();

  for (const diagram of diagrams) {
    const result = extractModel(diagram);
    if (!result.supported) {
      summaries.set(diagram.id, { supported: false, reason: result.reason });
      continue;
    }

    const keys: string[] = [];
    for (const element of result.model.elements) {
      const key = resolveKey(identity, element.key);
      let merged = elements.get(key);
      if (!merged) {
        merged = {
          key,
          label: element.label,
          kind: 'element',
          names: [],
          occurrences: [],
          counts: new Map(),
        };
        elements.set(key, merged);
      }
      if (merged.kind === 'element') merged.kind = element.kind;
      if (element.technology !== undefined) merged.technology ??= element.technology;
      if (element.description !== undefined) merged.description ??= element.description;
      // Synonyms in one diagram are one element there: keep its first occurrence.
      if (keys.includes(key)) continue;
      keys.push(key);
      merged.occurrences.push({ diagram: diagram.id, line: element.line, label: element.label });
      merged.counts.set(element.label, (merged.counts.get(element.label) ?? 0) + 1);
    }

    for (const relation of result.model.relations) {
      const from = resolveKey(identity, relation.from);
      const to = resolveKey(identity, relation.to);
      const id = `${from} ${to}`;
      let merged = relations.get(id);
      if (!merged) {
        merged = { from, to, occurrences: [] };
        relations.set(id, merged);
      }
      merged.occurrences.push({
        diagram: diagram.id,
        line: relation.line,
        ...(relation.label !== undefined && { label: relation.label }),
        ...(relation.technology !== undefined && { technology: relation.technology }),
        ...(relation.reply && { reply: true as const }),
      });
    }

    summaries.set(diagram.id, {
      supported: true,
      elements: keys,
      skipped: result.model.skipped.length,
    });
  }

  const projectElements = [...elements.values()].map(({ counts, ...element }) => {
    const label = identity.labels.get(element.key) ?? mostUsed(counts);
    return { ...element, label, names: [...counts.keys()].filter((name) => name !== label) };
  });
  const byKey = new Map(projectElements.map((element) => [element.key, element.label]));
  const compare = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

  return {
    elements: projectElements.sort((a, b) => compare(a.label, b.label) || compare(a.key, b.key)),
    relations: [...relations.values()].sort(
      (a, b) =>
        compare(byKey.get(a.from) ?? a.from, byKey.get(b.from) ?? b.from) ||
        compare(byKey.get(a.to) ?? a.to, byKey.get(b.to) ?? b.to),
    ),
    diagrams: summaries,
  };
}

/** The name with the highest count; the first one seen on a tie. */
function mostUsed(counts: ReadonlyMap<string, number>): string {
  let best = '';
  let bestCount = 0;
  for (const [name, count] of counts) {
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }
  return best;
}
