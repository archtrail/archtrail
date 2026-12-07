/**
 * A small, tolerant reader for the SVG that PlantUML and Mermaid produce: enough of a tree
 * to find elements by their attributes and measure them, without a DOM. It keeps each
 * element's position in the source, so markup can be inserted without re-serializing.
 */

export interface SvgNode {
  name: string;
  attrs: Record<string, string>;
  children: SvgNode[];
  parent?: SvgNode;
  /** Text directly inside the element, entities decoded, whitespace collapsed. */
  text: string;
  /** Offset of `<` of the start tag in the source. */
  start: number;
  /** Offset just past the end tag (or the self-closing start tag). */
  end: number;
  /** Offset just past the start tag. */
  contentStart: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 2D affine transform `[a, b, c, d, e, f]`, as in SVG `matrix(...)`. */
type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/gi;
const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Parses SVG source into a tree. Returns the root `<svg>` element. */
export function parseSvg(source: string): SvgNode {
  const document: SvgNode = {
    name: '#document',
    attrs: {},
    children: [],
    text: '',
    start: 0,
    end: source.length,
    contentStart: 0,
  };
  const stack: SvgNode[] = [document];
  let last = 0;

  for (const match of source.matchAll(TOKEN)) {
    const top = stack[stack.length - 1] as SvgNode;
    const index = match.index ?? 0;
    if (index > last) top.text += decode(source.slice(last, index));
    last = index + match[0].length;

    if (match[1] !== undefined) {
      top.text += match[1];
    } else if (match[2] !== undefined) {
      // End tag: close up to the matching element, tolerating unclosed children.
      const name = match[2];
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i]?.name === name) {
          for (const node of stack.splice(i)) node.end = last;
          break;
        }
      }
    } else if (match[3] !== undefined) {
      const attrs: Record<string, string> = {};
      for (const attr of (match[4] ?? '').matchAll(ATTR)) {
        attrs[attr[1] as string] = decode(attr[2] ?? attr[3] ?? '');
      }
      const node: SvgNode = {
        name: match[3],
        attrs,
        children: [],
        parent: top,
        text: '',
        start: index,
        end: last,
        contentStart: last,
      };
      top.children.push(node);
      if (match[5] !== '/') stack.push(node);
    }
  }
  for (const node of stack.splice(1)) node.end = source.length;

  for (const node of walk(document)) node.text = node.text.replace(/\s+/g, ' ').trim();
  const root = document.children.find((node) => node.name === 'svg');
  if (!root) throw new Error('Not an SVG document: no <svg> element');
  return root;
}

/** Every node below `node` (and `node` itself), depth first, in document order. */
export function* walk(node: SvgNode): Generator<SvgNode> {
  yield node;
  for (const child of node.children) yield* walk(child);
}

