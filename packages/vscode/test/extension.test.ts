import { describe, expect, it, vi } from 'vitest';
import { describe as describeModel, fileChanges } from '../src/changes.js';
import { diagramAt, diagramsOf, isDiagramFile } from '../src/diagrams.js';
import { type RunGit, readBaseFile } from '../src/git.js';
import { pageHtml } from '../src/page.js';
import { problemsOf } from '../src/problems.js';
import { checkServer, Renderers, SetupError } from '../src/render.js';

const SETTINGS = {
  plantumlJar: '',
  javaPath: 'java',
  krokiUrl: '',
  allowPublicServer: false,
  d2Path: 'd2',
  includeRoot: '.',
};

const MARKDOWN = [
  '# Notes',
  '',
  '```mermaid',
  'flowchart LR',
  '  a[API] --> b[DB]',
  '```',
  '',
  '```mermaid',
  'flowchart LR',
  '  c[Web] --> a[API]',
  '```',
].join('\n');

describe('diagrams', () => {
  it('knows diagram files', () => {
    expect(isDiagramFile('docs/a.puml')).toBe(true);
    expect(isDiagramFile('src/a.ts')).toBe(false);
  });

  it('finds the diagram the cursor is in', () => {
    const diagrams = diagramsOf('docs/notes.md', MARKDOWN);
    expect(diagrams).toHaveLength(2);
    expect(diagramAt(diagrams, 1)?.id).toBe(diagrams[0]?.id);
    expect(diagramAt(diagrams, 5)?.id).toBe(diagrams[0]?.id);
    expect(diagramAt(diagrams, 10)?.id).toBe(diagrams[1]?.id);
    expect(diagramAt([], 1)).toBeUndefined();
  });
});

describe('problemsOf', () => {
  it('lists what the model leaves out, on editor lines', () => {
    const problems = problemsOf(diagramsOf('a.mmd', 'flowchart LR\n  a --> b\n  a --> ???\n'));
    expect(problems).toEqual([
      expect.objectContaining({ line: 2, severity: 'warning', rule: 'model-skipped' }),
    ]);
  });

  it('is empty for a clean diagram', () => {
    expect(problemsOf(diagramsOf('a.mmd', 'flowchart LR\n  a --> b\n'))).toEqual([]);
  });
});

describe('fileChanges', () => {
  it('describes added, removed and changed elements and arrows, with marks', () => {
    const base = 'flowchart LR\n  a[API] --> b[DB]\n  a --> c[Cache]\n';
    const head = 'flowchart LR\n  a[API] --> b[Postgres]\n  a --> d[Queue]\n';
    const [change] = fileChanges('flow.mmd', base, head);
    expect(change?.status).toBe('modified');
    expect(change?.lines).toEqual(
      expect.arrayContaining([
        '+ Queue (element)',
        '− Cache (element)',
        '+ API → Queue',
        '− API → Cache',
      ]),
    );
    expect(change?.after?.marks.elements.some((mark) => mark.id === 'd')).toBe(true);
    expect(change?.before?.marks.elements.some((mark) => mark.id === 'c')).toBe(true);
  });

  it('shows a new file as added diagrams, with no base side', () => {
    const changes = fileChanges('docs/notes.md', undefined, MARKDOWN);
    expect(changes.map((change) => change.status)).toEqual(['added', 'added']);
    expect(changes[0]?.before).toBeUndefined();
    expect(changes[0]?.after?.code).toContain('flowchart');
  });

  it('is empty when nothing changed', () => {
    expect(fileChanges('flow.mmd', 'flowchart LR\n a-->b\n', 'flowchart LR\n a-->b\n')).toEqual([]);
  });

  it('describes changed arrows and missing fields', () => {
    const lines = describeModel({
      elements: { added: [], removed: [], changed: [] },
      relations: {
        added: [],
        removed: [],
        changed: [
          {
            relation: { from: 'a', to: 'b', fromLabel: 'A', toLabel: 'B', label: 'calls' },
            changes: [{ field: 'technology', after: 'gRPC' }],
          },
        ],
      },
    });
    expect(lines).toEqual(['~ A → B: calls: technology (none) → "gRPC"']);
  });
});

