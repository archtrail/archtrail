import type { DiagramMarks, MarkKind } from '@archtrail/core';
import {
  type Box,
  boundingBox,
  classes,
  matrixAttribute,
  parseSvg,
  type SvgNode,
  screenMatrix,
  textContent,
  union,
  walk,
} from './svg-tree.js';

export type { DiagramMarks, MarkKind };

type ElementMark = DiagramMarks['elements'][number];
type RelationMark = DiagramMarks['relations'][number];

export interface MarkSvgOptions {
  /** Colour of the marks. @defaultValue `'#d23a26'` (Redline) */
  accent?: string;
  /** Paper the diagram is printed on, also used to fade what did not change. @defaultValue `'#ffffff'` */
  paper?: string;
  /** How much of the unchanged drawing still shows, from 0 to 1. @defaultValue `0.28` */
  ghost?: number;
  /** Prefix of the ids the marks add, unique per page when several SVGs share one. */
  idPrefix?: string;
}

export interface MarkSvgResult {
  svg: string;
  /** Marks that could not be found in the SVG; the diagram still shows the others. */
  missed: DiagramMarks;
}

const TAGS: Record<MarkKind, string> = { added: 'NEW', changed: 'CHANGED', removed: 'REMOVED' };
const FRAME_PADDING = 6;
const TAG_HEIGHT = 15;
/** Drawings wider than this are scaled down when shown; marks grow to match. */
const SCALE_FROM = 800;

/**
 * Marks changed elements and relations on a rendered diagram, in the "ghosted print"
 * style: everything that did not change fades towards the paper; added elements get a
 * solid frame tagged NEW, changed ones a dashed frame tagged CHANGED, removed ones a
 * hatched frame tagged REMOVED. Relations are redrawn in the accent colour, dashed when
 * changed. One colour only: the kind of change is told by shape and word.
 *
 * Works on SVG from PlantUML (ids `elem_…`, or `data-qualified-name` in newer versions),
 * Mermaid (node and edge ids, sequence `data-*` attributes) and draw.io (`data-cell-id`),
 * and falls back to finding an element by its label. With no marks, only the paper is added.
 */
