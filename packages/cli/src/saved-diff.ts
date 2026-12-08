import type {
  ArchitectureDiff,
  DiagramDiff,
  DiffElement,
  DiffRelation,
  ElementChange,
  ElementKind,
  FieldChange,
  ModelDiff,
  RelationChange,
} from '@archtrail/core';
import { isTicketKey } from '@archtrail/core';
import type { DiagramImages } from './diff-images.js';
import { UsageError } from './io.js';
import type { StrictViolation } from './strict.js';

/** A diff saved with `archtrail diff --format json`, read back. */
export interface SavedDiff extends Omit<ArchitectureDiff, 'diagrams'> {
  /** The range as it was written: `main...HEAD`. */
  range: string;
  base: string;
  head: string | null;
  diagrams: (DiagramDiff & { images?: DiagramImages })[];
  /** Issue keys found in the commit messages of the range. */
  tickets?: string[];
  /** What `--strict` found. */
  strict?: StrictViolation[];
}

const KINDS: readonly ElementKind[] = [
  'person',
  'system',
  'container',
  'component',
  'database',
  'queue',
  'node',
  'boundary',
  'element',
];
const STATUSES = ['added', 'removed', 'modified'] as const;
const FORMATS = ['mermaid', 'plantuml', 'drawio', 'structurizr', 'd2'] as const;
const ELEMENT_FIELDS = ['label', 'kind', 'technology', 'description', 'parent'] as const;
const RELATION_FIELDS = ['label', 'technology'] as const;
/** `<id>.before.svg` or `<id>.after.svg`, as `--images` writes them. */
const IMAGE_FILE = /^[\w.-]{1,200}\.(before|after)\.svg$/;
const MAX_TEXT = 1000;
const MAX_ITEMS = 10_000;
const MAX_TICKETS = 200;

/**
 * Reads a diff saved as JSON, keeping only the fields archtrail writes and checking each
 * one. The file may come from an untrusted place (an artifact of a pull request from a
 * fork), so anything unexpected is an error, never passed through.
 */
export function parseSavedDiff(source: string, name: string): SavedDiff {
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch (error) {
    throw new UsageError(`${name} is not JSON: ${(error as Error).message}`);
  }
  const fail = (path: string, problem: string): never => {
    throw new UsageError(`${name} is not a saved archtrail diff: ${path} ${problem}`);
  };
  const root = object(data, '(root)', fail);

  const diagrams = list(root.diagrams, 'diagrams', fail).map((value, i) => {
    const path = `diagrams[${i}]`;
    const d = object(value, path, fail);
    const status = oneOf(d.status, STATUSES, `${path}.status`, fail);
    const diagram: SavedDiff['diagrams'][number] = {
      id: text(d.id, `${path}.id`, fail),
      status,
      title: text(d.title, `${path}.title`, fail),
      path: text(d.path, `${path}.path`, fail),
      format: oneOf(d.format, FORMATS, `${path}.format`, fail),
    };
    const previousTitle = optionalText(d.previousTitle, `${path}.previousTitle`, fail);
    if (previousTitle !== undefined) diagram.previousTitle = previousTitle;
    if (d.model !== undefined) diagram.model = modelDiff(d.model, `${path}.model`, fail);
    const unsupported = optionalText(d.unsupported, `${path}.unsupported`, fail);
    if (unsupported !== undefined) diagram.unsupported = unsupported;
    if (d.agents !== undefined) {
      const agents = list(d.agents, `${path}.agents`, fail).map((value, j) =>
        text(value, `${path}.agents[${j}]`, fail),
      );
      if (agents.length > 20) fail(`${path}.agents`, 'has more than 20 names');
      diagram.agents = agents;
    }
    if (d.images !== undefined) {
      const images = object(d.images, `${path}.images`, fail);
      diagram.images = {};
      for (const side of ['before', 'after'] as const) {
        const file = optionalText(images[side], `${path}.images.${side}`, fail);
        if (file === undefined) continue;
        if (!IMAGE_FILE.test(file) || !file.endsWith(`.${side}.svg`)) {
          fail(`${path}.images.${side}`, 'is not an image file name');
        }
        diagram.images[side] = file;
      }
    }
    return diagram;
  });

  const elements = object(root.elements, 'elements', fail);
  const relations = object(root.relations, 'relations', fail);
  const head = root.head === null ? null : text(root.head, 'head', fail);
  let tickets: string[] | undefined;
  if (root.tickets !== undefined) {
    tickets = list(root.tickets, 'tickets', fail).map((value, i) => {
      if (typeof value !== 'string' || !isTicketKey(value))
        fail(`tickets[${i}]`, 'is not an issue key');
      return value as string;
    });
    if (tickets.length > MAX_TICKETS) fail('tickets', `has more than ${MAX_TICKETS} keys`);
  }
  let strict: StrictViolation[] | undefined;
  if (root.strict !== undefined) {
    strict = list(root.strict, 'strict', fail).map((value, i) => {
      const v = object(value, `strict[${i}]`, fail);
      const texts = (x: unknown, p: string) =>
        list(x, p, fail).map((item, j) => text(item, `${p}[${j}]`, fail));
      return {
        files: texts(v.files, `strict[${i}].files`),
        diagrams: texts(v.diagrams, `strict[${i}].diagrams`),
      };
    });
  }
  return {
    range: text(root.range, 'range', fail),
    base: text(root.base, 'base', fail),
    head,
    diagrams,
    ...(tickets && { tickets }),
    ...(strict && { strict }),
    elements: {
      added: list(elements.added, 'elements.added', fail).map((e, i) =>
        element(e, `elements.added[${i}]`, fail),
      ),
      removed: list(elements.removed, 'elements.removed', fail).map((e, i) =>
        element(e, `elements.removed[${i}]`, fail),
      ),
    },
    relations: {
      added: list(relations.added, 'relations.added', fail).map((r, i) =>
        relation(r, `relations.added[${i}]`, fail),
      ),
      removed: list(relations.removed, 'relations.removed', fail).map((r, i) =>
        relation(r, `relations.removed[${i}]`, fail),
      ),
    },
  };
}

