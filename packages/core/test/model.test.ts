import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractModel } from '../src/index.js';
import { cleanLabel, ModelBuilder } from '../src/model.js';

/**
 * Every rule of docs/guide/reference/supported-syntax.md has a fixture: `<rule>.<ext>` holds the
 * diagram, `<rule>.json` the expected model. Run with `UPDATE_FIXTURES=1` to rewrite
 * the expected files, then review the diff.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures/model', import.meta.url));
const FORMATS = {
  mermaid: ['.mmd'],
  plantuml: ['.puml'],
  drawio: ['.drawio', '.svg'],
  structurizr: ['.dsl'],
  d2: ['.d2'],
} as const;
const update = process.env.UPDATE_FIXTURES === '1';

for (const [format, extensions] of Object.entries(FORMATS)) {
  const dir = join(FIXTURES, format);
  if (!existsSync(dir)) continue;
  const fixtures = readdirSync(dir).filter((file) =>
    (extensions as readonly string[]).includes(extname(file)),
  );

  describe(`${format} fixtures`, () => {
    it.each(fixtures)('%s', (file) => {
      const code = readFileSync(join(dir, file), 'utf8').replace(/\r\n?/g, '\n').trimEnd();
      const result = extractModel({ format: format as keyof typeof FORMATS, code, line: 1 });
      const expectedPath = join(dir, `${file.slice(0, -extname(file).length)}.json`);
      if (update || !existsSync(expectedPath)) {
        writeFileSync(expectedPath, `${JSON.stringify(result, null, 2)}\n`);
      }
      expect(result).toEqual(JSON.parse(readFileSync(expectedPath, 'utf8')));
    });
  });
}

describe('docs/guide/reference/supported-syntax.md', () => {
  const doc = readFileSync(
    fileURLToPath(new URL('../../../docs/guide/reference/supported-syntax.md', import.meta.url)),
    'utf8',
  );
  const linked = new Set(
    [
      ...doc.matchAll(
        /\]\(https:\/\/github\.com\/archtrail\/archtrail\/blob\/main\/packages\/core\/test\/fixtures\/model\/([\w/.-]+)\)/g,
      ),
    ].map((match) => match[1]),
  );
  const fixtures = Object.entries(FORMATS).flatMap(([format, extensions]) =>
    readdirSync(join(FIXTURES, format))
      .filter((file) => (extensions as readonly string[]).includes(extname(file)))
      .map((file) => `${format}/${file}`),
  );

  it('links every fixture', () => {
    expect(fixtures.filter((fixture) => !linked.has(fixture))).toEqual([]);
  });

  it('links only fixtures that exist', () => {
    expect([...linked].filter((link) => !fixtures.includes(link as string))).toEqual([]);
  });
});

describe('extractModel', () => {
  it('reports lines of the source file, not of the diagram code', () => {
    const result = extractModel({ format: 'mermaid', code: 'flowchart LR\n  a --> b', line: 10 });
    expect(result).toMatchObject({
      supported: true,
      model: { relations: [{ from: 'a', to: 'b', line: 11 }] },
    });
  });

  it('defaults to line 1', () => {
    const result = extractModel({ format: 'mermaid', code: 'flowchart LR\n  a --> b' });
    expect(result.supported && result.model.elements[0]).toMatchObject({ key: 'a', line: 2 });
  });

  it('reports PlantUML lines of the source file', () => {
    const result = extractModel({
      format: 'plantuml',
      code: '@startuml\nA -> B\n@enduml',
      line: 5,
    });
    expect(result).toMatchObject({
      supported: true,
      model: { relations: [{ from: 'a', to: 'b', line: 6 }] },
    });
  });
});

describe('ModelBuilder', () => {
  it('merges elements whose labels normalize to the same key', () => {
    const builder = new ModelBuilder();
    builder.declare('pay', { label: 'Payment Service', line: 1 });
    builder.declare('payments', { label: 'payment  service', kind: 'container', line: 2 });
    builder.relate('pay', 'payments', { label: 'self', line: 3 });
    expect(builder.build()).toEqual({
      elements: [
        {
          key: 'payment-service',
          label: 'Payment Service',
          alias: 'pay',
          kind: 'element',
          line: 1,
        },
      ],
      relations: [{ from: 'payment-service', to: 'payment-service', label: 'self', line: 3 }],
      skipped: [],
    });
  });

  it('uses the label of a later declaration and keeps the first parent', () => {
    const builder = new ModelBuilder();
    builder.declare('box', { label: 'Box', kind: 'boundary', line: 1 });
    builder.declare('other', { label: 'Other', kind: 'boundary', line: 1 });
    builder.relate('a', 'b', { line: 2 });
    builder.declare('a', { label: 'Alpha', parent: 'box', line: 3 });
    builder.declare('a', { parent: 'other', line: 4 });
    const { elements } = builder.build();
    expect(elements.find((element) => element.key === 'alpha')).toEqual({
      key: 'alpha',
      label: 'Alpha',
      alias: 'a',
      kind: 'element',
      parent: 'box',
      line: 2,
    });
  });

  it('ignores a parent that resolves to the element itself', () => {
    const builder = new ModelBuilder();
    builder.declare('x', { label: 'Same', line: 1 });
    builder.declare('y', { label: 'Same', parent: 'x', line: 2 });
    expect(builder.build().elements).toEqual([
      { key: 'same', label: 'Same', alias: 'x', kind: 'element', line: 1 },
    ]);
  });
});

describe('cleanLabel', () => {
  it.each([
    ['"Quoted"', 'Quoted'],
    ['"`Markdown`"', 'Markdown'],
    ['"`**Bold** and _italic_`"', 'Bold and italic'],
    ['Line<br>break', 'Line break'],
    ['Line\\nbreak', 'Line break'],
    ['<b>Bold</b>  text', 'Bold text'],
    ['  spaced  ', 'spaced'],
  ])('%s → %s', (raw, clean) => expect(cleanLabel(raw)).toBe(clean));
});
