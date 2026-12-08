import { type DiagramSource, isDiagramFile, parseDiagramFile } from '@archtrail/core';

export { isDiagramFile };

/** The diagrams in a file, with ids and titles as on the site. */
export function diagramsOf(path: string, text: string): DiagramSource[] {
  return parseDiagramFile(path, text);
}

/**
 * The diagram the cursor is in: in a Markdown file or a multi-page file, the last one that
 * starts at or before the cursor; otherwise the first.
 *
 * @param line - The cursor's line, counting from 1.
 */
export function diagramAt(
  diagrams: readonly DiagramSource[],
  line: number,
): DiagramSource | undefined {
  let found = diagrams[0];
  for (const diagram of diagrams) {
    if ((diagram.line ?? 1) <= line) found = diagram;
  }
  return found;
}
