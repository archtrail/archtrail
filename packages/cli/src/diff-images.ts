import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type ArchitectureDiff,
  type DiagramSource,
  diagramMarks,
  type ElementIdentity,
} from '@archtrail/core';
import {
  type DiagramRenderer,
  drawioRenderer,
  markSvg,
  structurizrRenderer,
} from '@archtrail/viewer';
import type { CliIo } from './io.js';
import { PLANTUML_SKIPPED } from './options.js';

/** Image files written for one diagram, relative to the images directory. */
export interface DiagramImages {
  before?: string;
  after?: string;
}

export interface DiffImageOptions {
  dir: string;
  base: readonly DiagramSource[];
  head: readonly DiagramSource[];
  identity: ElementIdentity;
  plantuml: DiagramRenderer | undefined;
  mermaid: DiagramRenderer | undefined;
  /** Renders D2; omitted, D2 diagrams get no images. */
  d2?: DiagramRenderer | undefined;
  /** Colour of the marks. */
  accent?: string;
}

/**
 * Renders every changed diagram as it was (`<id>.before.svg`) and as it is
 * (`<id>.after.svg`), marked in the ghosted-print style: removals on the before image,
 * additions and changes on the after image. A new diagram only has an after image, a
 * deleted one only a before image. Diagrams that cannot be rendered are skipped with a
 * warning; the diff itself never fails because of an image.
 *
 * @returns The images written, by diagram id.
 */
export async function writeDiffImages(
  diff: ArchitectureDiff,
  options: DiffImageOptions,
  io: CliIo,
): Promise<Map<string, DiagramImages>> {
  await mkdir(options.dir, { recursive: true });
  const baseById = new Map(options.base.map((d) => [d.id, d]));
  const headById = new Map(options.head.map((d) => [d.id, d]));
  const written = new Map<string, DiagramImages>();
  const warned = new Set<string>();
  const drawio = drawioRenderer();
  const structurizr = options.plantuml && structurizrRenderer(options.plantuml);

  for (const diagram of diff.diagrams) {
    const before = baseById.get(diagram.id);
    const after = headById.get(diagram.id);
    const marks = diagramMarks(diagram, before, after, { identity: options.identity });
    const images: DiagramImages = {};

    for (const [side, source, sideMarks] of [
      ['before', before, marks.before],
      ['after', after, marks.after],
    ] as const) {
      if (!source) continue;
      const renderer =
        source.format === 'drawio'
          ? drawio
          : source.format === 'plantuml'
            ? options.plantuml
            : source.format === 'structurizr'
              ? structurizr
              : source.format === 'd2'
                ? options.d2
                : options.mermaid;
      if (!renderer) {
        if (!warned.has(source.format)) {
          warned.add(source.format);
          io.stderr(
            source.format === 'plantuml' || source.format === 'structurizr'
              ? `warning: no images of ${source.format === 'plantuml' ? 'PlantUML diagrams' : 'Structurizr views'}. ${PLANTUML_SKIPPED}`
              : source.format === 'd2'
                ? 'warning: no images of D2 diagrams.'
                : 'warning: no images of Mermaid diagrams: they need --plantuml-jar (a browser renders Mermaid next to it) or --kroki.',
          );
        }
        continue;
      }

      let svg: string;
      try {
        svg = await renderer.render(source.code);
      } catch (error) {
        io.stderr(
          `warning: ${source.path}: cannot render the ${side} version: ${(error as Error).message}`,
        );
        continue;
      }
      const result = markSvg(svg, sideMarks, {
        idPrefix: `archtrail-${side}`,
        ...(options.accent && { accent: options.accent }),
      });
      const missed = [
        ...result.missed.elements.map((e) => e.label),
        ...result.missed.relations.map((r) => `${r.from} → ${r.to}`),
      ];
      if (missed.length > 0) {
        io.stderr(
          `warning: ${source.path}: not marked on the ${side} image, not found in the rendered diagram: ${missed.join(', ')}`,
        );
      }
      const file = `${diagram.id}.${side}.svg`;
      await writeFile(join(options.dir, file), result.svg);
      images[side] = file;
    }
    if (images.before || images.after) written.set(diagram.id, images);
  }
  return written;
}
