import type { HubIndex } from './hub-index.js';

export type SearchKind = 'system' | 'diagram' | 'element' | 'decision';

/** Something the hub can find: a system, or a diagram, element or decision of one. */
export interface SearchRecord {
  kind: SearchKind;
  /** Key of the system it belongs to; for elements, the first system that draws it. */
  system: string;
  /** Diagram or decision id, element key, or system key. */
  id: string;
  title: string;
  /** Owner, domain, technology or status: shown next to the title. */
  detail?: string;
  /** Lowercased text that queries match against, title first. */
  text: string;
}

export interface SearchResult extends SearchRecord {
  score: number;
}

const KIND_ORDER: Readonly<Record<SearchKind, number>> = {
  system: 0,
  element: 1,
  diagram: 2,
  decision: 3,
};

/**
 * Everything searchable in the hub, in a flat list. The static hub site ships it as JSON
 * and searches it in the browser with the same rules as {@link searchHub}.
 */
export function searchRecords(index: HubIndex): SearchRecord[] {
  const records: SearchRecord[] = [];
  const add = (record: Omit<SearchRecord, 'text'>, ...extra: (string | undefined)[]) =>
    records.push({
      ...record,
      text: [record.title, record.detail, ...extra].filter(Boolean).join(' ').toLowerCase(),
    });

  for (const system of index.systems) {
    const { manifest } = system;
    const about = detail(system.owner, system.domain);
    add(
      {
        kind: 'system',
        system: system.key,
        id: system.key,
        title: system.name,
        ...(about !== undefined && { detail: about }),
      },
      system.description,
      system.source,
      ...(system.tags ?? []),
      ...system.owners,
      ...system.domains,
    );
    for (const diagram of manifest.diagrams) {
      const d = detail(diagram.owner, diagram.domain);
      add(
        {
          kind: 'diagram',
          system: system.key,
          id: diagram.id,
          title: diagram.title,
          ...(d && { detail: d }),
        },
        diagram.path,
        system.name,
        ...(diagram.tags ?? []),
      );
    }
    for (const decision of manifest.decisions ?? []) {
      add(
        {
          kind: 'decision',
          system: system.key,
          id: decision.id,
          title: decision.title,
          ...(decision.status !== undefined && { detail: decision.status }),
        },
        system.name,
        ...(decision.deciders ?? []),
      );
    }
  }
  for (const element of index.elements) {
    const first = element.usedBy[0];
    if (!first) continue;
    const names = new Set<string>();
    for (const { system } of element.usedBy) {
      const manifest = index.systems.find((s) => s.key === system)?.manifest;
      for (const name of manifest?.elements?.find((e) => e.key === element.key)?.names ?? []) {
        names.add(name);
      }
    }
    add(
      {
        kind: 'element',
        system: element.system ?? first.system,
        id: element.key,
        title: element.label,
        ...(element.technology !== undefined && { detail: element.technology }),
      },
      element.kind,
      ...names,
    );
  }
  return records;
}

function detail(owner: string | undefined, domain: string | undefined): string | undefined {
  return [owner, domain].filter(Boolean).join(' · ') || undefined;
}

/**
 * Finds records matching every word of `query`, ignoring case. A word at the start of
 * the title scores highest, then anywhere in the title, then elsewhere; ties go to
 * systems, then elements, diagrams and decisions.
 */
export function searchHub(
  records: readonly SearchRecord[],
  query: string,
  options: { limit?: number; kind?: SearchKind } = {},
): SearchResult[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const results: SearchResult[] = [];
  for (const record of records) {
    if (options.kind !== undefined && record.kind !== options.kind) continue;
    const title = record.title.toLowerCase();
    let score = 0;
    let all = true;
    for (const word of words) {
      if (title.startsWith(word)) score += 3;
      else if (title.includes(word)) score += 2;
      else if (record.text.includes(word)) score += 1;
      else {
        all = false;
        break;
      }
    }
    if (all) results.push({ ...record, score });
  }
  results.sort(
    (a, b) =>
      b.score - a.score ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }),
  );
  return results.slice(0, options.limit ?? 50);
}