/** Text of a node and all its descendants, whitespace collapsed. */
export function textContent(node: SvgNode): string {
  const parts: string[] = [];
  for (const each of walk(node)) if (each.text) parts.push(each.text);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** The classes of a node. */
export function classes(node: SvgNode): string[] {
  return (node.attrs.class ?? '').split(/\s+/).filter(Boolean);
}

/** The transform from a node's own coordinates to the root's. */
export function screenMatrix(node: SvgNode): Matrix {
  const chain: SvgNode[] = [];
  for (let each: SvgNode | undefined = node; each && each.name !== 'svg'; each = each.parent) {
    chain.unshift(each);
  }
  let matrix = IDENTITY;
  for (const each of chain) {
    const transform = each.attrs.transform;
    if (transform) matrix = multiply(matrix, parseTransform(transform));
  }
  return matrix;
}

/**
 * The bounding box of a node in root coordinates, transforms applied. Returns `undefined`
 * when the node draws nothing measurable.
 */
export function boundingBox(node: SvgNode): Box | undefined {
  const points: [number, number][] = [];
  collect(node, screenMatrix(node.parent ?? node), points);
  if (points.length === 0) return undefined;
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The union of boxes, or `undefined` for none. */
export function union(boxes: readonly (Box | undefined)[]): Box | undefined {
  const present = boxes.filter((box): box is Box => box !== undefined);
  if (present.length === 0) return undefined;
  const x = Math.min(...present.map((b) => b.x));
  const y = Math.min(...present.map((b) => b.y));
  const right = Math.max(...present.map((b) => b.x + b.width));
  const bottom = Math.max(...present.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}

const NOT_DRAWN = new Set([
  'defs',
  'style',
  'title',
  'desc',
  'marker',
  'mask',
  'clipPath',
  'pattern',
  'linearGradient',
  'radialGradient',
  'filter',
  'symbol',
  'metadata',
  'script',
]);

function collect(node: SvgNode, parentMatrix: Matrix, out: [number, number][]): void {
  if (NOT_DRAWN.has(node.name)) return;
  const own = node.attrs.transform;
  const matrix = own ? multiply(parentMatrix, parseTransform(own)) : parentMatrix;
  const push = (x: number, y: number) => out.push(apply(matrix, x, y));
  const num = (name: string, fallback = 0) => {
    const value = Number.parseFloat(node.attrs[name] ?? '');
    return Number.isFinite(value) ? value : fallback;
  };

  switch (node.name) {
    case 'rect':
    case 'image':
    case 'foreignObject':
    case 'use': {
      const width = num('width');
      const height = num('height');
      if (width <= 0 && height <= 0) break;
      const x = num('x');
      const y = num('y');
      push(x, y);
      push(x + width, y + height);
      push(x + width, y);
      push(x, y + height);
      return; // A foreignObject's HTML is laid out inside its box.
    }
    case 'circle':
    case 'ellipse': {
      const cx = num('cx');
      const cy = num('cy');
      const rx = node.name === 'circle' ? num('r') : num('rx');
      const ry = node.name === 'circle' ? num('r') : num('ry');
      push(cx - rx, cy - ry);
      push(cx + rx, cy + ry);
      push(cx + rx, cy - ry);
      push(cx - rx, cy + ry);
      break;
    }
    case 'line':
      push(num('x1'), num('y1'));
      push(num('x2'), num('y2'));
      break;
    case 'polygon':
    case 'polyline': {
      const values = numbers(node.attrs.points ?? '');
      for (let i = 0; i + 1 < values.length; i += 2)
        push(values[i] as number, values[i + 1] as number);
      break;
    }
    case 'path':
      for (const [x, y] of pathPoints(node.attrs.d ?? '')) push(x, y);
      break;
    case 'text': {
      const box = textBox(node);
      if (box) {
        push(box.x, box.y);
        push(box.x + box.width, box.y + box.height);
      }
      return;
    }
  }
  for (const child of node.children) collect(child, matrix, out);
}

/**
 * An estimate of where a `<text>` draws: from its anchor, font size and, when PlantUML
 * states it, `textLength`. Without a font engine the width is approximate.
 */
function textBox(node: SvgNode): Box | undefined {
  const text = textContent(node);
  if (!text) return undefined;
  const style = node.attrs.style ?? '';
  const size =
    Number.parseFloat(node.attrs['font-size'] ?? '') ||
    Number.parseFloat(/font-size:\s*([\d.]+)/.exec(style)?.[1] ?? '') ||
    14;
  const anchor = node.attrs['text-anchor'] ?? /text-anchor:\s*(\w+)/.exec(style)?.[1] ?? 'start';
  const baseline = node.attrs['dominant-baseline'] ?? '';
  const line = (content: string, at: SvgNode, textLength?: string): Box => {
    const width = Number.parseFloat(textLength ?? '') || content.length * size * 0.55;
    const x = Number.parseFloat(at.attrs.x ?? node.attrs.x ?? '0') || 0;
    const y = Number.parseFloat(at.attrs.y ?? node.attrs.y ?? '0') || 0;
    const left = anchor === 'middle' ? x - width / 2 : anchor === 'end' ? x - width : x;
    const top = /central|middle/.test(baseline) ? y - size / 2 : y - size * 0.8;
    const dy = at.attrs.dy?.endsWith('em') ? Number.parseFloat(at.attrs.dy) * size : 0;
    return { x: left, y: top + (dy || 0), width, height: size };
  };
  // Lines placed one by one, as `<tspan x y>`, each have their own box.
  const lines = node.children.filter(
    (child) => child.name === 'tspan' && child.attrs.y !== undefined && textContent(child) !== '',
  );
  if (lines.length > 0) return union(lines.map((span) => line(textContent(span), span)));
  return line(text, node, node.attrs.textLength);
}

/** Points of a path that bound it: end points, control points, and arc extents. */
export function pathPoints(d: string): [number, number][] {
  const points: [number, number][] = [];
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  let i = 0;
  let command = '';
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  const next = () => Number(tokens[i++]);
  const hasNumber = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i] as string);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i] as string)) command = tokens[i++] as string;
    else if (!command) {
      i++;
      continue;
    }
    const relative = command === command.toLowerCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    switch (command.toUpperCase()) {
      case 'M':
      case 'L':
      case 'T': {
        if (!hasNumber()) break;
        x = ox + next();
        y = oy + next();
        points.push([x, y]);
        if (command.toUpperCase() === 'M') {
          startX = x;
          startY = y;
          command = relative ? 'l' : 'L'; // Further pairs are line-tos.
        }
        continue;
      }
      case 'H':
        if (!hasNumber()) break;
        x = (relative ? x : 0) + next();
        points.push([x, y]);
        continue;
      case 'V':
        if (!hasNumber()) break;
        y = (relative ? y : 0) + next();
        points.push([x, y]);
        continue;
      case 'C':
      case 'S':
      case 'Q': {
        if (!hasNumber()) break;
        const pairs = command.toUpperCase() === 'C' ? 3 : 2;
        for (let p = 0; p < pairs; p++) {
          const px = ox + next();
          const py = oy + next();
          points.push([px, py]);
          if (p === pairs - 1) {
            x = px;
            y = py;
          }
        }
        continue;
      }
      case 'A': {
        if (!hasNumber()) break;
        const rx = Math.abs(next());
        const ry = Math.abs(next());
        i += 3; // rotation, large-arc and sweep flags
        const ex = ox + next();
        const ey = oy + next();
        // The arc stays within its radii of both ends: a safe, slightly loose bound.
        const cx = (x + ex) / 2;
        const cy = (y + ey) / 2;
        points.push([x, y], [ex, ey], [cx - rx, cy - ry], [cx + rx, cy + ry]);
        x = ex;
        y = ey;
        continue;
      }
      case 'Z':
        x = startX;
        y = startY;
        command = '';
        continue;
    }
    // A command without the numbers it needs: skip to the next command.
    if (hasNumber()) i++;
    else command = '';
  }
  return points;
}

