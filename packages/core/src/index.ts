export { agentsOf, type CommitPeople, KNOWN_AGENTS, type KnownAgent } from './agents.js';
export {
  CODEOWNERS_FILES,
  type CodeOwners,
  type CodeOwnersRule,
  findRepositoryRoot,
  ownersOf,
  parseCodeOwners,
  readCodeOwners,
  repoRelative,
} from './codeowners.js';
export { extractD2Model } from './d2.js';
export {
  DEFAULT_DECISION_DIRS,
  type Decision,
  mentionedElements,
  parseDecision,
  type ReadDecisionsOptions,
  readDecisions,
} from './decisions.js';
export {
  type ArchitectureDiff,
  type DiagramChangeStatus,
  type DiagramDiff,
  type DiagramMarks,
  type DiffElement,
  type DiffOptions,
  type DiffRelation,
  diagramMarks,
  diffArchitecture,
  type ElementChange,
  type FieldChange,
  isEmptyDiff,
  isEmptyModelDiff,
  type MarkKind,
  type ModelDiff,
  type RelationChange,
} from './diff.js';
export {
  type DiscoveredProject,
  type DiscoverOptions,
  discoverDiagrams,
  discoverProject,
  discoverProjectAtRevision,
  type RevisionOptions,
} from './discover.js';
export {
  type Box,
  type DrawioCell,
  type DrawioEdge,
  type DrawioLayout,
  type DrawioPage,
  type DrawioShape,
  type DrawioVertex,
  drawioCells,
  drawioLayout,
  drawioPages,
  extractDrawioModel,
  type Point,
} from './drawio.js';
export { extractModel } from './extract.js';
export {
  type Commit,
  changedFiles,
  type ListCommitsOptions,
  listCommits,
  mergeBase,
} from './git.js';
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
  EMPTY_IDENTITY,
  looksAlike,
  resolveKey,
} from './identity.js';
export {
  type ExpandedFile,
  expandIncludes,
  type IncludeFiles,
  type IncludeProblem,
  sourceOf,
} from './includes.js';
export {
  type CreateManifestOptions,
  createManifest,
  MANIFEST_SCHEMA_URL,
  MANIFEST_SCHEMA_VERSION,
  type Manifest,
  type ManifestDecision,
  type ManifestDiagram,
  type ManifestElement,
  type ManifestRelation,
} from './manifest.js';
export {
  METADATA_FIELDS,
  METADATA_FILES,
  type MetadataField,
} from './metadata.js';
export {
  type DiagramModel,
  ELEMENT_KINDS,
  type ElementKind,
  type ModelElement,
  type ModelRelation,
  type ModelResult,
  type SkippedStatement,
} from './model.js';
export { type Page, parsePage, type ReadPagesOptions, readPages } from './pages.js';
export { DEFAULT_CATEGORY, isDiagramFile, parseDiagramFile, toId } from './parse.js';
export {
  describeFileAccess,
  type FileAccess,
  type IncludePolicy,
  plantUmlFileAccess,
  standardLibraryTarget,
  useStandardLibrary,
} from './plantuml-includes.js';
export {
  buildProjectModel,
  type DiagramModelSummary,
  type ElementOccurrence,
  type ProjectElement,
  type ProjectModel,
  type ProjectRelation,
  type RelationOccurrence,
} from './project-model.js';
export { type RepositoryInfo, readRepositoryInfo, toWebUrl } from './repository.js';
export {
  extractStructurizrModel,
  isStructurizrWorkspace,
  parseStructurizr,
  resolveStructurizrView,
  type StructurizrElement,
  type StructurizrElementType,
  type StructurizrRelationship,
  StructurizrSyntaxError,
  type StructurizrView,
  type StructurizrViewContent,
  type StructurizrViewType,
  type StructurizrWorkspace,
  structurizrKind,
  structurizrToPlantuml,
  structurizrViews,
  structurizrViewTitle,
} from './structurizr.js';
export {
  BACKSTAGE_FILES,
  parseBackstageCatalog,
  type SystemFields,
  type SystemInfo,
} from './system.js';
export { findTicketKeys, isTicketKey, type TicketOptions, ticketUrl } from './tickets.js';
export {
  DIAGRAM_FORMATS,
  type DiagramFormat,
  type DiagramMetadata,
  type DiagramSource,
  type SourceSegment,
} from './types.js';
export {
  type IssueSeverity,
  type ValidateOptions,
  type ValidationIssue,
  validateDiagrams,
} from './validate.js';
