import { inflateRawSync } from 'node:zlib';
import { cleanLabel, type ElementKind, ModelBuilder, type ModelResult } from './model.js';

/**
 * draw.io (diagrams.net) files: `.drawio` XML and `.drawio.svg` pictures with the diagram
 * inside. See docs/guide/reference/supported-syntax.md.
 */

/** One page of a draw.io file. */
export interface DrawioPage {
  /** Page name, as shown on the tabs in draw.io. */
  name?: string;
  /** The page's `<mxGraphModel>` XML, uncompressed. */
  xml: string;
  /**
   * Line of the given code where `xml` starts. Absent when the XML was compressed or
   * embedded in an SVG: its lines are not lines of the file.
   */
  line?: number;
}

/**
 * The pages of a draw.io file: an `<mxfile>`, a single `<mxGraphModel>`, or an SVG
 * exported by draw.io with the diagram in its `content` attribute. Compressed pages are
 * uncompressed.
 *
 * @throws When the code holds no draw.io diagram, or a page cannot be uncompressed.
 */
export function drawioPages(code: string): DrawioPage[] {
  let source = code;
  let embedded = false;
  let root = parseXml(source);
  const svg = root.children.find((node) => node.name === 'svg');
  if (!svg) checkClosed(root);
  if (svg) {
    const content = svg.attrs.content;
    if (content === undefined || !content.includes('<')) {
      throw new Error(
        'This SVG has no draw.io diagram inside. Export it from draw.io with "Include a copy of my diagram".',
      );
    }
    source = content;
    embedded = true;
    root = parseXml(source);
    checkClosed(root);
  }

  const lineOf = (node: XmlNode) => (embedded ? {} : { line: node.line });
  const model = find(root, 'mxGraphModel', 1);
  if (model) return [{ xml: source.slice(model.start, model.end), ...lineOf(model) }];

  const file = find(root, 'mxfile', 1);
  const diagrams = file
    ? file.children.filter((node) => node.name === 'diagram')
    : root.children.filter((node) => node.name === 'diagram');
  if (diagrams.length === 0) {
    throw new Error('No draw.io diagram found: the file has no <mxfile> or <mxGraphModel>.');
  }
  return diagrams.map((diagram) => {
    const name = diagram.attrs.name;
    const named = name !== undefined && name !== '' ? { name } : {};
    const inline = diagram.children.find((node) => node.name === 'mxGraphModel');
    if (inline) return { ...named, xml: source.slice(inline.start, inline.end), ...lineOf(inline) };
    const text = diagram.text.trim();
    return { ...named, xml: text === '' ? '<mxGraphModel/>' : inflate(text, name) };
  });
}

/** A file cut off or broken by hand leaves elements open; drawing it would lose them silently. */
function checkClosed(root: XmlNode): void {
  if (root.unclosed) {
    throw new Error(
      `The draw.io file is incomplete: <${root.unclosed.name}> on line ${root.unclosed.line} is never closed.`,
    );
  }
}

/** draw.io compresses a page as base64 of raw deflate of the URI-encoded XML. */
function inflate(text: string, page: string | undefined): string {
  let xml: string;
  try {
    xml = inflateRawSync(Buffer.from(text, 'base64')).toString('utf8');
  } catch (error) {
    throw new Error(
      `Cannot uncompress the draw.io page${page ? ` "${page}"` : ''}: ${(error as Error).message}`,
    );
  }
  try {
    return decodeURIComponent(xml);
  } catch {
    return xml; // Old files are not URI-encoded.
  }
}

// ---------------------------------------------------------------------------- cells

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  width: number;
  height: number;
}

/** A shape, text or arrow on a draw.io page. */
export interface DrawioCell {
  id: string;
  parent?: string;
  /** The label as plain text, without HTML. */
  label: string;
  /** Style entries (`rounded=1`), plus bare names (`ellipse`, `text`) with the value `''`. */
  style: ReadonlyMap<string, string>;
  vertex: boolean;
  edge: boolean;
  source?: string;
  target?: string;
  /** Position and size, relative to the parent cell when it is a shape. */
  geometry?: Box & { relative: boolean };
  sourcePoint?: Point;
  targetPoint?: Point;
  /** Waypoints of an arrow, relative to its parent like `geometry`. */
  points: Point[];
  /** Line in the page XML, counting from 1. */
  line: number;
}

