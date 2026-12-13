import { describe, expect, it } from 'vitest';
import { EMPTY_IDENTITY } from '../src/identity.js';
import { type DiagramSource, validateDiagrams } from '../src/index.js';

let n = 0;
const diagram = (overrides: Partial<DiagramSource>): DiagramSource => {
  n += 1;
  return {
    id: `d${n}`,
    title: `Diagram ${n}`,
    format: 'mermaid',
    path: `d${n}.mmd`,
    category: 'general',
    code: 'flowchart TD\n  A-->B',
    ...overrides,
  };
};

const rules = (...diagrams: DiagramSource[]) =>
  validateDiagrams(diagrams).map((issue) => `${issue.severity}:${issue.rule}`);

describe('validateDiagrams', () => {
  it('accepts valid diagrams', () => {
    expect(
      rules(
        diagram({}),
        diagram({ code: '---\ntitle: X\n---\n%% note\nsequenceDiagram\n  A->>B: hi' }),
        diagram({ code: '%%{init: {"theme": "dark"}}%%\ngraph LR\n  A-->B' }),
        diagram({ format: 'plantuml', code: '@startuml\nA -> B\n@enduml' }),
        diagram({
          format: 'plantuml',
          code: '@startuml\nA->B\n@enduml\n@startmindmap\n* a\n@endmindmap',
        }),
      ),
    ).toEqual([]);
  });

  it('reports empty diagrams', () => {
    expect(rules(diagram({ code: '  ' }))).toEqual(['error:empty']);
    expect(rules(diagram({ code: '---\ntitle: X\n---\n%% only a comment' }))).toEqual([
      'error:empty',
    ]);
  });

  it('reports unbalanced PlantUML markers', () => {
    const puml = (code: string) => diagram({ format: 'plantuml', code });
    expect(rules(puml('@startuml\nA -> B'))).toEqual(['error:plantuml-markers']);
    expect(rules(puml('A -> B\n@enduml'))).toEqual(['error:plantuml-markers']);
    expect(rules(puml('@startuml\n@startuml\n@enduml'))).toEqual(['error:plantuml-markers']);
    expect(rules(puml('@startuml\n@endmindmap'))).toEqual(['error:plantuml-markers']);
    expect(rules(puml('A -> B'))).toEqual(['warning:plantuml-markers']);
  });

  it('warns about unknown Mermaid diagram types', () => {
    const [issue] = validateDiagrams([diagram({ code: 'flowchat TD\n  A-->B' })]);
    expect(issue?.severity).toBe('warning');
    expect(issue?.message).toContain('"flowchat"');
  });

  it('warns about titles used by more than one diagram, ignoring case', () => {
    const issues = validateDiagrams([
      diagram({ title: 'Checkout', path: 'a.mmd' }),
      diagram({ title: 'checkout ', path: 'b.mmd' }),
      diagram({ title: 'Refund', path: 'c.mmd' }),
    ]);
    expect(issues.map((issue) => [issue.path, issue.rule])).toEqual([
      ['a.mmd', 'duplicate-title'],
      ['b.mmd', 'duplicate-title'],
    ]);
    expect(issues[0]?.message).toContain('also used by b.mmd');
  });

  it('does not warn about titles taken from the file name, only about titles written', () => {
    const issues = validateDiagrams([
      diagram({ title: 'architecture', path: 'web/architecture.drawio' }),
      diagram({ title: 'Architecture', path: 'api/architecture.drawio' }),
      diagram({ title: 'overview (2)', path: 'api/overview.md' }),
      diagram({ title: 'overview (2)', path: 'web/overview.md' }),
      diagram({ title: 'Architecture', path: 'docs/system.mmd' }),
      diagram({
        title: '[Container] Shop',
        path: 'a.dsl',
        format: 'structurizr',
        code: 'workspace {\n}',
      }),
      diagram({
        title: '[Container] Shop',
        path: 'b.dsl',
        format: 'structurizr',
        code: 'workspace {\n}',
      }),
    ]);
    expect(issues.map((issue) => [issue.path, issue.rule])).toEqual([
      ['docs/system.mmd', 'duplicate-title'],
    ]);
  });

  it('notes, without warning, draw.io arrows with an end on no labelled shape', () => {
    const cell = (attrs: string, geometry = '<mxGeometry as="geometry"/>') =>
      `<mxCell ${attrs}>${geometry}</mxCell>`;
    const code = [
      '<mxfile><diagram name="P"><mxGraphModel><root>',
      '<mxCell id="0"/><mxCell id="1" parent="0"/>',
      cell(
        'id="a" value="API" vertex="1" parent="1"',
        '<mxGeometry x="0" y="0" width="80" height="40" as="geometry"/>',
      ),
      cell(
        'id="e" edge="1" parent="1" source="a"',
        '<mxGeometry as="geometry"><mxPoint x="400" y="400" as="targetPoint"/></mxGeometry>',
      ),
      '</root></mxGraphModel></diagram></mxfile>',
    ].join('\n');
    expect(rules(diagram({ format: 'drawio', path: 'a.drawio', code }))).toEqual([
      'info:model-skipped',
    ]);
  });

  it('reports statements left out of the model, at their line', () => {
    const issues = validateDiagrams([
      diagram({ path: 'a.md', line: 10, code: 'flowchart LR\n  a --> b\n  a --> ???' }),
    ]);
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        rule: 'model-skipped',
        path: 'a.md',
        line: 12,
        message: expect.stringContaining('Not part of the model: "a --> ???".'),
      }),
    ]);
  });

  it('notes diagrams outside the syntax subset', () => {
    const issues = validateDiagrams([diagram({ code: 'gantt\n  title Plan' })]);
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'info',
        rule: 'model-unsupported',
        message:
          'No model: Mermaid "gantt" diagrams are outside the supported syntax subset (flowchart, sequenceDiagram, architecture-beta). The diagram still renders.',
      }),
    ]);
  });

  it('reads the type after a %%{init}%% directive that spans lines', () => {
    const code = [
      "%%{init: {'theme': 'dark', 'themeVariables': {",
      "  'lineColor': '#94a3b8'",
      '}}}%%',
      'flowchart LR',
      '  A --> B',
    ].join('\n');
    expect(rules(diagram({ code }))).toEqual([]);
  });

  it('reports no model issues for a diagram that already has a structural problem', () => {
    expect(rules(diagram({ code: 'flowchat TD\n  A-->B' }))).toEqual(['warning:mermaid-type']);
    expect(rules(diagram({ format: 'plantuml', code: '@startuml\nthis is not valid' }))).toEqual([
      'error:plantuml-markers',
    ]);
  });

  it('reports element names that look like typos across diagrams', () => {
    const issues = validateDiagrams([
      diagram({ path: 'a.mmd', code: 'flowchart LR\n  pay[Payment Service]' }),
      diagram({ path: 'b.mmd', code: 'flowchart LR\n  pay[Payment Servce]' }),
    ]);
    expect(issues).toEqual([
      expect.objectContaining({ rule: 'similar-elements', path: 'b.mmd', line: 2 }),
    ]);
  });

  it('applies synonyms and distinct names from the identity', () => {
    const identity = {
      ...EMPTY_IDENTITY,
      distinct: new Set(['payment-servce payment-service']),
    };
    const issues = validateDiagrams(
      [
        diagram({ code: 'flowchart LR\n  pay[Payment Service]' }),
        diagram({ code: 'flowchart LR\n  pay[Payment Servce]' }),
      ],
      { identity },
    );
    expect(issues).toEqual([]);
  });
});