describe('Renderers', () => {
  it('leaves Mermaid to the panel and draws draw.io itself', async () => {
    const renderers = new Renderers(SETTINGS);
    expect(await renderers.draw('mermaid', 'flowchart LR')).toEqual({ mermaid: 'flowchart LR' });
    const drawio = await renderers.draw('drawio', '<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect('svg' in drawio && drawio.svg).toContain('<svg');
  });

  it('asks for a PlantUML renderer when none is set', async () => {
    const renderers = new Renderers(SETTINGS);
    await expect(renderers.draw('plantuml', '@startuml\n@enduml')).rejects.toThrow(SetupError);
    await expect(renderers.draw('structurizr', 'workspace {}')).rejects.toThrow(/plantumlJar/);
  });

  it('draws PlantUML and D2 through the Kroki server, once per format', async () => {
    const fetchImpl = vi.fn(async () => new Response('<svg/>', { status: 200 }));
    const renderers = new Renderers(
      { ...SETTINGS, krokiUrl: 'http://localhost:8000' },
      fetchImpl as unknown as typeof fetch,
    );
    expect(await renderers.draw('plantuml', '@startuml\n@enduml')).toEqual({ svg: '<svg/>' });
    expect(await renderers.draw('d2', 'a -> b')).toEqual({ svg: '<svg/>' });
    expect(await renderers.draw('plantuml', '@startuml\n@enduml')).toEqual({ svg: '<svg/>' });
    const urls = fetchImpl.mock.calls.map((call) => String((call as unknown[])[0]));
    expect(urls).toEqual([
      'http://localhost:8000/plantuml/svg',
      'http://localhost:8000/d2/svg',
      'http://localhost:8000/plantuml/svg',
    ]);
  });

  it('uses the jar when one is set, and d2 without Kroki', async () => {
    const renderers = new Renderers({
      ...SETTINGS,
      plantumlJar: 'missing.jar',
      d2Path: 'no-such-d2',
    });
    await expect(renderers.draw('d2', 'a -> b')).rejects.toThrow(/archtrail.d2Path/);
    await expect(renderers.draw('plantuml', '@startuml\n@enduml')).rejects.toThrow();
  });
});

describe('checkServer', () => {
  it('refuses public servers unless allowed', () => {
    expect(() => checkServer('https://kroki.io', false)).toThrow(/would receive/);
    expect(() => checkServer('https://www.plantuml.com', false)).toThrow(SetupError);
    expect(() => checkServer('https://kroki.io', true)).not.toThrow();
    expect(() => checkServer('http://kroki.internal:8000', false)).not.toThrow();
  });

  it('refuses what is not a URL', () => {
    expect(() => checkServer('localhost', false)).toThrow(/not a URL/);
  });
});

describe('readBaseFile', () => {
  const repo = (answers: Record<string, string | Error>): RunGit =>
    vi.fn(async (_cwd: string, args: string[]) => {
      const key = args[0] === 'show' ? 'show' : (args[0] ?? '');
      const answer = answers[key];
      if (answer === undefined || answer instanceof Error) throw answer ?? new Error('no');
      return answer;
    });

  it('reads the file at the merge base with the default branch of origin', async () => {
    const git = repo({
      'rev-parse': '/repo\n',
      'symbolic-ref': 'origin/main\n',
      'merge-base': '3f2a1c9e0000\n',
      show: 'flowchart LR\n',
    });
    const file = await readBaseFile('/repo/docs/flow.mmd', '', git);
    expect(file).toEqual({ base: 'origin/main (3f2a1c9)', text: 'flowchart LR\n' });
    expect(git).toHaveBeenCalledWith(expect.any(String), ['show', '3f2a1c9e0000:docs/flow.mmd']);
  });

  it('falls back to main, and to no text for a new file', async () => {
    const git = repo({ 'rev-parse': '/repo\n', 'merge-base': 'abcdef12\n' });
    expect(await readBaseFile('/repo/a.puml', '', git)).toEqual({
      base: 'main (abcdef1)',
      text: undefined,
    });
  });

  it('uses the configured base, and says when it does not exist', async () => {
    const git = repo({ 'rev-parse': '/repo\n', 'merge-base': new Error('bad') });
    await expect(readBaseFile('/repo/a.puml', 'develop', git)).rejects.toThrow(
      /Cannot compare with "develop"/,
    );
  });
});

describe('pageHtml', () => {
  it('lets only its own scripts run', () => {
    const html = pageHtml(
      { cspSource: 'vscode-resource:', script: 's.js', mermaid: 'm.js', style: 'p.css' },
      'abc123',
    );
    expect(html).toContain("script-src 'nonce-abc123'");
    expect(html).toContain('<script nonce="abc123" src="s.js">');
    expect(html).toContain('<script nonce="abc123" src="m.js">');
    expect(html).not.toContain('unsafe-eval');
  });
});
