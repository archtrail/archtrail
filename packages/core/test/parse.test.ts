import { describe, expect, it } from 'vitest';
import { isDiagramFile, parseDiagramFile, toId } from '../src/index.js';

describe('isDiagramFile', () => {
  it.each(['a.mmd', 'a.mermaid', 'a.puml', 'a.plantuml', 'a.pu', 'a.md', 'A.PUML', 'x\\y.md'])(
    'accepts %s',
    (path) => expect(isDiagramFile(path)).toBe(true),
  );

  it.each(['a.txt', 'a.svg', 'puml', 'a.iuml', 'constructor', '.md.bak'])('rejects %s', (path) =>
    expect(isDiagramFile(path)).toBe(false),
  );
});

describe('toId', () => {
  it('lowercases, strips diacritics and collapses separators', () => {
    expect(toId('Plăți/Fluxul Principal  (v2)')).toBe('plati-fluxul-principal-v2');
  });

  it('never returns an empty id', () => {
    expect(toId('***')).toBe('diagram');
  });
});

describe('parseDiagramFile: standalone files', () => {
  it('reads a Mermaid file with a %% title comment', () => {
    const [diagram] = parseDiagramFile(
      'flows/login.mmd',
      '%% title: Login Flow\nflowchart TD\n  A-->B\n',
    );
    expect(diagram).toEqual({
      id: 'flows-login-mmd',
      title: 'Login Flow',
      format: 'mermaid',
      path: 'flows/login.mmd',
      category: 'flows',
      code: '%% title: Login Flow\nflowchart TD\n  A-->B',
      line: 1,
    });
  });

  it('records the line where the code starts, after leading blank lines', () => {
    const [diagram] = parseDiagramFile('a.puml', '\n  \n@startuml\nA -> B\n@enduml\n');
    expect(diagram?.line).toBe(3);
  });

  it('prefers the Mermaid frontmatter title', () => {
    const code = '---\ntitle: "Checkout"\n---\nsequenceDiagram\n  A->>B: hi';
    expect(parseDiagramFile('checkout.mermaid', code)[0]?.title).toBe('Checkout');
  });

  it('reads the title statement of diagram types that support it', () => {
    const code = 'gantt\n  title Release Plan\n  section A\n  Task :a1, 2026-01-01, 3d';
    expect(parseDiagramFile('plan.mmd', code)[0]?.title).toBe('Release Plan');
  });

  it('does not treat a flowchart node named "title" as a title', () => {
    expect(parseDiagramFile('graph.mmd', 'flowchart TD\ntitle --> B')[0]?.title).toBe('graph');
  });

  it('reads the PlantUML title statement', () => {
    const code = '@startuml\ntitle "Payments Context"\nA -> B\n@enduml';
    expect(parseDiagramFile('ctx.puml', code)[0]).toMatchObject({
      title: 'Payments Context',
      format: 'plantuml',
      category: 'general',
    });
  });

  it('falls back to the @startuml name, then to the file name', () => {
    expect(parseDiagramFile('a.puml', '@startuml Deploy View\nA -> B\n@enduml')[0]?.title).toBe(
      'Deploy View',
    );
    expect(parseDiagramFile('b.pu', '@startuml(id=x)\nA -> B\n@enduml')[0]?.title).toBe('b');
  });

  it('normalises Windows paths and line endings', () => {
    const [diagram] = parseDiagramFile(
      'svc\\auth\\token.puml',
      '@startuml\r\nA -> B\r\n@enduml\r\n',
    );
    expect(diagram).toMatchObject({
      id: 'svc-auth-token-puml',
      path: 'svc/auth/token.puml',
      category: 'svc',
      code: '@startuml\nA -> B\n@enduml',
    });
  });

  it('ignores unsupported files', () => {
    expect(parseDiagramFile('notes.txt', 'flowchart TD')).toEqual([]);
  });
});

describe('parseDiagramFile: Markdown', () => {
  const doc = [
    '# Payments',
    '',
    'Intro text.',
    '',
    '## Happy path',
    '',
    '```mermaid',
    'sequenceDiagram',
    '  A->>B: pay',
    '```',
    '',
    '## Deployment',
    '',
    '```plantuml',
    '@startuml',
    'node A',
    '@enduml',
    '```',
    '',
    '```js',
    'console.log("not a diagram")',
    '```',
  ].join('\n');

  it('extracts every diagram block with the nearest heading as title', () => {
    const diagrams = parseDiagramFile('payments/README.md', doc);
    expect(diagrams.map(({ id, title, format }) => ({ id, title, format }))).toEqual([
      { id: 'payments-readme-md', title: 'Happy path', format: 'mermaid' },
      { id: 'payments-readme-md-2', title: 'Deployment', format: 'plantuml' },
    ]);
    expect(diagrams[0]?.code).toBe('sequenceDiagram\n  A->>B: pay');
  });

  it('records the line inside the fence where each diagram starts', () => {
    expect(parseDiagramFile('payments/README.md', doc).map((d) => d.line)).toEqual([8, 15]);
    // Front matter keeps its lines, and blank lines at the top of a block are skipped.
    const md = '---\nowner: a\n---\n# T\n```mermaid\n\nflowchart TD\n```';
    expect(parseDiagramFile('x.md', md)[0]?.line).toBe(7);
  });

  it('numbers blocks that share a heading', () => {
    const md = '## Flow\n```mermaid\nflowchart TD\n```\n```mermaid\nflowchart LR\n```';
    expect(parseDiagramFile('x.md', md).map((d) => d.title)).toEqual(['Flow', 'Flow (2)']);
  });

  it('uses the diagram title, then the numbered file name, when there is no heading', () => {
    const md = '```puml\n@startuml\ntitle Inner\n@enduml\n```\n\n~~~mermaid\nflowchart TD\n~~~';
    expect(parseDiagramFile('docs.md', md).map((d) => d.title)).toEqual(['Inner', 'docs (2)']);
  });

  it('ignores diagram fences nested inside a longer fence', () => {
    const md = '````markdown\n```mermaid\nflowchart TD\n```\n````';
    expect(parseDiagramFile('howto.md', md)).toEqual([]);
  });

  it('ignores headings inside code blocks', () => {
    const md = '## Real\n```text\n## Fake\n```\n```mermaid\nflowchart TD\n```';
    expect(parseDiagramFile('x.md', md)[0]?.title).toBe('Real');
  });

  it('returns nothing for Markdown without diagrams', () => {
    expect(parseDiagramFile('README.md', '# Hello\n\nNo diagrams here.')).toEqual([]);
  });
});