export function markSvg(
  svg: string,
  marks: DiagramMarks,
  options: MarkSvgOptions = {},
): MarkSvgResult {
  const accent = options.accent ?? '#d23a26';
  const paper = options.paper ?? '#ffffff';
  const ghost = options.ghost ?? 0.28;
  const prefix = options.idPrefix ?? 'archtrail-diff';
  const root = parseSvg(svg);
  const nodes = [...walk(root)];
  const missed: DiagramMarks = { elements: [], relations: [] };
  const viewBox = readViewBox(root) ??
    union([boundingBox(root)]) ?? { x: 0, y: 0, width: 0, height: 0 };
  // Wide drawings are shown scaled down: grow the marks with them, so tags stay readable.
  const scale = viewBox.width > SCALE_FROM ? viewBox.width / SCALE_FROM : 1;

  const frames: { box: Box; kind: MarkKind }[] = [];
  for (const mark of marks.elements) {
    const found = findElement(nodes, mark);
    const boxes = found.map(boundingBox).filter((box): box is Box => box !== undefined);
    if (boxes.length === 0) missed.elements.push(mark);
    for (const box of boxes) frames.push({ box: pad(box, FRAME_PADDING * scale), kind: mark.kind });
  }

  const strokes: string[] = [];
  const strokeBoxes: Box[] = [];
  // Labels of marked relations stay sharp: holes in the ghosting, without a frame.
  const labelBoxes: Box[] = [];
  for (const mark of marks.relations) {
    const found = findRelation(nodes, mark);
    if (!found) {
      missed.relations.push(mark);
      continue;
    }
    strokes.push(...redraw(found, mark.kind, accent));
    for (const label of relationLabels(nodes, found)) {
      const box = boundingBox(label);
      if (box) labelBoxes.push(pad(box, 2 * scale));
    }
    const box = boundingBox(found);
    if (box) strokeBoxes.push(box);
  }

  const tagBoxes = frames.map(({ box, kind }) => tagBox(box, kind, scale));
  const canvas =
    union([viewBox, ...frames.map((f) => f.box), ...tagBoxes, ...strokeBoxes]) ?? viewBox;

  const paperRect = `<rect class="archtrail-paper" ${rectAttrs(canvas)} fill="${paper}"/>`;
  const hasMarks = frames.length > 0 || strokes.length > 0;
  const overlay = hasMarks
    ? [
        `<g class="archtrail-diff" pointer-events="none">`,
        '<defs>',
        `<mask id="${prefix}-ghost" maskUnits="userSpaceOnUse" ${rectAttrs(canvas)}>`,
        `<rect ${rectAttrs(canvas)} fill="#fff"/>`,
        ...[...frames.map(({ box }) => box), ...labelBoxes].map(
          (box) => `<rect ${rectAttrs(box)} fill="#000"/>`,
        ),
        '</mask>',
        `<pattern id="${prefix}-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">`,
        `<line x1="0" y1="0" x2="0" y2="6" stroke="${accent}" stroke-width="1.4" stroke-opacity="0.55"/>`,
        '</pattern>',
        '</defs>',
        `<rect ${rectAttrs(canvas)} fill="${paper}" fill-opacity="${round(1 - ghost)}" mask="url(#${prefix}-ghost)"/>`,
        ...strokes,
        ...frames.map(({ box, kind }) => frame(box, kind, accent, prefix, scale)),
        ...frames.map(({ kind }, i) => tag(tagBoxes[i] as Box, TAGS[kind], accent, scale)),
        '</g>',
      ].join('')
    : '';

  // Insert from the end, so earlier offsets stay valid.
  const closing = svg.lastIndexOf('</svg>');
  let result = `${svg.slice(0, closing)}${overlay}${svg.slice(closing)}`;
  result = `${result.slice(0, root.contentStart)}${paperRect}${result.slice(root.contentStart)}`;
  if (!sameBox(canvas, viewBox)) {
    result = `${result.slice(0, root.start)}${resizedStartTag(root, viewBox, canvas)}${result.slice(root.contentStart)}`;
  }
  return { svg: result, missed };
}

// ---------------------------------------------------------------------------- finding

const SHAPES = new Set(['rect', 'ellipse', 'circle', 'polygon', 'path']);

function findElement(nodes: readonly SvgNode[], mark: ElementMark): SvgNode[] {
  const id = mark.id;
  const ids = plantumlIds(id);
  const byId = nodes.filter((node) => {
    const a = node.attrs;
    const cls = classes(node);
    if (ids.some((each) => a.id === `elem_${each}` || a.id === `cluster_${each}`)) return true; // PlantUML
    // PlantUML 1.2025: C4 and other shapes drawn without a qualified name.
    if (
      cls.includes('entity') &&
      a['data-entity'] !== undefined &&
      ids.includes(a['data-entity'])
    ) {
      return true;
    }
    if (a['data-cell-id'] === id && cls.includes('node')) return true; // draw.io
    if (d2Ids(node).includes(id)) return true; // D2
    const qualified = a['data-qualified-name'];
    if (
      qualified !== undefined &&
      (qualified === id || qualified.endsWith(`.${id}`)) &&
      cls.some((c) => ['entity', 'cluster', 'participant-head', 'participant-tail'].includes(c))
    ) {
      return true; // PlantUML 1.2023 and later
    }
    if (
      a['data-participant'] !== undefined &&
      ids.includes(a['data-participant']) &&
      cls.some((c) => c === 'participant-head' || c === 'participant-tail')
    ) {
      return true; // PlantUML 1.2025 sequence participant, by alias
    }
    if (cls.includes('node') && a.id !== undefined && idEndsWith(a.id, `flowchart-${id}-`, true)) {
      return true; // Mermaid flowchart node
    }
    if (cls.includes('cluster') && a.id !== undefined && (a.id === id || a.id.endsWith(`-${id}`))) {
      return true; // Mermaid subgraph
    }
    if (node.name === 'rect' && cls.includes('actor') && a.name === id) return true; // Mermaid sequence
    return false;
  });
  if (byId.length > 0) return byId;
  return findByLabel(nodes, mark.label);
}

