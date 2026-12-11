/**
 * Reading `architecture.json`, version 1. Only what the plugin shows is typed; everything
 * else in the file is ignored, as the manifest's compatibility rules ask of readers.
 */

/** The annotation that points an entity at the archtrail site of its repository. */
export const SITE_ANNOTATION = 'archtrail.github.io/site';
/** Optional: the element's name in the diagrams, when it differs from the entity's. */
export const ELEMENT_ANNOTATION = 'archtrail.github.io/element';

export interface ManifestDiagram {
  id: string;
  title: string;
  format: string;
  path: string;
  category: string;
  page: string;
  owner?: string;
  domain?: string;
  tags?: string[];
  history?: { lastChanged?: { date?: string; author?: string; subject?: string } };
}

export interface ManifestElement {
  key: string;
  label: string;
  kind: string;
  technology?: string;
  description?: string;
  names?: string[];
  diagrams: { id: string; line: number }[];
}

export interface ManifestRelation {
  from: string;
  to: string;
  diagrams: { id: string; label?: string; technology?: string }[];
}

export interface ManifestDecision {
  id: string;
  number?: number;
  title: string;
  status?: string;
  date?: string;
  page: string;
  diagrams: string[];
  elements?: string[];
}

export interface Manifest {
  schemaVersion: 1;
  title: string;
  generatedAt?: string;
  repository?: { url?: string; branch?: string; commit?: string };
  system?: { name?: string; key?: string; description?: string; owner?: string };
  diagrams: ManifestDiagram[];
  elements: ManifestElement[];
  relations: ManifestRelation[];
  decisions: ManifestDecision[];
}

/** The manifest could not be read: the message says why, for the person who set it up. */
export class ManifestError extends Error {
  override name = 'ManifestError';
}

const ELEMENT_KINDS = new Set([
  'person',
  'system',
  'container',
  'component',
  'database',
  'queue',
  'node',
  'boundary',
  'element',
]);

/**
 * Checks a parsed `architecture.json` and returns it with the optional lists filled in.
 *
 * @throws {ManifestError} When it is not a manifest, or a version this plugin does not know.
 */
export function readManifest(data: unknown): Manifest {
  if (!isObject(data) || !Array.isArray(data.diagrams) || typeof data.title !== 'string') {
    throw new ManifestError('This is not an architecture.json written by archtrail.');
  }
  if (data.schemaVersion !== 1) {
    throw new ManifestError(
      `architecture.json has schemaVersion ${String(data.schemaVersion)}; this plugin reads version 1. Update the plugin.`,
    );
  }
  const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
  return {
    ...(data as unknown as Manifest),
    diagrams: list<ManifestDiagram>(data.diagrams).map((diagram) => ({
      ...diagram,
      page: relativePage(diagram.page),
    })),
    elements: list<ManifestElement>(data.elements).map((element) => ({
      ...element,
      // Unknown kinds are an open list: show them as plain elements.
      kind: ELEMENT_KINDS.has(element.kind) ? element.kind : 'element',
    })),
    relations: list(data.relations),
    decisions: list<ManifestDecision>(data.decisions).map((decision) => ({
      ...decision,
      page: relativePage(decision.page),
    })),
  };
}

/**
 * Where to fetch the manifest from. The annotation names the site: a URL such as
 * `https://acme.github.io/payments/`, or a path such as `/archtrail/payments/` served by the
 * Backstage proxy (for sites that need credentials). It may also name `architecture.json`
 * itself.
 *
 * @param proxyBase - The proxy's base URL, from the discovery API.
 */
export function manifestUrl(annotation: string, proxyBase: string): string {
  const value = annotation.trim();
  if (!value) throw new ManifestError(`The ${SITE_ANNOTATION} annotation is empty.`);
  let base: string;
  if (value.startsWith('/')) {
    // `..` would leave the proxy for another Backstage backend, with the user's credentials.
    if (value.startsWith('//') || /(^|\/)\.\.?(\/|$)/.test(value) || value.includes('\\')) {
      throw new ManifestError(
        `${SITE_ANNOTATION} should be a plain path through the proxy: ${value}`,
      );
    }
    base = `${proxyBase.replace(/\/+$/, '')}${value}`;
  } else {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new ManifestError(
        `${SITE_ANNOTATION} should be the site's URL, or a path through the Backstage proxy: ${value}`,
      );
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new ManifestError(`${SITE_ANNOTATION} should be an http(s) URL: ${value}`);
    }
    base = url.href;
  }
  if (/\/architecture\.json$/.test(base)) return base;
  return `${base.replace(/\/+$/, '')}/architecture.json`;
}

