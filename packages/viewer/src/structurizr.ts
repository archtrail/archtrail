import { structurizrToPlantuml } from '@archtrail/core';
import type { DiagramRenderer } from './plantuml.js';

/** Bumped when the C4-PlantUML that views are drawn as changes, so cached images are redrawn. */
const DRAWING_VERSION = 1;

/**
 * Renders Structurizr DSL views with a PlantUML renderer: each view is drawn as
 * C4-PlantUML (`structurizrToPlantuml`), so a local jar or Kroki draws it like any other
 * PlantUML diagram.
 */
export function structurizrRenderer(plantuml: DiagramRenderer): DiagramRenderer {
  const cacheKey = plantuml.cacheKey?.bind(plantuml);
  return {
    name: `Structurizr (${plantuml.name})`,
    render: async (code) => plantuml.render(structurizrToPlantuml(code)),
    ...(cacheKey && {
      cacheKey: async () => `structurizr-${DRAWING_VERSION}:${await cacheKey()}`,
    }),
  };
}
