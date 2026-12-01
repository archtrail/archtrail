/** Diagram languages archtrail understands. */
export type DiagramFormat = 'mermaid' | 'plantuml';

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
}
