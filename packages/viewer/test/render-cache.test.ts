import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cachedRenderer,
  javaPlantUmlRenderer,
  krokiRenderer,
  type PlantUmlRenderer,
  pruneRenderCache,
  serverPlantUmlRenderer,
} from '../src/index.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'archtrail-cache-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A renderer that counts its renders and fails on code containing "broken". */
function countingRenderer(key: string | null = 'fake:1') {
  const renders: string[] = [];
  const renderer: PlantUmlRenderer = {
    name: 'fake',
    render: async (code) => {
      renders.push(code);
      if (code.includes('broken')) throw new Error('Syntax error');
      return `<svg>${code}</svg>`;
    },
    ...(key !== null && { cacheKey: async () => key }),
  };
  return { renderer, renders };
}

const entries = async (cacheDir: string) => {
  const shards = await readdir(cacheDir).catch(() => [] as string[]);
  const files = await Promise.all(shards.map((shard) => readdir(join(cacheDir, shard))));
  return files.flat();
};

describe('cachedRenderer', () => {
  it('renders each code once, across renderer instances', async () => {
    const first = countingRenderer();
    const cached = cachedRenderer(first.renderer, { dir });
    expect(await cached.render('A -> B')).toBe('<svg>A -> B</svg>');
    expect(await cached.render('A -> B')).toBe('<svg>A -> B</svg>');

    const second = countingRenderer();
    const again = cachedRenderer(second.renderer, { dir });
    expect(await again.render('A -> B')).toBe('<svg>A -> B</svg>');

    expect(first.renders).toEqual(['A -> B']);
    expect(second.renders).toEqual([]);
    expect(cached.stats).toEqual({ hits: 1, misses: 1 });
    expect(again.stats).toEqual({ hits: 1, misses: 0 });
    expect(await entries(dir)).toHaveLength(1);
  });

  it('keeps renders of different renderers apart', async () => {
    await cachedRenderer(countingRenderer('jar:aaa').renderer, { dir }).render('A -> B');
    const other = countingRenderer('jar:bbb');
    await cachedRenderer(other.renderer, { dir }).render('A -> B');
    expect(other.renders).toEqual(['A -> B']);
  });

  it('never caches failures', async () => {
    const { renderer, renders } = countingRenderer();
    const cached = cachedRenderer(renderer, { dir });
    await expect(cached.render('broken')).rejects.toThrow('Syntax error');
    await expect(cached.render('broken')).rejects.toThrow('Syntax error');
    expect(renders).toHaveLength(2);
    expect(await entries(dir)).toEqual([]);
  });

  it('does not cache renderers without a cache key, or whose key cannot be computed', async () => {
    const plain = countingRenderer(null);
    const cached = cachedRenderer(plain.renderer, { dir });
    await cached.render('A');
    await cached.render('A');
    expect(plain.renders).toHaveLength(2);

    const missingJar = javaPlantUmlRenderer({ jarPath: join(dir, 'missing.jar') });
    await expect(missingJar.cacheKey?.()).rejects.toThrow();
    expect(await entries(dir)).toEqual([]);
  });

  it('still renders when the cache directory cannot be written', async () => {
    const file = join(dir, 'not-a-directory');
    await writeFile(file, '');
    const { renderer } = countingRenderer();
    await expect(cachedRenderer(renderer, { dir: file }).render('A')).resolves.toBe('<svg>A</svg>');
  });
});

describe('cache keys', () => {
  it('identifies a jar by its content, not its path', async () => {
    await writeFile(join(dir, 'a.jar'), 'plantuml 1');
    await writeFile(join(dir, 'b.jar'), 'plantuml 1');
    await writeFile(join(dir, 'c.jar'), 'plantuml 2');
    const key = (name: string) => javaPlantUmlRenderer({ jarPath: join(dir, name) }).cacheKey?.();
    expect(await key('a.jar')).toBe(await key('b.jar'));
    expect(await key('a.jar')).not.toBe(await key('c.jar'));
  });

  it('identifies servers by their URL', async () => {
    const server = serverPlantUmlRenderer({ serverUrl: 'http://plantuml.local/' });
    const kroki = krokiRenderer({ serverUrl: 'http://kroki.local/' });
    expect(await server.cacheKey?.()).toBe('plantuml-server:http://plantuml.local');
    expect(await kroki.cacheKey?.()).toBe('kroki:http://kroki.local');
  });
});

describe('pruneRenderCache', () => {
  it('removes entries unused for longer than the limit', async () => {
    const { renderer } = countingRenderer();
    const cached = cachedRenderer(renderer, { dir });
    await cached.render('old');
    await cached.render('new');
    // Entries live in a shard named after the first two characters of their key.
    const old = (await entries(dir))[0] as string;
    const longAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    await utimes(join(dir, old.slice(0, 2), old), longAgo, longAgo);

    expect(await pruneRenderCache(dir, 30)).toBe(1);
    expect(await entries(dir)).toHaveLength(1);
  });

  it('accepts a missing directory', async () => {
    expect(await pruneRenderCache(join(dir, 'missing'))).toBe(0);
  });
});
