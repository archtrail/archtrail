import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodePlantUml, javaPlantUmlRenderer, serverPlantUmlRenderer } from '../src/index.js';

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
});