/**
 * A page of the site, from a path relative to the manifest. Only http(s) pages are
 * linked: a manifest is published by one repository and shown to everyone in Backstage,
 * so a `javascript:` or `data:` page becomes the site's own address instead.
 */
export function pageUrl(manifestHref: string, page: string): string {
  const site = new URL('./', manifestHref);
  let url: URL;
  try {
    url = new URL(page, manifestHref);
  } catch {
    return site.href;
  }
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : site.href;
}

/** A page path from a manifest: relative, without a scheme; anything else is dropped. */
function relativePage(page: unknown): string {
  return typeof page === 'string' && !/^[a-z][a-z\d+.-]*:|^\/\//i.test(page.trim()) ? page : './';
}

/** Turns a name into an element key, as archtrail does: case, accents and punctuation do not count. */
export function toKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The entity fields the plugin matches against the model. */
export interface EntityNames {
  name: string;
  title?: string;
  /** The {@link ELEMENT_ANNOTATION}, when set. */
  element?: string;
}

/**
 * The model element that stands for the entity: the one named by the element annotation,
 * else the one whose name or other names match the entity's title or name.
 */
export function findElement(manifest: Manifest, entity: EntityNames): ManifestElement | undefined {
  const wanted = entity.element
    ? [entity.element]
    : [entity.title, entity.name].filter((name): name is string => Boolean(name));
  for (const name of wanted) {
    const key = toKey(name);
    if (!key) continue;
    const found = manifest.elements.find(
      (element) =>
        element.key === key ||
        toKey(element.label) === key ||
        element.names?.some((other) => toKey(other) === key),
    );
    if (found) return found;
  }
  return undefined;
}

/** True when the entity has an archtrail site, for `EntitySwitch`. */
export function isArchtrailAvailable(entity: {
  metadata: { annotations?: Record<string, string> };
}): boolean {
  return Boolean(entity.metadata.annotations?.[SITE_ANNOTATION]);
}

/** Everything the plugin shows about one entity. */
export interface EntityArchitecture {
  /** The element for the entity, when the diagrams have one. */
  element?: ManifestElement;
  /**
   * The diagrams to list: those the element appears in, or all of them when no element
   * matched (the entity is the whole repository).
   */
  diagrams: ManifestDiagram[];
  /** Arrows to and from the element, with the other end's label. */
  relations: { direction: 'out' | 'in'; other: string; label?: string; technology?: string }[];
  /** Decisions that name the element or link one of the diagrams. */
  decisions: ManifestDecision[];
}

export function entityArchitecture(manifest: Manifest, entity: EntityNames): EntityArchitecture {
  const element = findElement(manifest, entity);
  if (!element) {
    return {
      diagrams: sortByTitle(manifest.diagrams),
      relations: [],
      decisions: manifest.decisions,
    };
  }
  const ids = new Set(element.diagrams.map((diagram) => diagram.id));
  const labels = new Map(manifest.elements.map((other) => [other.key, other.label]));
  const relations: EntityArchitecture['relations'] = [];
  for (const relation of manifest.relations) {
    const direction =
      relation.from === element.key ? 'out' : relation.to === element.key ? 'in' : undefined;
    if (!direction) continue;
    const otherKey = direction === 'out' ? relation.to : relation.from;
    const first = relation.diagrams.find((diagram) => diagram.label || diagram.technology);
    relations.push({
      direction,
      other: labels.get(otherKey) ?? otherKey,
      ...(first?.label && { label: first.label }),
      ...(first?.technology && { technology: first.technology }),
    });
  }
  relations.sort(
    (a, b) => a.direction.localeCompare(b.direction) || a.other.localeCompare(b.other),
  );
  return {
    element,
    diagrams: sortByTitle(manifest.diagrams.filter((diagram) => ids.has(diagram.id))),
    relations,
    decisions: manifest.decisions.filter(
      (decision) =>
        decision.elements?.includes(element.key) || decision.diagrams.some((id) => ids.has(id)),
    ),
  };
}

function sortByTitle(diagrams: readonly ManifestDiagram[]): ManifestDiagram[] {
  return [...diagrams].sort((a, b) => a.title.localeCompare(b.title));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