type Fail = (path: string, problem: string) => never;

function modelDiff(value: unknown, path: string, fail: Fail): ModelDiff {
  const m = object(value, path, fail);
  const e = object(m.elements, `${path}.elements`, fail);
  const r = object(m.relations, `${path}.relations`, fail);
  const elements = (v: unknown, p: string) =>
    list(v, p, fail).map((x, i) => element(x, `${p}[${i}]`, fail));
  const relations = (v: unknown, p: string) =>
    list(v, p, fail).map((x, i) => relation(x, `${p}[${i}]`, fail));
  return {
    elements: {
      added: elements(e.added, `${path}.elements.added`),
      removed: elements(e.removed, `${path}.elements.removed`),
      changed: list(e.changed, `${path}.elements.changed`, fail).map((x, i): ElementChange => {
        const p = `${path}.elements.changed[${i}]`;
        const c = object(x, p, fail);
        return {
          element: element(c.element, `${p}.element`, fail),
          changes: changes(c.changes, ELEMENT_FIELDS, `${p}.changes`, fail),
        };
      }),
    },
    relations: {
      added: relations(r.added, `${path}.relations.added`),
      removed: relations(r.removed, `${path}.relations.removed`),
      changed: list(r.changed, `${path}.relations.changed`, fail).map((x, i): RelationChange => {
        const p = `${path}.relations.changed[${i}]`;
        const c = object(x, p, fail);
        return {
          relation: relation(c.relation, `${p}.relation`, fail),
          changes: changes(c.changes, RELATION_FIELDS, `${p}.changes`, fail),
        };
      }),
    },
  };
}

function element(value: unknown, path: string, fail: Fail): DiffElement {
  const e = object(value, path, fail);
  const result: DiffElement = {
    key: text(e.key, `${path}.key`, fail),
    label: text(e.label, `${path}.label`, fail),
    kind: oneOf(e.kind, KINDS, `${path}.kind`, fail),
  };
  for (const field of ['technology', 'description', 'parent'] as const) {
    const v = optionalText(e[field], `${path}.${field}`, fail);
    if (v !== undefined) result[field] = v;
  }
  return result;
}

function relation(value: unknown, path: string, fail: Fail): DiffRelation {
  const r = object(value, path, fail);
  const result: DiffRelation = {
    from: text(r.from, `${path}.from`, fail),
    to: text(r.to, `${path}.to`, fail),
    fromLabel: text(r.fromLabel, `${path}.fromLabel`, fail),
    toLabel: text(r.toLabel, `${path}.toLabel`, fail),
  };
  for (const field of ['label', 'technology'] as const) {
    const v = optionalText(r[field], `${path}.${field}`, fail);
    if (v !== undefined) result[field] = v;
  }
  return result;
}

function changes<F extends string>(
  value: unknown,
  fields: readonly F[],
  path: string,
  fail: Fail,
): FieldChange<F>[] {
  return list(value, path, fail).map((x, i) => {
    const p = `${path}[${i}]`;
    const c = object(x, p, fail);
    const change: FieldChange<F> = { field: oneOf(c.field, fields, `${p}.field`, fail) };
    const before = optionalText(c.before, `${p}.before`, fail);
    const after = optionalText(c.after, `${p}.after`, fail);
    if (before !== undefined) change.before = before;
    if (after !== undefined) change.after = after;
    return change;
  });
}

function object(value: unknown, path: string, fail: Fail): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail(path, 'must be an object');
  }
  return value as Record<string, unknown>;
}

function list(value: unknown, path: string, fail: Fail): unknown[] {
  if (!Array.isArray(value)) return fail(path, 'must be a list');
  if (value.length > MAX_ITEMS) return fail(path, `has more than ${MAX_ITEMS} entries`);
  return value;
}

function text(value: unknown, path: string, fail: Fail): string {
  if (typeof value !== 'string') return fail(path, 'must be a string');
  if (value.length > MAX_TEXT) return fail(path, `is longer than ${MAX_TEXT} characters`);
  return value;
}

function optionalText(value: unknown, path: string, fail: Fail): string | undefined {
  return value === undefined ? undefined : text(value, path, fail);
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string,
  fail: Fail,
): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    return fail(path, `must be one of ${allowed.join(', ')}`);
  }
  return value as T;
}
