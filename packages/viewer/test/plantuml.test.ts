import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  encodePlantUml,
  javaPlantUmlRenderer,
  krokiRenderer,
  serverPlantUmlRenderer,
} from '../src/index.js';
import { plantumlFailure } from '../src/plantuml.js';

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';

function decodePlantUml(encoded: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i += 4) {
    const [c1, c2, c3, c4] = [...encoded.slice(i, i + 4)].map((c) => ALPHABET.indexOf(c));
    const n = ((c1 ?? 0) << 18) | ((c2 ?? 0) << 12) | ((c3 ?? 0) << 6) | (c4 ?? 0);
    bytes.push((n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
  }
  // Trailing padding bytes are ignored by inflate once the stream ends.
  return inflateRawSync(Buffer.from(bytes), { finishFlush: 2 }).toString('utf8');
}

describe('encodePlantUml', () => {
  it('round-trips through the PlantUML URL alphabet', () => {
    const code = '@startuml\nAlice -> Bob: héllo ✓\n@enduml';
    const encoded = encodePlantUml(code);
    expect(encoded).toMatch(/^[0-9A-Za-z_-]+$/);
    expect(decodePlantUml(encoded)).toBe(code);
  });
});

describe('plantumlFailure', () => {
  it('words a syntax error in one line, counting lines from 1', () => {
    const details = 'ERROR\n2\nSyntax Error? (Assumed diagram type: sequence)';
    expect(plantumlFailure('exit code 200', details)).toBe(
      'PlantUML syntax error on line 3: Syntax Error? (Assumed diagram type: sequence)',
    );
    const noisy = `Picked up JAVA_TOOL_OPTIONS: -Xmx1g\n${details}`;
    expect(plantumlFailure('exit code 200', noisy)).toBe(
      'PlantUML syntax error on line 3: Syntax Error? (Assumed diagram type: sequence)',
    );
    expect(plantumlFailure('exit code 1', 'Error: Unable to access jarfile')).toBe(
      'PlantUML failed (exit code 1): Error: Unable to access jarfile',
    );
  });
});

describe('serverPlantUmlRenderer', () => {
  it('requests the SVG endpoint with the encoded diagram', async () => {
    const urls: string[] = [];
    const renderer = serverPlantUmlRenderer({
      serverUrl: 'http://plantuml.local:8080/',
      fetch: async (url) => {
        urls.push(String(url));
        return new Response('<svg/>', { status: 200 });
      },
    });

    await expect(renderer.render('A -> B')).resolves.toBe('<svg/>');
    expect(urls).toEqual([`http://plantuml.local:8080/svg/${encodePlantUml('A -> B')}`]);
  });

  it('rejects on HTTP errors', async () => {
    const renderer = serverPlantUmlRenderer({
      serverUrl: 'http://plantuml.local',
      fetch: async () => new Response('<svg>syntax error</svg>', { status: 400 }),
    });
    await expect(renderer.render('nope')).rejects.toThrow('HTTP 400');
  });
});

describe('krokiRenderer', () => {
  it('posts the diagram to the PlantUML SVG endpoint', async () => {
    const requests: { url: string; init: RequestInit | undefined }[] = [];
    const renderer = krokiRenderer({
      serverUrl: 'http://kroki.local:8000/',
      fetch: async (url, init) => {
        requests.push({ url: String(url), init });
        return new Response('<svg/>', { status: 200 });
      },
    });

    await expect(renderer.render('@startuml\nA -> B\n@enduml')).resolves.toBe('<svg/>');
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('http://kroki.local:8000/plantuml/svg');
    expect(requests[0]?.init?.method).toBe('POST');
    expect(requests[0]?.init?.body).toBe('@startuml\nA -> B\n@enduml');
  });

  it("rejects on HTTP errors with Kroki's explanation", async () => {
    const renderer = krokiRenderer({
      serverUrl: 'http://kroki.local',
      fetch: async () => new Response('Syntax Error? (line: 2)\n', { status: 400 }),
    });
    await expect(renderer.render('nope')).rejects.toThrow(
      'Kroki responded with HTTP 400: Syntax Error? (line: 2)',
    );
  });
});

describe('javaPlantUmlRenderer', () => {
  it('reports a missing Java executable', async () => {
    const renderer = javaPlantUmlRenderer({
      jarPath: 'plantuml.jar',
      javaPath: 'archtrail-no-such-java',
    });
    await expect(renderer.render('@startuml\n@enduml')).rejects.toThrow();
  });

  it('reports a process that exits before reading the diagram, without crashing', async () => {
    // Node rejects the Java options and exits at once; the large input then hits a
    // closed pipe (EPIPE), as Java does with a missing jar.
    const renderer = javaPlantUmlRenderer({ jarPath: 'missing.jar', javaPath: process.execPath });
    await expect(renderer.render('x'.repeat(4_000_000))).rejects.toThrow(/PlantUML failed/);
  });

  const jar = process.env.PLANTUML_JAR;
  // JVM start-up alone can take several seconds on CI runners, far past the 5s default.
  it.runIf(jar)(
    'renders SVG with a real plantuml.jar',
    async () => {
      const renderer = javaPlantUmlRenderer({ jarPath: jar ?? '' });
      const svg = await renderer.render('@startuml\nAlice -> Bob: hi\n@enduml');
      expect(svg).toContain('<svg');
      expect(svg).toContain('Alice');
    },
    60_000,
  );

  it.runIf(jar)(
    'reads no file outside includeRoot, even when asked by a computed path',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'archtrail-include-'));
      try {
        await mkdir(join(root, 'project'));
        await writeFile(join(root, 'project/inside.puml'), 'component Inside\n');
        await writeFile(join(root, 'outside.puml'), 'component Outside\n');
        const renderer = javaPlantUmlRenderer({
          jarPath: jar ?? '',
          includeRoot: join(root, 'project'),
        });
        const render = (line: string) =>
          renderer
            .render(['@startuml', '!pragma layout smetana', line, '@enduml'].join('\n'))
            .catch((error: unknown) => String(error));
        expect(await render('!include inside.puml')).toMatch(/>Inside</);
        // A computed path gets past a static check; PlantUML's own sandbox stops it.
        expect(await render('!$up = ".."\n!include $up/outside.puml')).not.toMatch(/>Outside</);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
