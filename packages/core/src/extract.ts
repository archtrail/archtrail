import { extractD2Model } from './d2.js';
import { extractDrawioModel } from './drawio.js';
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
  diagram: Pick<DiagramSource, 'format' | 'code' | 'line'>,
): ModelResult {
  const firstLine = diagram.line ?? 1;
  if (diagram.format === 'mermaid') return extractMermaidModel(diagram.code, firstLine);
  if (diagram.format === 'drawio') return extractDrawioModel(diagram.code, firstLine);
  if (diagram.format === 'd2') return extractD2Model(diagram.code, firstLine);
  if (diagram.format === 'structurizr') return extractStructurizrModel(diagram.code, firstLine);
  return extractPlantumlModel(diagram.code, firstLine);
}
