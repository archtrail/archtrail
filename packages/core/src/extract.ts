import { extractD2Model } from './d2.js';
import { extractDrawioModel } from './drawio.js';
import { sourceOf } from './includes.js';
import { extractMermaidModel } from './mermaid-model.js';
import type { ModelResult } from './model.js';
import { extractPlantumlModel } from './plantuml-model.js';
import { extractStructurizrModel } from './structurizr.js';
import type { DiagramSource } from './types.js';

/**
 * Extracts elements and relations from a diagram written in the supported syntax
 * subset (docs/guide/reference/supported-syntax.md). Diagrams outside the subset still render; they
 * just have no model, and the result says why.
 */
export function extractModel(
  diagram: Pick<DiagramSource, 'format' | 'code' | 'line'> &
    Partial<Pick<DiagramSource, 'path' | 'sources'>>,
): ModelResult {
  if (!diagram.sources) return extractFrom(diagram, diagram.line ?? 1);
  // Lines of the code first, then where they are: an element from an included file
  // points at the `!include` that brings it in; a skipped statement at its own line there.
  const result = extractFrom(diagram, 1);
  if (!result.supported) return result;
  const at = (line: number) => sourceOf({ path: diagram.path ?? '', ...diagram }, line);
  const ownLine = (line: number) => {
    const source = at(line);
    return source.via ?? source.line;
  };
  const { elements, relations, skipped } = result.model;
  return {
    supported: true,
    model: {
      elements: elements.map((element) => ({ ...element, line: ownLine(element.line) })),
      relations: relations.map((relation) => ({ ...relation, line: ownLine(relation.line) })),
      skipped: skipped.map((statement) => {
        const source = at(statement.line);
        return {
          ...statement,
          line: source.line,
          ...(source.via !== undefined && { path: source.path }),
        };
      }),
    },
  };
}

function extractFrom(
  diagram: Pick<DiagramSource, 'format' | 'code'>,
  firstLine: number,
): ModelResult {
  if (diagram.format === 'mermaid') return extractMermaidModel(diagram.code, firstLine);
  if (diagram.format === 'drawio') return extractDrawioModel(diagram.code, firstLine);
  if (diagram.format === 'd2') return extractD2Model(diagram.code, firstLine);
  if (diagram.format === 'structurizr') return extractStructurizrModel(diagram.code, firstLine);
  return extractPlantumlModel(diagram.code, firstLine);
}
