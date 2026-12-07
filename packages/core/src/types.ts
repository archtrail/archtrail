/** Diagram languages archtrail understands. */
/**
 * The diagram formats this version reads. The list may grow in a minor release (D2,
 * Structurizr): readers of `architecture.json` must accept formats they do not know.
 */
export const DIAGRAM_FORMATS = ['mermaid', 'plantuml', 'drawio'] as const;

export type DiagramFormat = (typeof DIAGRAM_FORMATS)[number];

/** A single diagram found in a source tree, before rendering. */
export interface DiagramSource {
  /**
   * Stable, URL-safe identifier derived from the file path. For Markdown files with
   * several diagrams, the second and later blocks get a `-2`, `-3`, ... suffix so that
   * adding a block never changes the id of the first one.
   */
  id: string;
  /** Human-readable title. */
  title: string;
  format: DiagramFormat;
  /** Path of the source file relative to the scanned root, always with forward slashes. */
  path: string;
  /** First directory under the scanned root, or `"general"` for top-level files. */
  category: string;
  /** Diagram code without Markdown fences, with `\n` line endings. */
  code: string;
  /**
   * Line of the source file where `code` starts, counting from 1. Points inside the
   * Markdown fence for diagrams in Markdown files.
   */
  line?: number;
  /** Owner, domain and tags, from `architecture.yml` files or Markdown front matter. */
  metadata?: DiagramMetadata;
}

/** Who owns a diagram and how it is classified. Every field is optional. */
export interface DiagramMetadata {
  /** Team or person responsible, e.g. `payments-team`. */
  owner?: string;
  /** Business or technical domain, e.g. `payments`. */
  domain?: string;
  tags?: string[];
}
