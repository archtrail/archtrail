import type { DiagramVersion } from './history.js';
import type { RepositoryInfo } from './repository.js';
import type { DiagramFormat, DiagramSource } from './types.js';

/**
 * Version of the `architecture.json` format. Raised only for changes that break
 * readers; new optional fields keep the version. Readers should reject versions
 * they do not know.
 */
export const MANIFEST_SCHEMA_VERSION = 1;

/**
 * `architecture.json`: a machine-readable description of a repository's diagrams,
 * written next to the site. The hub collects these from many repositories.
 */
export interface Manifest {
  schemaVersion: typeof MANIFEST_SCHEMA_VERSION;
  generator: { name: 'archtrail'; version: string };
  /** ISO 8601 time the manifest was written. */
  generatedAt: string;
  title: string;
  repository?: RepositoryInfo;
  diagrams: ManifestDiagram[];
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
}

export interface CreateManifestOptions {
  diagrams: readonly DiagramSource[];
  title: string;
  /** Version of the tool writing the manifest. */
  generatorVersion: string;
  repository?: RepositoryInfo;
  /** Versions per diagram id, newest first, as from `readDiagramHistory`. */
  history?: ReadonlyMap<string, readonly DiagramVersion[]>;
  /** Override for reproducible output in tests. @defaultValue now */
  generatedAt?: Date;
}

export function createManifest(options: CreateManifestOptions): Manifest {
  const { diagrams, title, generatorVersion, repository, history } = options;
  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    generator: { name: 'archtrail', version: generatorVersion },
    generatedAt: (options.generatedAt ?? new Date()).toISOString(),
    title,
    ...(repository && Object.keys(repository).length > 0 && { repository }),
    diagrams: diagrams.map((diagram) => {
      const versions = history?.get(diagram.id);
      const latest = versions?.[0];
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
      };
    }),
  };
}