/** Reads the cells of a page's `<mxGraphModel>` XML. */
export function drawioCells(xml: string): DrawioCell[] {
  const root = find(parseXml(xml), 'root', 3);
  const cells: DrawioCell[] = [];
  for (const node of root?.children ?? []) {
    // <object label="…" id="…"><mxCell …/></object> keeps custom properties on the wrapper.
    const wrapper = node.name === 'object' || node.name === 'UserObject' ? node : undefined;
    const cell = wrapper ? wrapper.children.find((c) => c.name === 'mxCell') : node;
    if (cell?.name !== 'mxCell') continue;
    const id = wrapper?.attrs.id ?? cell.attrs.id;
    if (id === undefined) continue;
    const style = parseStyle(cell.attrs.style ?? '');
    const geometry = cell.children.find((c) => c.name === 'mxGeometry');
    const points: Point[] = [];
    let sourcePoint: Point | undefined;
    let targetPoint: Point | undefined;
    for (const child of geometry?.children ?? []) {
      if (child.name === 'mxPoint' && child.attrs.as === 'sourcePoint') sourcePoint = point(child);
      else if (child.name === 'mxPoint' && child.attrs.as === 'targetPoint')
        targetPoint = point(child);
      else if (child.name === 'Array' && child.attrs.as === 'points') {
        for (const p of child.children) if (p.name === 'mxPoint') points.push(point(p));
      }
    }
    const raw = wrapper ? (wrapper.attrs.label ?? '') : (cell.attrs.value ?? '');
    cells.push({
      id,
      ...(cell.attrs.parent !== undefined && { parent: cell.attrs.parent }),
      label: plainLabel(raw, style.has('html')),
      style,
      vertex: cell.attrs.vertex === '1',
      edge: cell.attrs.edge === '1',
      ...(cell.attrs.source !== undefined && { source: cell.attrs.source }),
      ...(cell.attrs.target !== undefined && { target: cell.attrs.target }),
      ...(geometry && {
        geometry: {
          x: num(geometry.attrs.x),
          y: num(geometry.attrs.y),
          width: num(geometry.attrs.width),
          height: num(geometry.attrs.height),
          relative: geometry.attrs.relative === '1',
        },
      }),
      ...(sourcePoint && { sourcePoint }),
      ...(targetPoint && { targetPoint }),
      points,
      line: (wrapper ?? cell).line,
    });
  }
  return cells;
}

function point(node: XmlNode): Point {
  return { x: num(node.attrs.x), y: num(node.attrs.y) };
}

