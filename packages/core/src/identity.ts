import type { DiagramModel } from './model.js';
import { toId } from './parse.js';
import type { DiagramSource } from './types.js';
import type { ValidationIssue } from './validate.js';

/**
 * The `elements:` section of an `architecture.yml` file.
 *
 * ```yaml
 * elements:
 *   synonyms:
 *     Orders DB: [PostgreSQL, orders-db]
 *   distinct:
 *     - [Web App, Web API]
 * ```
 */
export interface ElementsConfig {
  /** A name, and the other names the same element goes by in some diagrams. */
  synonyms: { name: string; synonyms: string[] }[];
  /** Groups of names that look alike but are different elements. */
  distinct: string[][];
}

/**
 * How element keys are resolved across the project: synonyms map to the key of their
 * canonical name; names declared distinct are never reported as look-alikes.
 */
export interface ElementIdentity {
  /** Key of a synonym → key of the canonical name. */
  synonyms: ReadonlyMap<string, string>;
  /** Key of a canonical name → the name as written in `architecture.yml`. */
  labels: ReadonlyMap<string, string>;
  /** Pairs of keys declared distinct, as `pairKey(a, b)`. */
  distinct: ReadonlySet<string>;
  /** Every group of names, with the file it is declared in, to report unused ones. */
  groups: readonly {
    path: string;
    list: 'synonyms' | 'distinct';
    names: readonly string[];
  }[];
}

export const EMPTY_IDENTITY: ElementIdentity = {
  synonyms: new Map(),
  labels: new Map(),
  distinct: new Set(),
  groups: [],
};

type Report = (message: string) => void;

/** Reads the `elements:` value of an `architecture.yml` file. */
export function parseElementsConfig(value: unknown, report: Report): ElementsConfig {
  const config: ElementsConfig = { synonyms: [], distinct: [] };
  if (!isRecord(value)) {
    report('"elements" must be a mapping with synonyms and distinct.');
    return config;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'synonyms') {
      if (!isRecord(entry)) {
        report('"elements.synonyms" must map a name to its other names.');
        continue;
      }
      for (const [name, others] of Object.entries(entry)) {
        const list = typeof others === 'string' ? [others] : others;
        if (name.trim() === '' || !isNameList(list) || list.length === 0) {
          report(`"elements.synonyms.${name}" must be a list of names.`);
          continue;
        }
        config.synonyms.push({ name: name.trim(), synonyms: list.map((s) => s.trim()) });
      }
    } else if (key === 'distinct') {
      const groups = Array.isArray(entry) ? entry : [];
      if (!Array.isArray(entry) || !groups.every((g) => isNameList(g) && g.length >= 2)) {
        report(
          '"elements.distinct" must be a list of groups of two or more names, such as [[Web App, Web API]].',
        );
        continue;
      }
      config.distinct.push(...(groups as string[][]).map((g) => g.map((name) => name.trim())));
    } else {
      report(`Unknown key "elements.${key}". Known keys: synonyms, distinct.`);
    }
  }
  return config;
}

/**
 * Combines the `elements:` sections of every `architecture.yml` file. They apply to the
 * whole project, wherever the file is: an element has one identity across all diagrams.
 * Contradictions are reported, and the entry that causes them is left out.
 */