function numbers(value: string): number[] {
  return (value.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
}

function parseTransform(value: string): Matrix {
  let matrix = IDENTITY;
  for (const match of value.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const args = numbers(match[2] ?? '');
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = args;
    let step: Matrix;
    switch (match[1]) {
      case 'translate':
        step = [1, 0, 0, 1, a, args.length > 1 ? b : 0];
        break;
      case 'scale':
        step = [a, 0, 0, args.length > 1 ? b : a, 0, 0];
        break;
      case 'matrix':
        step = [a, b, c, d, e, f];
        break;
      case 'rotate': {
        const angle = (a * Math.PI) / 180;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        step = [cos, sin, -sin, cos, 0, 0];
        if (args.length === 3) {
          step = multiply(multiply([1, 0, 0, 1, b, c], step), [1, 0, 0, 1, -b, -c]);
        }
        break;
      }
      default:
        continue;
    }
    matrix = multiply(matrix, step);
  }
  return matrix;
}

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Serializes a transform for an SVG attribute, or `undefined` for none. */
export function matrixAttribute(m: Matrix): string | undefined {
  if (m.every((value, index) => value === IDENTITY[index])) return undefined;
  return `matrix(${m.map((value) => +value.toFixed(4)).join(' ')})`;
}

function decode(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, code: string) => {
    const lower = code.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    const n = lower.startsWith('#x') ? Number.parseInt(lower.slice(2), 16) : Number(lower.slice(1));
    return Number.isFinite(n) ? String.fromCodePoint(n) : entity;
  });
}
