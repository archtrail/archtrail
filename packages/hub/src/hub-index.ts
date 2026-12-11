import {
  type ElementKind,
  type Manifest,
  type ManifestDiagram,
  type RepositoryInfo,
  toId,
} from '@archtrail/core';
import { isHttpUrl } from './manifest.js';

/** One repository's manifest, however it arrived. */
export interface HubInput {
  /** Where it came from, such as `acme/payments` or a URL. Shown in messages. */
  source: string;
  manifest: Manifest;
  /** Base URL of the repository's published site, ending in `/`, for links to its pages. */
  site?: string;
}

/** A repository in the hub, described as the system it declares. */
export interface HubSystem {
  /** Identity across repositories: `system.key` of the manifest, else derived from its name. */
  key: string;
  name: string;
  description?: string;
  owner?: string;
  domain?: string;
  tags?: string[];
  /** Where the manifest came from. */
  source: string;
  /** Title of the repository's site. */
  title: string;
  repository?: RepositoryInfo;
  site?: string;
  /** When the manifest was written. */
  generatedAt: string;
  /** Owners of the system and of its diagrams, distinct, sorted. */
  owners: string[];
  /** Domains of the system and of its diagrams, distinct, sorted. */
  domains: string[];
  counts: { diagrams: number; elements: number; relations: number; decisions: number };
  /** Names under `dependsOn` that match no system in the hub. */
  unresolved: string[];
  /** The manifest itself. */
  manifest: Manifest;
}

/** Why the hub says one system depends on another. */
export type EdgeEvidence =
  | {
      kind: 'drawn';
      /** The system whose diagram draws the arrow. */
      system: string;
      diagram: string;
      line: number;
      /** Element keys at both ends, in that system's model. */
      from: string;
      to: string;
      label?: string;
      technology?: string;
    }
  | { kind: 'declared'; system: string };

/** `from` depends on `to`: it calls, reads from or sends to it. */
export interface HubEdge {
  from: string;
  to: string;
  evidence: EdgeEvidence[];
}

/** An element of any repository's model, merged by key across repositories. */
export interface HubElement {
  key: string;
  label: string;
  kind: ElementKind;
  technology?: string;
  /** When the element names a system of the hub: its key. */
  system?: string;
  /** Systems whose diagrams draw it, with the diagrams there. */
  usedBy: { system: string; diagrams: string[] }[];
}

export interface HubIssue {
  severity: 'warning' | 'error';
  source: string;
  message: string;
}

export interface HubIndex {
  title: string;
  /** Sorted by name. */
  systems: HubSystem[];
  /** Sorted by source, then target name. */
  edges: HubEdge[];
  /** Sorted by label. */
  elements: HubElement[];
  issues: HubIssue[];
}

export interface BuildHubOptions {
  /** @defaultValue `'Architecture Hub'` */
  title?: string;
  /** Problems found while collecting, kept with the index. */
  issues?: readonly HubIssue[];
}

/**
 * Indexes the manifests of many repositories: one system per repository, the elements
 * of all of them, and the dependencies between systems.
 *
 * A dependency is either declared (`dependsOn` of a system) or drawn: an arrow in any
 * repository's diagram whose two ends belong to different systems. Replies in sequence
 * diagrams are not dependencies. An end belongs to the
 * system it is named like (its key or another name equals a system's key); any other
 * element belongs to the repository that draws it.
 */