export function createIdentity(
  files: readonly { path: string; elements: ElementsConfig }[],
  report: (path: string, message: string) => void,
): ElementIdentity {
  const synonyms = new Map<string, string>();
  const labels = new Map<string, string>();
  const distinct = new Set<string>();
  const groups: ElementIdentity['groups'][number][] = [];

  for (const { path, elements } of files) {
    for (const group of elements.synonyms) {
      const canonical = toId(group.name);
      if (synonyms.has(canonical)) {
        report(
          path,
          `"${group.name}" is listed as a synonym of "${labels.get(synonyms.get(canonical) ?? '')}", so it cannot have synonyms of its own. List all the names under one of them.`,
        );
        continue;
      }
      labels.set(canonical, labels.get(canonical) ?? group.name);
      for (const name of group.synonyms) {
        const key = toId(name);
        if (key === canonical) continue;
        const existing = synonyms.get(key);
        if (existing !== undefined && existing !== canonical) {
          report(
            path,
            `"${name}" is listed as a synonym of both "${labels.get(existing)}" and "${group.name}".`,
          );
          continue;
        }
        if (labels.has(key)) {
          report(
            path,
            `"${name}" has synonyms of its own, so it cannot be a synonym of "${group.name}". List all the names under one of them.`,
          );
          continue;
        }
        synonyms.set(key, canonical);
      }
      groups.push({ path, list: 'synonyms', names: [group.name, ...group.synonyms] });
    }
  }

  const resolve = (key: string) => synonyms.get(key) ?? key;
  for (const { path, elements } of files) {
    for (const names of elements.distinct) {
      const keys = names.map((name) => resolve(toId(name)));
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          const [a, b] = [keys[i] as string, keys[j] as string];
          if (a === b) {
            report(
              path,
              `"${names[i]}" and "${names[j]}" are listed as distinct, but they are the same element: the same name, or synonyms.`,
            );
          } else {
            distinct.add(pairKey(a, b));
          }
        }
      }
      groups.push({ path, list: 'distinct', names });
    }
  }
  return { synonyms, labels, distinct, groups };
}

/** Key of an unordered pair of element keys. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a} ${b}` : `${b} ${a}`;
}

/** The key an element is known by across the project. */
export function resolveKey(identity: ElementIdentity, key: string): string {
  return identity.synonyms.get(key) ?? key;
}

/**
 * Finds element names that look like typos of each other across diagrams, such as
 * "Payment Service" and "Payment Servce", and `elements:` entries no diagram uses.
 *
 * Two names are compared only if no diagram uses both: inside one diagram, the author
 * clearly meant two elements.
 */
export function checkElementNames(
  models: readonly { diagram: DiagramSource; model: DiagramModel }[],
  identity: ElementIdentity,
): ValidationIssue[] {
  interface Occurrence {
    label: string;
    diagrams: DiagramSource[];
    /** Line of the first occurrence in each diagram, by diagram id. */
    lines: Map<string, number>;
  }
  const occurrences = new Map<string, Occurrence>();
  const rawKeys = new Set<string>();

  for (const { diagram, model } of models) {
    for (const element of model.elements) {
      rawKeys.add(element.key);
      const key = resolveKey(identity, element.key);
      let occurrence = occurrences.get(key);
      if (!occurrence) {
        occurrence = {
          label: identity.labels.get(key) ?? element.label,
          diagrams: [],
          lines: new Map(),
        };
        occurrences.set(key, occurrence);
      }
      if (!occurrence.lines.has(diagram.id)) {
        occurrence.diagrams.push(diagram);
        occurrence.lines.set(diagram.id, element.line);
      }
    }
  }

  const issues: ValidationIssue[] = [];
  const keys = [...occurrences.keys()].sort();
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const [a, b] = [keys[i] as string, keys[j] as string];
      if (identity.distinct.has(pairKey(a, b)) || !looksAlike(a, b)) continue;
      const first = occurrences.get(a) as Occurrence;
      const second = occurrences.get(b) as Occurrence;
      if (first.diagrams.some((diagram) => second.lines.has(diagram.id))) continue;

      // Report the rarer name, where the typo most likely is.
      const [rare, common] =
        first.diagrams.length < second.diagrams.length ||
        (first.diagrams.length === second.diagrams.length &&
          (first.diagrams[0]?.path ?? '') > (second.diagrams[0]?.path ?? ''))
          ? [first, second]
          : [second, first];
      const diagram = rare.diagrams[0] as DiagramSource;
      issues.push({
        severity: 'warning',
        rule: 'similar-elements',
        id: diagram.id,
        path: diagram.path,
        line: rare.lines.get(diagram.id) as number,
        message: `"${rare.label}" looks like "${common.label}" (${listPaths(common.diagrams)}). If they are the same element, use one name, or list one as a synonym of the other under elements.synonyms in architecture.yml. If they are different, list them under elements.distinct.`,
      });
    }
  }

  for (const group of identity.groups) {
    const used = group.names.filter((name) => rawKeys.has(toId(name)));
    if (group.list === 'synonyms' && used.length === 0) {
      issues.push({
        severity: 'warning',
        rule: 'unused-elements',
        path: group.path,
        message: `No diagram uses "${group.names[0]}" or its synonyms (${group.names.slice(1).join(', ')}).`,
      });
    }
    if (group.list === 'distinct') {
      for (const name of group.names.filter((n) => !used.includes(n))) {
        issues.push({
          severity: 'warning',
          rule: 'unused-elements',
          path: group.path,
          message: `No diagram uses "${name}", listed under elements.distinct.`,
        });
      }
    }
  }
  return issues;
}

