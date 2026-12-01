import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PlantUmlRenderer } from './plantuml.js';

export interface RenderCacheOptions {
  /** Directory for cached SVGs. Created on first write. */
  dir: string;
}

export interface RenderCacheStats {
  /** Renders served from the cache. */
  hits: number;
  /** Renders that went to the renderer. */
  misses: number;
}

/** A renderer that reads and writes a cache on disk, and counts how often it was used. */
export interface CachedPlantUmlRenderer extends PlantUmlRenderer {
  readonly stats: RenderCacheStats;
}

/** Bumped when the cache layout changes, so old entries are simply never read. */
const CACHE_VERSION = 'v1';

/**
 * Wraps `renderer` with a cache on disk, keyed by the diagram code and the renderer's
 * {@link PlantUmlRenderer.cacheKey}: unchanged diagrams are not rendered again, across
 * builds and, with a persisted directory (`actions/cache`), across CI runs.
 *
 * Failed renders are never cached, so a fix to a broken diagram, or to the renderer's
 * setup, is picked up on the next build. A cache that cannot be read or written is
 * skipped, never a build failure. Renderers without a `cacheKey` are not cached.
 */
export function cachedRenderer(
  renderer: PlantUmlRenderer,
  options: RenderCacheOptions,
): CachedPlantUmlRenderer {
  const stats: RenderCacheStats = { hits: 0, misses: 0 };
  let rendererKey: Promise<string | undefined> | undefined;
  const keyOf = async (code: string): Promise<string | undefined> => {
    rendererKey ??= (renderer.cacheKey?.() ?? Promise.resolve(undefined)).catch(() => undefined);
    const key = await rendererKey;
    if (key === undefined) return undefined;
    return createHash('sha256').update(`${CACHE_VERSION}\0${key}\0${code}`).digest('hex');
  };
  const fileOf = (key: string) => join(options.dir, key.slice(0, 2), `${key}.svg`);

  return {
    name: renderer.name,
    stats,
    ...(renderer.cacheKey && { cacheKey: renderer.cacheKey.bind(renderer) }),
    ...(renderer.close && { close: renderer.close.bind(renderer) }),
    render: async (code) => {
      const key = await keyOf(code);
      if (key === undefined) {
        stats.misses++;
        return renderer.render(code);
      }

      const file = fileOf(key);
      const cached = await readFile(file, 'utf8').catch(() => undefined);
      if (cached !== undefined) {
        stats.hits++;
        // Entries in use stay fresh; pruneRenderCache removes the others.
        const now = new Date();
        await utimes(file, now, now).catch(() => {});
        return cached;
      }

      stats.misses++;
      const svg = await renderer.render(code);
      await writeAtomically(file, svg).catch(() => {});
      return svg;
    },
  };
}

/** Writes through a temporary file, so concurrent builds never read half an entry. */
async function writeAtomically(file: string, content: string): Promise<void> {
  await mkdir(join(file, '..'), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, content);
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

/**
 * Removes cache entries not used for `maxAgeDays`, so the cache does not grow forever
 * as diagrams change. Returns the number of entries removed. Never throws.
 */
export async function pruneRenderCache(dir: string, maxAgeDays = 30): Promise<number> {
  const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  const shards = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const shard of shards) {
    if (!shard.isDirectory()) continue;
    const shardDir = join(dir, shard.name);
    for (const name of await readdir(shardDir).catch(() => [] as string[])) {
      const file = join(shardDir, name);
      const info = await stat(file).catch(() => undefined);
      if (info && info.mtimeMs < cutoff) {
        await rm(file, { force: true }).catch(() => {});
        removed++;
      }
    }
  }
  return removed;
}
