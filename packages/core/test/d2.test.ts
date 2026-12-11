import { describe, expect, it } from 'vitest';
import { extractModel, isDiagramFile, parseDiagramFile, validateDiagrams } from '../src/index.js';

function modelOf(code: string) {
  const result = extractModel({ format: 'd2', code });
  if (!result.supported) throw new Error(result.reason);
  return result.model;
}

describe('D2 files', () => {
  it('are .d2 files and d2 blocks in Markdown', () => {
    expect(isDiagramFile('docs/system.d2')).toBe(true);
    expect(isDiagramFile('docs/SYSTEM.D2')).toBe(true);
    const diagrams = parseDiagramFile(
      'arch/flows.md',
      '# Flows\n\n## Checkout\n\n```d2\nweb -> api\n```\n',
    );
    expect(diagrams).toMatchObject([
      { id: 'arch-flows-md', title: 'Checkout', format: 'd2', code: 'web -> api', line: 6 },
    ]);
  });

  it('are titled with the file name', () => {
    expect(parseDiagramFile('arch/payments.d2', 'a -> b')[0]).toMatchObject({
      id: 'arch-payments-d2',
      title: 'payments',
      format: 'd2',
    });
  });

  it('validate without errors, with skipped statements as warnings', () => {
    const issues = validateDiagrams(parseDiagramFile('a.d2', '...@shared.d2\na -> b'));
    expect(issues).toMatchObject([{ severity: 'warning', rule: 'model-skipped', line: 1 }]);
  });
});

describe('D2 model', () => {
  it('reads several statements on one line, separated by semicolons', () => {
    const model = modelOf('a: Alpha; b: Beta; a -> b: calls');
    expect(model.elements.map((e) => e.label)).toEqual(['Alpha', 'Beta']);
    expect(model.relations).toMatchObject([{ from: 'alpha', to: 'beta', label: 'calls' }]);
  });

  it('reads quoted keys with dots and spaces, and labels with a #', () => {
    const model = modelOf('"api.v2": "API #2"\n"my service" -> "api.v2"');
    expect(model.elements.map((e) => [e.label, e.alias])).toEqual([
      ['API #2', '"api.v2"'],
      ['my service', undefined],
    ]);
    expect(model.relations).toMatchObject([{ from: 'my-service', to: 'api-2' }]);
  });

  it('keeps comments out of labels', () => {
    const model = modelOf('a: Alpha # the first\nb # second');
    expect(model.elements.map((e) => e.label)).toEqual(['Alpha', 'b']);
  });

  it('reports lines of the file, past block strings and block comments', () => {
    const code = 'a: |md\n  # A\n  text\n|\n"""\ncomment\n"""\nb -> a';
    const model = modelOf(code);
    expect(model.relations).toMatchObject([{ from: 'b', to: 'a', line: 8 }]);
    expect(model.elements.find((e) => e.key === 'a')).toMatchObject({ label: 'A' });
  });

  it('uses `_` for the parent inside a container', () => {
    const model = modelOf('outer: {\n  inner: {\n    x -> _._.y\n  }\n}');
    expect(model.relations).toMatchObject([{ from: 'x', to: 'y' }]);
    expect(model.elements.find((e) => e.key === 'x')).toMatchObject({ parent: 'inner' });
  });

  it('does not mistake a dashed name for an arrow', () => {
    const model = modelOf('api-gateway -> auth-service');
    expect(model.relations).toMatchObject([{ from: 'api-gateway', to: 'auth-service' }]);
  });
});
