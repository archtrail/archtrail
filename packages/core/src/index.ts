export {
  type DiscoveredProject,
  type DiscoverOptions,
  discoverDiagrams,
  discoverProject,
} from './discover.js';
export { compileIgnore } from './glob.js';
export {
  type DiagramHistory,
  type DiagramVersion,
  type HistoryOptions,
  type HistoryStatus,
  readDiagramHistory,
} from './history.js';
export {
  METADATA_FIELDS,
  METADATA_FILES,
  type MetadataField,
} from './metadata.js';
export { DEFAULT_CATEGORY, isDiagramFile, parseDiagramFile, toId } from './parse.js';
export type { DiagramFormat, DiagramMetadata, DiagramSource } from './types.js';
export {
  type IssueSeverity,
  type ValidateOptions,
  type ValidationIssue,
  validateDiagrams,
} from './validate.js';