export function buildHubIndex(
  inputs: readonly HubInput[],
  options: BuildHubOptions = {},
): HubIndex {
  const issues: HubIssue[] = [...(options.issues ?? [])];
  const systems: HubSystem[] = [];
  const byKey = new Map<string, HubSystem>();

  for (const input of inputs) {
    const system = describeSystem(input);
    if (byKey.has(system.key)) {
      const other = byKey.get(system.key) as HubSystem;
      let n = 2;
      while (byKey.has(`${system.key}-${n}`)) n++;
      issues.push({
        severity: 'warning',
        source: input.source,
        message: `Declares the system "${system.name}", like ${other.source}. Kept as ${system.key}-${n}; give one of them another name, or arrows to it are attributed to ${other.source}.`,
      });
      system.key = `${system.key}-${n}`;
    }
    byKey.set(system.key, system);
    systems.push(system);
  }

  const systemOf = (element: { key: string; names?: string[] } | undefined): string | undefined => {
    if (!element) return undefined;
    for (const key of [element.key, ...(element.names ?? []).map(toId)]) {
      if (byKey.has(key)) return key;
    }
    return undefined;
  };

  // Elements across repositories, and the system each one names.
  const elements = new Map<string, HubElement>();
  for (const system of systems) {
    const diagramsOf = new Map<string, string[]>();
    for (const element of system.manifest.elements ?? []) {
      diagramsOf.set(
        element.key,
        element.diagrams.map((d) => d.id),
      );
      let merged = elements.get(element.key);
      if (!merged) {
        merged = { key: element.key, label: element.label, kind: element.kind, usedBy: [] };
        const named = systemOf(element);
        if (named !== undefined) merged.system = named;
        elements.set(element.key, merged);
      }
      if (merged.kind === 'element') merged.kind = element.kind;
      if (element.technology !== undefined) merged.technology ??= element.technology;
      merged.usedBy.push({ system: system.key, diagrams: diagramsOf.get(element.key) ?? [] });
    }
  }

  const edges = new Map<string, HubEdge>();
  const addEdge = (from: string, to: string, evidence: EdgeEvidence) => {
    const id = `${from}\0${to}`;
    let edge = edges.get(id);
    if (!edge) {
      edge = { from, to, evidence: [] };
      edges.set(id, edge);
    }
    edge.evidence.push(evidence);
  };

  for (const system of systems) {
    const local = new Map((system.manifest.elements ?? []).map((e) => [e.key, e]));
    const owner = (key: string) => systemOf(local.get(key) ?? { key }) ?? system.key;
    for (const relation of system.manifest.relations ?? []) {
      const from = owner(relation.from);
      const to = owner(relation.to);
      if (from === to) continue;
      for (const drawn of relation.diagrams) {
        // A reply goes back to the caller: the caller depends on the replier, not the reverse.
        if (drawn.reply) continue;
        addEdge(from, to, {
          kind: 'drawn',
          system: system.key,
          diagram: drawn.id,
          line: drawn.line,
          from: relation.from,
          to: relation.to,
          ...(drawn.label !== undefined && { label: drawn.label }),
          ...(drawn.technology !== undefined && { technology: drawn.technology }),
        });
      }
    }
    for (const name of system.manifest.system?.dependsOn ?? []) {
      const target = byKey.has(toId(name)) ? toId(name) : undefined;
      if (target === undefined) system.unresolved.push(name);
      else if (target !== system.key)
        addEdge(system.key, target, { kind: 'declared', system: system.key });
    }
  }

  const names = new Map(systems.map((s) => [s.key, s.name]));
  const compare = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });
  const byName = (a: string, b: string) => compare(names.get(a) ?? a, names.get(b) ?? b);
  for (const element of elements.values())
    element.usedBy.sort((a, b) => byName(a.system, b.system));
  return {
    title: options.title ?? 'Architecture Hub',
    systems: systems.sort((a, b) => compare(a.name, b.name) || compare(a.key, b.key)),
    edges: [...edges.values()].sort(
      (a, b) =>
        compare(names.get(a.from) ?? a.from, names.get(b.from) ?? b.from) ||
        compare(names.get(a.to) ?? a.to, names.get(b.to) ?? b.to),
    ),
    elements: [...elements.values()].sort(
      (a, b) => compare(a.label, b.label) || compare(a.key, b.key),
    ),
    issues,
  };
}

