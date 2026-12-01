export {
  type DiscoveredProject,
  type DiscoverOptions,
  discoverDiagrams,
  discoverProject,
} from './discover.js';
export { extractModel } from './extract.js';
export { compileIgnore } from './glob.js';
export {
  type DiagramHistory,
  type DiagramVersion,
  type HistoryOptions,
  type HistoryStatus,
  readDiagramHistory,
} from './history.js';
export {
  type ElementIdentity,
  type ElementsConfig,
  looksAlike,
  resolveKey,
} from './identity.js';
export {
  type CreateManifestOptions,
  createManifest,
  MANIFEST_SCHEMA_VERSION,
  type Manifest,
  type ManifestDiagram,
} from './manifest.js';
export {
  METADATA_FIELDS,
  METADATA_FILES,
  type MetadataField,
} from './metadata.js';
export type {
  DiagramModel,
  ElementKind,
  ModelElement,
  ModelRelation,
  ModelResult,
  SkippedStatement,
} from './model.js';
export { DEFAULT_CATEGORY, isDiagramFile, parseDiagramFile, toId } from './parse.js';
export { type RepositoryInfo, readRepositoryInfo, toWebUrl } from './repository.js';
export type { DiagramFormat, DiagramMetadata, DiagramSource } from './types.js';
export {
  type IssueSeverity,
  type ValidateOptions,
  type ValidationIssue,
  validateDiagrams,
} from './validate.js';