function num(value: string | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function parseStyle(style: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const part of style.split(';')) {
    const at = part.indexOf('=');
    if (at < 0) {
      if (part.trim() !== '') entries.set(part.trim(), '');
    } else entries.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  return entries;
}

/** A label as text: HTML labels lose their markup, blocks and line breaks become spaces. */
function plainLabel(raw: string, html: boolean): string {
  const text = html
    ? decodeEntities(
        cleanLabel(raw.replace(/<\/?(?:div|p|br|li|ul|ol|tr|td|h\d)\b[^>]*>/gi, ' ')),
      ).replace(/ /g, ' ')
    : raw;
  return text.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------- layout

export type DrawioShape = 'rectangle' | 'ellipse' | 'cylinder' | 'actor' | 'text';

/** A shape on the page with its place in page coordinates. */
export interface DrawioVertex {
  cell: DrawioCell;
  box: Box;
  shape: DrawioShape;
  /** Has other shapes inside it, by structure or by position. */
  container: boolean;
  /** The labelled shape it sits in, by structure (a group, a swimlane) or by position. */
  parent?: DrawioVertex;
}

/** An arrow, its ends resolved to the shapes they touch. */
export interface DrawioEdge {
  cell: DrawioCell;
  label: string;
  /** Labelled shape at each end; absent when the end touches none. */
  from?: DrawioVertex;
  to?: DrawioVertex;
  /** Polyline in page coordinates, from the source end to the target end. */
  points: Point[];
}

export interface DrawioLayout {
  vertices: DrawioVertex[];
  edges: DrawioEdge[];
}

/** How far an arrow's loose end may be from a shape and still count as touching it. */
const TOUCH = 8;

/**
 * Puts a page's cells on one coordinate system and connects arrows to shapes: through
 * the arrow's `source` and `target`, or, for arrows drawn next to shapes without being
 * glued to them, through where their ends lie.
 */
export function drawioLayout(cells: readonly DrawioCell[]): DrawioLayout {
  const byId = new Map(cells.map((cell) => [cell.id, cell]));
  const offsets = new Map<string, Point>();
  const offsetOf = (id: string | undefined, depth = 0): Point => {
    const cell = id === undefined ? undefined : byId.get(id);
    if (!cell?.vertex || !cell.geometry || depth > 50) return { x: 0, y: 0 };
    const known = offsets.get(cell.id);
    if (known) return known;
    const parent = offsetOf(cell.parent, depth + 1);
    const at = { x: parent.x + cell.geometry.x, y: parent.y + cell.geometry.y };
    offsets.set(cell.id, at);
    return at;
  };

  const vertices: DrawioVertex[] = [];
  const vertexOf = new Map<string, DrawioVertex>();
  for (const cell of cells) {
    if (!cell.vertex || !cell.geometry || cell.geometry.relative) continue;
    if (byId.get(cell.parent ?? '')?.edge) continue; // a label on an arrow
    const at = offsetOf(cell.id);
    const vertex: DrawioVertex = {
      cell,
      box: { x: at.x, y: at.y, width: cell.geometry.width, height: cell.geometry.height },
      shape: shapeOf(cell.style),
      container: false,
    };
    vertices.push(vertex);
    vertexOf.set(cell.id, vertex);
  }

  const labelled = vertices.filter((v) => v.cell.label !== '' && v.shape !== 'text');
  for (const vertex of labelled) {
    const parent = structuralParent(vertex.cell, byId, vertexOf) ?? enclosing(vertex, labelled);
    if (parent) {
      vertex.parent = parent;
      parent.container = true;
    }
  }
  for (const vertex of vertices) {
    if (isContainerStyle(vertex.cell.style)) vertex.container = true;
  }

  const shapeAt = (id: string | undefined, end: Point | undefined, parent: Point) => {
    let cell = id === undefined ? undefined : byId.get(id);
    // An end glued to an unlabelled shape (an icon, a group) belongs to the labelled one around it.
    for (let depth = 0; cell && depth < 50; depth++) {
      const vertex = vertexOf.get(cell.id);
      if (vertex && labelled.includes(vertex)) return vertex;
      if (vertex) {
        const around = enclosing(vertex, labelled);
        if (around) return around;
      }
      cell = byId.get(cell.parent ?? '');
    }
    if (id !== undefined || !end) return undefined;
    return touching({ x: parent.x + end.x, y: parent.y + end.y }, labelled);
  };

  const edges: DrawioEdge[] = [];
  for (const cell of cells) {
    if (!cell.edge) continue;
    const parent = offsetOf(cell.parent);
    const from = shapeAt(cell.source, cell.sourcePoint, parent);
    const to = shapeAt(cell.target, cell.targetPoint, parent);
    const waypoints = cell.points.map((p) => ({ x: parent.x + p.x, y: parent.y + p.y }));
    const start =
      ends(cell.source, vertexOf) ??
      (cell.sourcePoint && { x: parent.x + cell.sourcePoint.x, y: parent.y + cell.sourcePoint.y });
    const end =
      ends(cell.target, vertexOf) ??
      (cell.targetPoint && { x: parent.x + cell.targetPoint.x, y: parent.y + cell.targetPoint.y });
    const points = [start, ...waypoints, end].filter((p): p is Point => p !== undefined);
    const childLabels = cells
      .filter((c) => c.parent === cell.id && c.vertex && c.label !== '')
      .map((c) => c.label);
    edges.push({
      cell,
      label: [cell.label, ...childLabels].filter((l) => l !== '').join(' '),
      ...(from && { from }),
      ...(to && { to }),
      points: clipEnds(points, cell.source, cell.target, vertexOf),
    });
  }
  return { vertices, edges };
}

function ends(id: string | undefined, vertexOf: ReadonlyMap<string, DrawioVertex>) {
  const box = id === undefined ? undefined : vertexOf.get(id)?.box;
  return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Moves ends that sit at a shape's centre to where the line leaves the shape. */
function clipEnds(
  points: Point[],
  source: string | undefined,
  target: string | undefined,
  vertexOf: ReadonlyMap<string, DrawioVertex>,
): Point[] {
  if (points.length < 2) return points;
  const result = [...points];
  const sourceBox = source === undefined ? undefined : vertexOf.get(source)?.box;
  const targetBox = target === undefined ? undefined : vertexOf.get(target)?.box;
  if (sourceBox) result[0] = border(sourceBox, result[1] as Point);
  if (targetBox) result[result.length - 1] = border(targetBox, result[result.length - 2] as Point);
  return result;
}

/** Where the line from the box's centre towards `toward` crosses the box's edge. */
function border(box: Box, toward: Point): Point {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const scale = Math.min(
    dx === 0 ? Number.POSITIVE_INFINITY : box.width / 2 / Math.abs(dx),
    dy === 0 ? Number.POSITIVE_INFINITY : box.height / 2 / Math.abs(dy),
  );
  if (scale >= 1) return { x: cx, y: cy };
  return { x: cx + dx * scale, y: cy + dy * scale };
}

function structuralParent(
  cell: DrawioCell,
  byId: ReadonlyMap<string, DrawioCell>,
  vertexOf: ReadonlyMap<string, DrawioVertex>,
): DrawioVertex | undefined {
  let parent = byId.get(cell.parent ?? '');
  for (let depth = 0; parent && depth < 50; depth++) {
    const vertex = vertexOf.get(parent.id);
    if (vertex && vertex.cell.label !== '' && vertex.shape !== 'text') return vertex;
    parent = byId.get(parent.parent ?? '');
  }
  return undefined;
}

/** The smallest labelled shape that holds all of `vertex`, other than itself. */
function enclosing(
  vertex: DrawioVertex,
  candidates: readonly DrawioVertex[],
): DrawioVertex | undefined {
  let best: DrawioVertex | undefined;
  for (const candidate of candidates) {
    if (candidate === vertex || area(candidate.box) <= area(vertex.box)) continue;
    if (!contains(candidate.box, vertex.box)) continue;
    if (!best || area(candidate.box) < area(best.box)) best = candidate;
  }
  return best;
}

/** The smallest labelled shape that `point` lies in or next to. */
function touching(point: Point, candidates: readonly DrawioVertex[]): DrawioVertex | undefined {
  let best: DrawioVertex | undefined;
  for (const candidate of candidates) {
    const b = candidate.box;
    const near =
      point.x >= b.x - TOUCH &&
      point.x <= b.x + b.width + TOUCH &&
      point.y >= b.y - TOUCH &&
      point.y <= b.y + b.height + TOUCH;
    if (near && (!best || area(b) < area(best.box))) best = candidate;
  }
  return best;
}

function contains(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function area(box: Box): number {
  return box.width * box.height;
}

function shapeOf(style: ReadonlyMap<string, string>): DrawioShape {
  const shape = (style.get('shape') ?? '').toLowerCase();
  if (style.has('text') || style.has('edgeLabel') || shape === 'text') return 'text';
  if (shape.includes('cylinder') || shape === 'datastore') return 'cylinder';
  if (shape === 'umlactor' || shape === 'actor') return 'actor';
  if (style.has('ellipse') || shape === 'ellipse' || style.has('doubleEllipse')) return 'ellipse';
  return 'rectangle';
}

function isContainerStyle(style: ReadonlyMap<string, string>): boolean {
  return style.has('swimlane') || style.has('group') || style.get('container') === '1';
}

function kindOf(vertex: DrawioVertex): ElementKind {
  const shape = (vertex.cell.style.get('shape') ?? '').toLowerCase();
  if (vertex.shape === 'cylinder' || /database|\.rds\b|dynamo|\bsql\b/.test(shape)) {
    return 'database';
  }
  if (vertex.shape === 'actor' || /\.(user|users|person|actor)\d*$/.test(shape)) return 'person';
  if (/queue|\.sqs|topic|\.sns/.test(shape)) return 'queue';
  if (shape === 'cube' || /\.(server|node)\d*$/.test(shape)) return 'node';
  // A sequence diagram's lifeline holds its activation bars, but is a participant.
  if (shape === 'umllifeline')
    return vertex.cell.style.get('participant') === 'umlActor' ? 'person' : 'element';
  if (vertex.container) return 'boundary';
  return 'element';
}

// ---------------------------------------------------------------------------- model

/**
 * Elements and relations of the first page of a draw.io file: labelled shapes are
 * elements (shapes inside another become its children), arrows between them relations.
 * Text, unlabelled shapes and arrows that touch no shape at either end are drawing only.
 *
 * @param code - Diagram code, as in `DiagramSource.code`.
 * @param firstLine - Line of the source file where `code` starts.
 */
export function extractDrawioModel(code: string, firstLine = 1): ModelResult {
  let page: DrawioPage | undefined;
  try {
    page = drawioPages(code)[0];
  } catch (error) {
    return { supported: false, reason: (error as Error).message };
  }
  const builder = new ModelBuilder();
  if (!page) return { supported: true, model: builder.build() };
  const lineOf = (cell: DrawioCell) =>
    page.line === undefined ? firstLine : firstLine + page.line - 1 + cell.line - 1;

  const layout = drawioLayout(drawioCells(page.xml));
  for (const vertex of layout.vertices) {
    if (vertex.cell.label === '' || vertex.shape === 'text') continue;
    builder.declare(vertex.cell.id, {
      label: vertex.cell.label,
      kind: kindOf(vertex),
      ...(vertex.parent && { parent: vertex.parent.cell.id }),
      line: lineOf(vertex.cell),
    });
  }
  for (const edge of layout.edges) {
    const line = lineOf(edge.cell);
    if (edge.from && edge.to) {
      if (edge.from !== edge.to) {
        builder.relate(edge.from.cell.id, edge.to.cell.id, {
          ...(edge.label !== '' && { label: edge.label }),
          line,
        });
      }
    } else if (edge.from || edge.to || edge.label !== '') {
      // A loose line with no label is a drawing. One with an end on a shape, or a label,
      // may be a relation with a missing end, or an arrow to an icon: a note, not a warning.
      const name = (vertex: DrawioVertex | undefined, glued: string | undefined) =>
        vertex ? `"${vertex.cell.label}"` : glued ? '(shape without a label)' : '(no shape)';
      const label = edge.label === '' ? '' : `: ${edge.label}`;
      builder.skip(
        line,
        `arrow ${name(edge.from, edge.cell.source)} → ${name(edge.to, edge.cell.target)}${label}`,
        { drawing: true },
      );
    }
  }
  return { supported: true, model: builder.build() };
}

// ---------------------------------------------------------------------------- XML

interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** Text directly inside the element. */
  text: string;
  line: number;
  /** Offsets of the element in the source, end exclusive. */
  start: number;
  end: number;
  /** On the root: the outermost element the source never closes. */
  unclosed?: XmlNode;
}

const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** A forgiving XML reader: enough for draw.io files, never throws. */
function parseXml(source: string): XmlNode {
  const root: XmlNode = {
    name: '',
    attrs: {},
    children: [],
    text: '',
    line: 1,
    start: 0,
    end: source.length,
  };
  const stack: XmlNode[] = [root];
  let line = 1;
  let counted = 0;
  const lineAt = (offset: number) => {
    for (; counted < offset; counted++) if (source.charCodeAt(counted) === 10) line++;
    return line;
  };

  for (const match of source.matchAll(TOKEN)) {
    const top = stack[stack.length - 1] as XmlNode;
    const [whole, cdata, closing, name, attrs, selfClosing, text] = match;
    if (text !== undefined) top.text += decodeEntities(text);
    else if (cdata !== undefined) top.text += cdata;
    else if (name === undefined) continue;
    else if (closing) {
      const at = stack.findLastIndex((node) => node.name === name);
      if (at <= 0) continue;
      (stack[at] as XmlNode).end = match.index + whole.length;
      stack.length = at;
    } else {
      const node: XmlNode = {
        name,
        attrs: {},
        children: [],
        text: '',
        line: lineAt(match.index),
        start: match.index,
        end: match.index + whole.length,
      };
      for (const [, key, double, single] of (attrs ?? '').matchAll(ATTRIBUTE)) {
        node.attrs[key as string] = decodeEntities(double ?? single ?? '');
      }
      top.children.push(node);
      if (!selfClosing) stack.push(node);
    }
  }
  if (stack.length > 1) root.unclosed = stack[1] as XmlNode;
  return root;
}

function find(node: XmlNode, name: string, depth: number): XmlNode | undefined {
  for (const child of node.children) {
    if (child.name === name) return child;
  }
  if (depth <= 1) return undefined;
  for (const child of node.children) {
    const found = find(child, name, depth - 1);
    if (found) return found;
  }
  return undefined;
}

const NAMED: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return NAMED[body.toLowerCase()] ?? entity;
  });
}