function listPaths(diagrams: readonly DiagramSource[]): string {
  const paths = [...new Set(diagrams.map((diagram) => diagram.path))];
  const shown = paths.slice(0, 3).join(', ');
  return paths.length > 3 ? `${shown} and ${paths.length - 3} more` : shown;
}

/**
 * Whether two keys look like the same name written two ways: equal once dashes are
 * removed (`orderservice`, `order-service`), or within a small edit distance that
 * grows with length. Short keys and keys that differ in their numbers (`api-v1`,
 * `api-v2`) never look alike.
 */
export function looksAlike(a: string, b: string): boolean {
  const [x, y] = [a.replaceAll('-', ''), b.replaceAll('-', '')];
  if (x === y) return true;
  if (digits(a) !== digits(b)) return false;

  // Word by word: a typo changes letters inside one word. A different word, even a short
  // one ("lock" and "unlock", "mn-info" and "vp-info"), names a different element.
  const [left, right] = [a.split('-'), b.split('-')];
  // Different word counts are alike only when the words join up the same (checked above).
  if (left.length !== right.length) return false;
  // A one-word name and its plural ("Plugin" and "Plugins") are usually a thing and a
  // group of them. In a longer name ("Payments Service") the plural is only a variant.
  if (left.length === 1 && plural(a, b)) return false;
  const changed = left.flatMap((word, i) => (word === right[i] ? [] : [[word, right[i] ?? '']]));
  if (changed.length === 0 || changed.length > 2) return false;
  // Every changed word is a typo, and two letters at most change in all.
  const total = changed.reduce((sum, [p, q]) => sum + editDistance(p ?? '', q ?? ''), 0);
  return total <= 2 && changed.every(([p, q]) => typo(p ?? '', q ?? '', 2));
}

/** Whether one word is the other's English plural: `plugin`/`plugins`, `bus`/`buses`, `policy`/`policies`. */
function plural(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return (
    (!short.endsWith('s') && long === `${short}s`) ||
    long === `${short}es` ||
    (short.endsWith('y') && long === `${short.slice(0, -1)}ies`)
  );
}

/** Within the edit distance a typo makes in words this long, never more than `max`. */
function typo(x: string, y: string, max: number): boolean {
  const length = Math.min(x.length, y.length);
  const limit = Math.min(max, length < 5 ? 0 : length < 10 ? 1 : 2);
  if (limit === 0 || Math.abs(x.length - y.length) > limit) return false;
  return editDistance(x, y) <= limit;
}

function digits(text: string): string {
  return text.replace(/\D+/g, ' ').trim();
}

/** Optimal string alignment distance: insertions, deletions, substitutions, swaps. */
function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const row = rows[i] as number[];
      const previous = rows[i - 1] as number[];
      row[j] = Math.min(
        (previous[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (previous[j - 1] as number) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j] as number, ((rows[i - 2] as number[])[j - 2] as number) + 1);
      }
    }
  }
  return (rows[a.length] as number[])[b.length] as number;
}

function isNameList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string' && item.trim() !== '')
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
