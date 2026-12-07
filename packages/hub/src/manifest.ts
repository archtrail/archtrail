import {
  ELEMENT_KINDS,
  type ElementKind,
  MANIFEST_SCHEMA_VERSION,
  type Manifest,
} from '@archtrail/core';

/** Thrown when data is not an `architecture.json` this version can read. */
export class ManifestError extends Error {
  override name = 'ManifestError';
}

/**
 * Checks that `data` is an `architecture.json` of a schema version this package reads.
 * Checks the shape the hub relies on, not every field: unknown fields are kept, since
 * newer writers may add optional ones. An element kind this version does not know, from a
 * newer writer, becomes `element`; a diagram format it does not know is kept as written.
 *
 * @throws {ManifestError} Explaining what is wrong.
 */
export function readManifest(data: unknown): Manifest {
  if (!isRecord(data)) throw new ManifestError('Not a JSON object.');
  if (data.schemaVersion !== MANIFEST_SCHEMA_VERSION) {
    throw new ManifestError(
      `Unsupported schemaVersion ${JSON.stringify(data.schemaVersion)}; this hub reads version ${MANIFEST_SCHEMA_VERSION}. Upgrade archtrail on one side.`,
    );
  }
  if (typeof data.title !== 'string') throw new ManifestError('"title" must be a string.');
  if (!Array.isArray(data.diagrams) || !data.diagrams.every(isDiagram)) {
    throw new ManifestError('"diagrams" must be a list of diagrams with id, title, path and page.');
  }
  for (const key of ['elements', 'relations', 'decisions'] as const) {
    if (data[key] !== undefined && !Array.isArray(data[key])) {
      throw new ManifestError(`"${key}" must be a list.`);
    }
  }
  if (data.system !== undefined) {
    const system = data.system;
    if (!isRecord(system) || typeof system.name !== 'string' || typeof system.key !== 'string') {
      throw new ManifestError('"system" must have a name and a key.');
    }
  }
  const manifest = data as unknown as Manifest;
  if (manifest.elements?.some((element) => !KNOWN_KINDS.has(element.kind))) {
    return {
      ...manifest,
      elements: manifest.elements.map((element) =>
        KNOWN_KINDS.has(element.kind) ? element : { ...element, kind: 'element' },
      ),
    };
  }
  return manifest;
}

const KNOWN_KINDS: ReadonlySet<ElementKind> = new Set(ELEMENT_KINDS);

export interface FetchManifestOptions {
  /** Extra request headers, such as `Authorization` for a protected site. */
  headers?: Record<string, string>;
  /** @defaultValue `globalThis.fetch` */
  fetch?: typeof fetch;
  /** @defaultValue 30 seconds */
  timeoutMs?: number;
}

/**
 * Downloads and checks a published `architecture.json`.
 * @throws {ManifestError} For HTTP errors, invalid JSON and manifests it cannot read.
 */
export async function fetchManifest(
  url: string,
  options: FetchManifestOptions = {},
): Promise<Manifest> {
  const fetcher = options.fetch ?? globalThis.fetch;
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { Accept: 'application/json', ...options.headers },
      redirect: 'follow',
      signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
    });
  } catch (error) {
    throw new ManifestError(`Cannot reach ${url}: ${(error as Error).message}`);
  }
  if (!response.ok) throw new ManifestError(`${url} answered HTTP ${response.status}.`);
  let data: unknown;
  try {
    data = JSON.parse(await response.text());
  } catch {
    throw new ManifestError(`${url} did not return JSON.`);
  }
  return readManifest(data);
}

function isDiagram(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.path === 'string' &&
    typeof value.page === 'string'
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
