import { type Decision, mentionedElements } from './decisions.js';
import type { DiagramVersion } from './history.js';
import type { ElementKind } from './model.js';
import type { DiagramModelSummary, ProjectModel } from './project-model.js';
import type { RepositoryInfo } from './repository.js';
import type { SystemInfo } from './system.js';
import type { DiagramFormat, DiagramSource } from './types.js';

/**
 * Version of the `architecture.json` format. Raised only for changes that break
 * readers; new optional fields keep the version. Readers should reject versions
 * they do not know.
 */
export const MANIFEST_SCHEMA_VERSION = 1;

/** JSON Schema of `architecture.json`, also shipped as `@archtrail/core/schema.json`. */
export const MANIFEST_SCHEMA_URL =
  'https://raw.githubusercontent.com/archtrail/archtrail/main/packages/core/schema/architecture.schema.json';

/**
 * `architecture.json`: a machine-readable description of a repository's diagrams,
 * written next to the site. The hub collects these from many repositories.
 */
export interface Manifest {
  /** `MANIFEST_SCHEMA_URL`, so editors can validate the file. */
  $schema: string;
  schemaVersion: typeof MANIFEST_SCHEMA_VERSION;
  generator: { name: 'archtrail'; version: string };
  /** ISO 8601 time the manifest was written. */
  generatedAt: string;
  title: string;
  repository?: RepositoryInfo;
  /**
   * The system the repository describes, from `system:` in the root `architecture.yml` or
   * a Backstage `catalog-info.yaml`. The hub links repositories through its `key`.
   */
  system?: SystemInfo;
  diagrams: ManifestDiagram[];
  /** Present when the model was built: every element, merged across diagrams. */
  elements?: ManifestElement[];
  /** Present when the model was built: every relation, merged across diagrams. */
  relations?: ManifestRelation[];
  /** Present when decision records were read. */
  decisions?: ManifestDecision[];
}

/** An Architecture Decision Record. */
export interface ManifestDecision {
  id: string;
  number?: number;
  title: string;
  status?: string;
  date?: string;
  deciders?: string[];
  /** File, relative to the decisions directory. */
  path: string;
  /** The decision's page, relative to the manifest. */
  page: string;
  /** Ids of the diagrams it links to. */
  diagrams: string[];
  /** Keys of the elements it names. Present when the model was built. */
  elements?: string[];
}

export interface ManifestElement {
  /** Identity across diagrams and repositories: the normalized canonical name. */
  key: string;
  label: string;
  kind: ElementKind;
  technology?: string;
  description?: string;
  /** Other names diagrams write it as. Absent when there are none. */
  names?: string[];
  /** Diagrams it appears in, at its first line there. */
  diagrams: { id: string; line: number }[];
}

export interface ManifestRelation {
  /** Element key. */
  from: string;
  /** Element key. */
  to: string;
  /**
   * Diagrams that draw it, with the label and technology each gives it. `reply` marks a
   * reply in a sequence diagram: an answer, not a dependency.
   */
  diagrams: { id: string; line: number; label?: string; technology?: string; reply?: true }[];
}

export interface ManifestDiagram {
  id: string;
  title: string;
  format: DiagramFormat;
  /** Source file, relative to the diagrams directory. */
  path: string;
  category: string;
  /** The diagram's page, relative to the manifest. */
  page: string;
  owner?: string;
  domain?: string;
  tags?: string[];
  /** Present when history was read: committed versions and the latest one. */
  history?: {
    revisions: number;
    lastChanged?: { commit: string; date: string; author: string; subject: string };
  };
  /**
   * Present when the model was built: the keys of the diagram's elements and the number of
   * statements left out, or why the diagram has no model.
   */
  model?: DiagramModelSummary;
}

export interface CreateManifestOptions {
  diagrams: readonly DiagramSource[];
  title: string;
  /** Version of the tool writing the manifest. */
  generatorVersion: string;
  repository?: RepositoryInfo;
  /** As from `discoverProject`. */
  system?: SystemInfo;
  /** Versions per diagram id, newest first, as from `readDiagramHistory`. */
  history?: ReadonlyMap<string, readonly DiagramVersion[]>;
  /** Elements and relations, as from `buildProjectModel`. */
  model?: ProjectModel;
  /** Decision records, as from `readDecisions`. */
  decisions?: readonly Decision[];
  /** Override for reproducible output in tests. @defaultValue now */
  generatedAt?: Date;
}

export function createManifest(options: CreateManifestOptions): Manifest {
  const { diagrams, title, generatorVersion, repository, system, history, model, decisions } =
    options;
  return {
    $schema: MANIFEST_SCHEMA_URL,
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    generator: { name: 'archtrail', version: generatorVersion },
    generatedAt: (options.generatedAt ?? new Date()).toISOString(),
    title,
    ...(repository && Object.keys(repository).length > 0 && { repository }),
    ...(system && { system }),
    diagrams: diagrams.map((diagram) => {
      const versions = history?.get(diagram.id);
      const latest = versions?.[0];
      const summary = model?.diagrams.get(diagram.id);
      return {
        id: diagram.id,
        title: diagram.title,
        format: diagram.format,
        path: diagram.path,
        category: diagram.category,
        page: `d/${diagram.id}.html`,
        ...diagram.metadata,
        ...(history && {
          history: {
            revisions: versions?.length ?? 0,
            ...(latest && {
              lastChanged: {
                commit: latest.commit,
                date: latest.date,
                author: latest.author,
                subject: latest.subject,
              },
            }),
          },
        }),
        ...(summary && { model: summary }),
      };
    }),
    ...(model && {
      elements: model.elements.map((element) => ({
        key: element.key,
        label: element.label,
        kind: element.kind,
        ...(element.technology !== undefined && { technology: element.technology }),
        ...(element.description !== undefined && { description: element.description }),
        ...(element.names.length > 0 && { names: element.names }),
        diagrams: element.occurrences.map(({ diagram, line }) => ({ id: diagram, line })),
      })),
      relations: model.relations.map((relation) => ({
        from: relation.from,
        to: relation.to,
        diagrams: relation.occurrences.map(({ diagram, ...rest }) => ({ id: diagram, ...rest })),
      })),
    }),
    ...(decisions && {
      decisions: decisions.map((decision) => ({
        id: decision.id,
        ...(decision.number !== undefined && { number: decision.number }),
        title: decision.title,
        ...(decision.status !== undefined && { status: decision.status }),
        ...(decision.date !== undefined && { date: decision.date }),
        ...(decision.deciders !== undefined && { deciders: decision.deciders }),
        path: decision.path,
        page: `adr/${decision.id}.html`,
        diagrams: decision.diagrams,
        ...(model && { elements: mentionedElements(decision, model.elements) }),
      })),
    }),
  };
}
