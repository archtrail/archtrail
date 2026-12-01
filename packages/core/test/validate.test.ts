import { describe, expect, it } from 'vitest';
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
});