const D2_IDS = new WeakMap<SvgNode, string[]>();

/**
 * The ids D2 gives a shape or a connection: each one's absolute id, base64-encoded as a
 * class name (`cloud.api`, `(a -> b)[0]`), with HTML entities in it escaped.
 */
function d2Ids(node: SvgNode): string[] {
  let ids = D2_IDS.get(node);
  if (ids === undefined) {
    ids = [];
    for (const name of classes(node)) {
      if (name.length < 4 || name.length % 4 !== 0 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(name)) {
        continue;
      }
      const text = Buffer.from(
        name,
        name.includes('-') || name.includes('_') ? 'base64url' : 'base64',
      ).toString('utf8');
      // Not an encoded id: a class name that only looks like base64 decodes to bytes.
      if ([...text].some((char) => char < ' ' || char === '\ufffd')) continue;
      ids.push(decodeEntities(text));
    }
    D2_IDS.set(node, ids);
  }
  return ids;
}

/** The ends of a D2 connection id, `scope.(a -> b)[0]`, as absolute ids, arrow followed. */
function d2Edge(id: string): { from: string; to: string } | undefined {
  const match = /^(?:(.*)\.)?\((.+?) (<->|->|<-|--) (.+?)\)\[\d+\]$/.exec(id);
  if (!match) return undefined;
  const scope = match[1] ? `${match[1]}.` : '';
  const left = `${scope}${match[2]}`;
  const right = `${scope}${match[4]}`;
  return match[3] === '<-' ? { from: right, to: left } : { from: left, to: right };
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * The ids PlantUML may give an element: its own, and the one archtrail writes for a
 * Structurizr identifier (`shop.api` becomes `shop_api`).
 */
function plantumlIds(id: string): string[] {
  const plain = id.replace(/[^A-Za-z0-9_]/g, '_');
  return plain === id ? [id] : [id, plain];
}

/** `id` ends with `<part><digits>`, after a prefix separated by `-` or at the start. */
function idEndsWith(id: string, part: string, digits: boolean): boolean {
  const at = id.lastIndexOf(part);
  if (at < 0 || (at > 0 && id[at - 1] !== '-')) return false;
  const rest = id.slice(at + part.length);
  return digits ? /^\d+$/.test(rest) : rest === '';
}

/** Elements drawing `label` as text: the shape around the text, or the text alone. */
function findByLabel(nodes: readonly SvgNode[], label: string): SvgNode[] {
  const wanted = normalize(label);
  if (!wanted) return [];
  const results: SvgNode[] = [];
  for (const node of nodes) {
    if (node.name !== 'text' && node.name !== 'foreignObject') continue;
    if (normalize(textContent(node)) !== wanted) continue;
    const container = labelledContainer(node);
    if (container && !results.includes(container)) results.push(container);
  }
  return results;
}

function labelledContainer(text: SvgNode): SvgNode {
  // A group that is clearly one element: Mermaid node, PlantUML entity.
  for (let each = text.parent; each && each.name !== 'svg'; each = each.parent) {
    const cls = classes(each);
    if (
      cls.some((c) => ['node', 'entity', 'cluster', 'participant', 'actor'].includes(c)) ||
      each.attrs.id?.startsWith('elem_')
    ) {
      return each;
    }
  }
  // Otherwise the shape just before the text that contains it, as PlantUML draws boxes.
  const siblings = text.parent?.children ?? [];
  const textBox = boundingBox(text);
  if (!textBox) return text;
  const cx = textBox.x + textBox.width / 2;
  const cy = textBox.y + textBox.height / 2;
  for (let i = siblings.indexOf(text) - 1; i >= 0 && i >= siblings.indexOf(text) - 4; i--) {
    const sibling = siblings[i] as SvgNode;
    if (!SHAPES.has(sibling.name)) continue;
    const box = boundingBox(sibling);
    if (box && cx >= box.x && cx <= box.x + box.width && cy >= box.y && cy <= box.y + box.height) {
      return { ...sibling, children: [sibling, text], name: 'g', attrs: {} };
    }
  }
  return text;
}

function findRelation(nodes: readonly SvgNode[], mark: RelationMark): SvgNode | undefined {
  const candidates: SvgNode[] = [];
  // PlantUML 1.2023 and later: links and messages name the entities they join.
  const names = new Map<string, string>();
  for (const node of nodes) {
    const name = node.attrs['data-qualified-name'];
    if (name === undefined) continue;
    for (const key of [node.attrs.id, node.attrs['data-entity-uid']]) {
      if (key !== undefined && !names.has(key)) names.set(key, name);
    }
  }
  const is = (name: string | undefined, id: string) =>
    name !== undefined && (name === id || name.endsWith(`.${id}`));
  // Without qualified names (C4 macros), links name the entities by their alias.
  const isEntity = (entity: string | undefined, id: string) =>
    entity !== undefined &&
    (names.has(entity) ? is(names.get(entity), id) : plantumlIds(id).includes(entity));

  for (const node of nodes) {
    const a = node.attrs;
    const cls = classes(node);
    if (
      (cls.includes('link') || cls.includes('message')) &&
      a['data-entity-1'] !== undefined &&
      isEntity(a['data-entity-1'], mark.from) &&
      isEntity(a['data-entity-2'], mark.to)
    ) {
      candidates.push(node);
    } else if (
      // PlantUML 1.2025 sequence diagrams: messages name their participants by alias.
      cls.includes('message') &&
      a['data-participant-1'] !== undefined &&
      plantumlIds(mark.from).includes(a['data-participant-1']) &&
      a['data-participant-2'] !== undefined &&
      plantumlIds(mark.to).includes(a['data-participant-2'])
    ) {
      candidates.push(node);
    } else if (
      a['data-cell-id'] !== undefined &&
      a['data-from'] === mark.from &&
      a['data-to'] === mark.to
    ) {
      candidates.push(node); // draw.io, as archtrail draws it
    } else if (
      d2Ids(node).some((id) => {
        const edge = d2Edge(id);
        return edge !== undefined && edge.from === mark.from && edge.to === mark.to;
      })
    ) {
      candidates.push(node); // D2
    } else if (
      plantumlIds(mark.from).some((from) =>
        plantumlIds(mark.to).some((to) => a.id === `link_${from}_${to}`),
      )
    ) {
      candidates.push(node); // older PlantUML
    } else if (
      a['data-et'] === 'message' &&
      a['data-from'] === mark.from &&
      a['data-to'] === mark.to
    ) {
      candidates.push(node); // Mermaid sequence
    } else if (
      (a['data-et'] === 'edge' || cls.includes('flowchart-link')) &&
      isMermaidEdge(a['data-id'] ?? a.id ?? '', mark.from, mark.to)
    ) {
      candidates.push(node); // Mermaid flowchart
    }
  }
  return candidates[mark.occurrence ?? 0];
}

/**
 * The text of a relation: inside its group (PlantUML, draw.io, D2), or a label Mermaid
 * draws apart and ties to the edge by its id.
 */
function relationLabels(nodes: readonly SvgNode[], relation: SvgNode): SvgNode[] {
  const inside = [...walk(relation)].filter(
    (node) => node.name === 'text' || node.name === 'foreignObject',
  );
  const id = relation.attrs['data-id'] ?? relation.attrs.id;
  if (id === undefined) return inside;
  const apart = nodes.filter(
    (node) => node !== relation && node.attrs['data-id'] === id && classes(node).includes('label'),
  );
  return [...inside, ...apart];
}

function isMermaidEdge(id: string, from: string, to: string): boolean {
  // `L_from_to_0` (Mermaid 11 and later) or `L-from-to-0`, possibly after an SVG id prefix.
  return idEndsWith(id, `L_${from}_${to}_`, true) || idEndsWith(id, `L-${from}-${to}-`, true);
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

// ---------------------------------------------------------------------------- drawing

/** The lines and arrowheads of a relation, redrawn in the accent colour. */
function redraw(node: SvgNode, kind: MarkKind, accent: string): string[] {
  const dash = kind === 'changed' ? ' stroke-dasharray="6 4"' : '';
  const out: string[] = [];
  for (const each of walk(node)) {
    const transform = matrixAttribute(screenMatrix(each));
    const t = transform ? ` transform="${transform}"` : '';
    const a = each.attrs;
    if (each.name === 'path' && a.d) {
      out.push(
        `<path d="${attr(a.d)}"${t} fill="none" stroke="${accent}" stroke-width="2.2"${dash}/>`,
      );
    } else if (each.name === 'line') {
      const coords = ['x1', 'y1', 'x2', 'y2'].map((k) => `${k}="${attr(a[k] ?? '0')}"`).join(' ');
      out.push(`<line ${coords}${t} stroke="${accent}" stroke-width="2.2"${dash}/>`);
    } else if (each.name === 'polyline' && a.points) {
      out.push(
        `<polyline points="${attr(a.points)}"${t} fill="none" stroke="${accent}" stroke-width="2.2"${dash}/>`,
      );
    } else if (each.name === 'polygon' && a.points) {
      out.push(`<polygon points="${attr(a.points)}"${t} fill="${accent}" stroke="${accent}"/>`);
    }
  }
  return out;
}

function frame(box: Box, kind: MarkKind, accent: string, prefix: string, scale: number): string {
  const fill = kind === 'removed' ? `url(#${prefix}-hatch)` : 'none';
  const dash =
    kind === 'changed' ? ` stroke-dasharray="${round(6 * scale)} ${round(4 * scale)}"` : '';
  return `<rect ${rectAttrs(box)} fill="${fill}" stroke="${accent}" stroke-width="${round(2 * scale)}"${dash}/>`;
}

function tagBox(box: Box, kind: MarkKind, scale: number): Box {
  const width = (TAGS[kind].length * 7 + 10) * scale;
  const height = TAG_HEIGHT * scale;
  return { x: box.x - scale, y: box.y - height, width, height };
}

function tag(box: Box, text: string, accent: string, scale: number): string {
  const length = text.length * 7 * scale;
  return (
    `<rect ${rectAttrs(box)} fill="${accent}"/>` +
    `<text x="${round(box.x + 5 * scale)}" y="${round(box.y + 11 * scale)}" textLength="${round(length)}" lengthAdjust="spacingAndGlyphs" ` +
    `font-family="Archivo, 'Arial Narrow', Arial, sans-serif" font-size="${round(10 * scale)}" font-weight="700" ` +
    `fill="#fff">${text}</text>`
  );
}

function pad(box: Box, by: number): Box {
  return { x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 };
}

function rectAttrs(box: Box): string {
  return `x="${round(box.x)}" y="${round(box.y)}" width="${round(box.width)}" height="${round(box.height)}"`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function attr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

// ---------------------------------------------------------------------------- canvas

function readViewBox(root: SvgNode): Box | undefined {
  const values = (root.attrs.viewBox ?? '').split(/[\s,]+/).map(Number);
  if (values.length !== 4 || values.some((v) => !Number.isFinite(v))) return undefined;
  const [x, y, width, height] = values as [number, number, number, number];
  return { x, y, width, height };
}

function sameBox(a: Box, b: Box): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** The root start tag with a larger view box, and pixel sizes grown to match. */
function resizedStartTag(root: SvgNode, from: Box, to: Box): string {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const grow = (value: string, scale: number) =>
    value.replace(
      /^([\d.]+)(px)?$/,
      (_, n: string, unit = '') => `${round(Number(n) * scale)}${unit}`,
    );
  const attrs: Record<string, string> = {
    ...root.attrs,
    viewBox: `${round(to.x)} ${round(to.y)} ${round(to.width)} ${round(to.height)}`,
  };
  if (attrs.width) attrs.width = grow(attrs.width, sx);
  if (attrs.height) attrs.height = grow(attrs.height, sy);
  if (attrs.style) {
    attrs.style = attrs.style.replace(
      /((?:max-)?width|height):\s*([\d.]+)px/g,
      (_, prop: string, n: string) =>
        `${prop}:${round(Number(n) * (prop === 'height' ? sy : sx))}px`,
    );
  }
  const serialized = Object.entries(attrs)
    .map(([name, value]) => ` ${name}="${attr(value)}"`)
    .join('');
  return `<${root.name}${serialized}>`;
}
