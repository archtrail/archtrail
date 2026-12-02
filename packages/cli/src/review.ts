import {
  type ArchitectureDiff,
  buildProjectModel,
  type DiagramDiff,
  type DiscoveredProject,
  discoverProject,
  findTicketKeys,
  ownersOf,
  readCodeOwners,
  repoRelative,
  ticketUrl,
} from '@archtrail/core';
import type { ArchtrailConfig } from './config.js';

/** Who should look at a changed diagram. */
export interface DiagramOwnership {
  /** Owners of the diagram: its `owner` metadata, else its CODEOWNERS entry. */
  owners: string[];
  /** Other diagrams that show an element this one adds, removes or changes. */
  alsoIn: { title: string; owners: string[]; elements: string[] }[];
}

export interface ReviewContext {
  ownership: Map<string, DiagramOwnership>;
  /** Linked issue keys, when `tickets.url` is configured. */
  tickets: { key: string; url: string }[];
}

/** Other diagrams listed per changed diagram; the rest are counted. */
const ALSO_IN_LIMIT = 8;

/**
 * Owners and tickets for a diff, from the files at hand: CODEOWNERS, `architecture.yml`
 * and the diagrams in `sourceDir`. In the workflow that comments on a pull request,
 * those are the default branch's, never the pull request's, so a pull request cannot
 * choose whom the comment mentions.
 */
export async function reviewContext(
  diff: Pick<ArchitectureDiff, 'diagrams'>,
  options: {
    sourceDir: string;
    config: ArchtrailConfig | undefined;
    /** Issue keys found where the diff was made, e.g. in its commit messages. */
    tickets?: readonly string[];
    /** More text to look for keys in, e.g. the pull request title. */
    ticketText?: readonly string[];
  },
): Promise<ReviewContext> {
  const { sourceDir, config } = options;
  const tickets = config?.tickets
    ? findTicketKeys([(options.tickets ?? []).join(' '), ...(options.ticketText ?? [])], {
        ...(config.tickets.projects && { projects: config.tickets.projects }),
      }).map((key) => ({ key, url: ticketUrl(config.tickets?.url ?? '', key) }))
    : [];

  const ownership = new Map<string, DiagramOwnership>();
  let local: DiscoveredProject | undefined;
  try {
    local = await discoverProject(sourceDir, {
      ...(config?.ignore && { ignore: config.ignore }),
    });
  } catch {
    // No diagrams here (a checkout without them): owners from CODEOWNERS only.
  }
  const codeOwners = await readCodeOwners(sourceDir);
  const prefix = codeOwners ? repoRelative(codeOwners.root, sourceDir) : '';
  const fromCodeOwners = (path: string) =>
    codeOwners ? ownersOf(codeOwners.codeOwners.rules, prefix ? `${prefix}/${path}` : path) : [];

  const byId = new Map((local?.diagrams ?? []).map((d) => [d.id, d]));
  const ownersOfDiagram = (id: string, path: string): string[] => {
    const owner = byId.get(id)?.metadata?.owner;
    return owner ? splitOwners(owner) : fromCodeOwners(path);
  };
  const model = local && buildProjectModel(local.diagrams, local.identity);
  const occurrences = new Map(
    (model?.elements ?? []).map((e) => [e.key, new Set(e.occurrences.map((o) => o.diagram))]),
  );

  for (const diagram of diff.diagrams) {
    const alsoIn = new Map<string, Set<string>>();
    for (const element of changedElements(diagram)) {
      for (const id of occurrences.get(element.key) ?? []) {
        if (id === diagram.id) continue;
        alsoIn.set(id, (alsoIn.get(id) ?? new Set()).add(element.label));
      }
    }
    ownership.set(diagram.id, {
      owners: ownersOfDiagram(diagram.id, diagram.path),
      alsoIn: [...alsoIn].slice(0, ALSO_IN_LIMIT).map(([id, labels]) => {
        const other = byId.get(id);
        return {
          title: other?.title ?? id,
          owners: other ? ownersOfDiagram(id, other.path) : [],
          elements: [...labels],
        };
      }),
    });
  }
  return { ownership, tickets };
}

/** `@acme/payments, @alice` or `payments-team`, as separate owners. */
export function splitOwners(owner: string): string[] {
  return owner.split(/[\s,]+/).filter(Boolean);
}

/** Elements a modified diagram adds, removes or changes; a whole new diagram is no news. */
function changedElements(diagram: DiagramDiff) {
  const model = diagram.model;
  if (!model || diagram.status !== 'modified') return [];
  return [
    ...model.elements.added,
    ...model.elements.removed,
    ...model.elements.changed.map((c) => c.element),
  ];
}