function describeSystem(input: HubInput): HubSystem {
  const { manifest, source } = input;
  const declared = manifest.system;
  const name = declared?.name ?? repositoryName(manifest.repository?.url) ?? manifest.title;
  const owners = new Set<string>();
  const domains = new Set<string>();
  for (const owner of [declared?.owner, ...manifest.diagrams.map((d) => d.owner)]) {
    for (const part of owner?.split(/\s+/) ?? []) if (part) owners.add(part);
  }
  for (const domain of [declared?.domain, ...manifest.diagrams.map((d) => d.domain)]) {
    if (domain) domains.add(domain);
  }
  const sorted = (set: Set<string>) => [...set].sort((a, b) => a.localeCompare(b));
  return {
    key: declared?.key ?? toId(name),
    name,
    ...(declared?.description !== undefined && { description: declared.description }),
    ...(declared?.owner !== undefined && { owner: declared.owner }),
    ...(declared?.domain !== undefined && { domain: declared.domain }),
    ...(declared?.tags !== undefined && { tags: declared.tags }),
    source,
    title: manifest.title,
    ...(manifest.repository && { repository: manifest.repository }),
    ...(input.site !== undefined && { site: input.site }),
    generatedAt: manifest.generatedAt,
    owners: sorted(owners),
    domains: sorted(domains),
    counts: {
      diagrams: manifest.diagrams.length,
      elements: manifest.elements?.length ?? 0,
      relations: manifest.relations?.length ?? 0,
      decisions: manifest.decisions?.length ?? 0,
    },
    unresolved: [],
    manifest,
  };
}

/** `https://github.com/acme/payments` → `payments`. */
function repositoryName(url: string | undefined): string | undefined {
  const name = url?.replace(/\/+$/, '').split('/').pop();
  return name === '' ? undefined : name;
}

/**
 * Where to open a diagram of a system: its page on the published site, else its file on
 * the repository's web host, at the indexed commit.
 */
export function diagramLink(system: HubSystem, diagram: ManifestDiagram): string | undefined {
  if (system.site !== undefined) return system.site + diagram.page;
  const repository = system.repository;
  // A manifest from elsewhere names the URL: only an http(s) one becomes a link.
  if (repository === undefined || !isHttpUrl(repository.url)) return undefined;
  const ref = repository.commit ?? repository.branch ?? 'HEAD';
  const dir = repository.directory ? `${repository.directory}/` : '';
  return `${repository.url.replace(/\/+$/, '')}/blob/${ref}/${dir}${diagram.path.split('/').map(encodeURIComponent).join('/')}`;
}

/** Systems that `key` depends on, and systems that depend on it. */
export function neighbours(
  index: HubIndex,
  key: string,
): { dependsOn: HubEdge[]; usedBy: HubEdge[] } {
  return {
    dependsOn: index.edges.filter((edge) => edge.from === key),
    usedBy: index.edges.filter((edge) => edge.to === key),
  };
}

/** One group of a catalog: an owner or a domain, and its systems. */
export interface CatalogGroup {
  name: string;
  /** Keys of the systems it owns or that belong to it, by name. */
  systems: string[];
  /** Diagrams in those systems it owns or that belong to it. */
  diagrams: number;
}

/**
 * Groups systems by owner or by domain. A system appears under its own owner (or
 * domain) and under every owner (or domain) of one of its diagrams.
 */
export function catalog(index: HubIndex, by: 'owner' | 'domain'): CatalogGroup[] {
  const groups = new Map<string, { systems: Set<string>; diagrams: number }>();
  const group = (name: string) => {
    let entry = groups.get(name);
    if (!entry) {
      entry = { systems: new Set(), diagrams: 0 };
      groups.set(name, entry);
    }
    return entry;
  };
  for (const system of index.systems) {
    const own = by === 'owner' ? system.owner?.split(/\s+/) : system.domain ? [system.domain] : [];
    for (const name of own ?? []) if (name) group(name).systems.add(system.key);
    for (const diagram of system.manifest.diagrams) {
      const names =
        by === 'owner'
          ? (diagram.owner?.split(/\s+/) ?? [])
          : diagram.domain
            ? [diagram.domain]
            : [];
      for (const name of names) {
        if (!name) continue;
        const entry = group(name);
        entry.systems.add(system.key);
        entry.diagrams++;
      }
    }
  }
  const order = new Map(index.systems.map((s, i) => [s.key, i]));
  return [...groups.entries()]
    .map(([name, { systems, diagrams }]) => ({
      name,
      systems: [...systems].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)),
      diagrams,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}
