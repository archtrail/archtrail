import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

/**
 * The published schemas are frozen at schemaVersion 1 (docs/guide/reference/manifest.md,
 * "Compatibility"). `fixtures/schema/*-v1.json` are copies taken when they were frozen;
 * the current schemas may only grow from them. Never edit the frozen copies to make this
 * test pass: a change it rejects needs schemaVersion 2.
 */
type Schema = Record<string, unknown>;

const read = (path: string): Schema =>
  JSON.parse(readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')) as Schema;

const SCHEMAS = [
  {
    name: 'architecture.json',
    frozen: read('./fixtures/schema/architecture-v1.json'),
    current: read('../schema/architecture.schema.json'),
  },
  {
    name: 'webhook events',
    frozen: read('./fixtures/schema/webhook-event-v1.json'),
    current: read('../../cli/schema/webhook-event.schema.json'),
  },
];

const isSchema = (value: unknown): value is Schema =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Values a frozen `enum` allowed that `current` (a schema without `$ref`) refuses. */
function refusedValues(values: unknown[], current: Schema): unknown[] {
  const validate = new Ajv2020({ strict: false }).compile(current);
  return values.filter((value) => !validate(value));
}

/**
 * Every way `current` breaks a reader written against `frozen`: a property, definition or
 * allowed value removed, a type or constant changed, a new required field, or
 * `additionalProperties: false` added.
 */
function breakingChanges(frozen: Schema, current: Schema, path = '#'): string[] {
  const problems: string[] = [];
  const at = (key: string) => `${path}/${key}`;

  for (const key of ['type', 'const', '$ref', 'format'] as const) {
    if (key in frozen && JSON.stringify(frozen[key]) !== JSON.stringify(current[key])) {
      problems.push(
        `${at(key)}: ${JSON.stringify(frozen[key])} became ${JSON.stringify(current[key])}`,
      );
    }
  }
  if (Array.isArray(frozen.enum)) {
    for (const value of refusedValues(frozen.enum, current)) {
      problems.push(`${path}: ${JSON.stringify(value)} is no longer allowed`);
    }
  }
  const required = new Set(Array.isArray(frozen.required) ? frozen.required : []);
  for (const field of Array.isArray(current.required) ? current.required : []) {
    if (!required.has(field)) problems.push(`${at('required')}: "${field}" is newly required`);
  }
  if (current.additionalProperties === false && frozen.additionalProperties !== false) {
    problems.push(`${at('additionalProperties')}: unknown fields are now refused`);
  }

  for (const map of ['properties', '$defs'] as const) {
    const before = frozen[map];
    if (!isSchema(before)) continue;
    const after = isSchema(current[map]) ? current[map] : {};
    for (const [name, schema] of Object.entries(before)) {
      const next = after[name];
      if (!isSchema(next)) problems.push(`${at(`${map}/${name}`)}: removed`);
      else if (isSchema(schema))
        problems.push(...breakingChanges(schema, next, at(`${map}/${name}`)));
    }
  }
  if (isSchema(frozen.items)) {
    problems.push(
      ...breakingChanges(frozen.items, isSchema(current.items) ? current.items : {}, at('items')),
    );
  }
  for (const list of ['anyOf', 'oneOf', 'allOf'] as const) {
    const before = frozen[list];
    if (!Array.isArray(before)) continue;
    const after = Array.isArray(current[list]) ? (current[list] as unknown[]) : [];
    if (after.length !== before.length) {
      problems.push(`${at(list)}: ${before.length} branches became ${after.length}`);
      continue;
    }
    before.forEach((schema, i) => {
      const next = after[i];
      if (isSchema(schema) && isSchema(next)) {
        problems.push(...breakingChanges(schema, next, at(`${list}/${i}`)));
      }
    });
  }
  return problems;
}

describe('frozen schemas (schemaVersion 1)', () => {
  it.each(SCHEMAS)('$name only grows from its frozen copy', ({ frozen, current }) => {
    expect(breakingChanges(frozen, current)).toEqual([]);
  });

  it.each(SCHEMAS)('$name is still schemaVersion 1', ({ current }) => {
    expect((current.properties as Schema).schemaVersion).toMatchObject({ const: 1 });
  });

  it('accepts formats, kinds and events a later version may add', () => {
    const ajv = new Ajv2020({ strict: false });
    type Properties = { properties: Record<string, Schema> };
    const [manifest, events] = SCHEMAS as unknown as [{ current: Schema }, { current: Schema }];
    const defs = manifest.current.$defs as Record<string, Properties>;
    const format = (defs.diagram as Properties).properties.format as Schema;
    const kind = (defs.element as Properties).properties.kind as Schema;
    const event = (events.current as Properties).properties.event as Schema;
    expect(ajv.validate(format, 'drawio')).toBe(true);
    expect(ajv.validate(kind, 'service')).toBe(true);
    expect(ajv.validate(event, 'architecture.reviewed')).toBe(true);
  });
});

describe('breakingChanges', () => {
  const frozen: Schema = {
    type: 'object',
    required: ['a'],
    properties: {
      a: { type: 'string' },
      b: { enum: ['x', 'y'] },
      c: { type: 'array', items: { type: 'number' } },
    },
  };

  it('allows new optional fields and new allowed values', () => {
    expect(
      breakingChanges(frozen, {
        type: 'object',
        required: ['a'],
        properties: {
          a: { type: 'string' },
          b: { enum: ['x', 'y', 'z'] },
          c: { type: 'array', items: { type: 'number' } },
          d: { type: 'boolean' },
        },
      }),
    ).toEqual([]);
  });

  it('reports removed fields, changed types, narrowed values and new required fields', () => {
    expect(
      breakingChanges(frozen, {
        type: 'object',
        required: ['a', 'c'],
        additionalProperties: false,
        properties: {
          a: { type: 'number' },
          b: { enum: ['x'] },
          c: { type: 'array', items: { type: 'string' } },
        },
      }),
    ).toEqual([
      '#/required: "c" is newly required',
      '#/additionalProperties: unknown fields are now refused',
      '#/properties/a/type: "string" became "number"',
      '#/properties/b: "y" is no longer allowed',
      '#/properties/c/items/type: "number" became "string"',
    ]);
    expect(breakingChanges(frozen, { type: 'object', required: ['a'], properties: {} })).toEqual([
      '#/properties/a: removed',
      '#/properties/b: removed',
      '#/properties/c: removed',
    ]);
  });
});
