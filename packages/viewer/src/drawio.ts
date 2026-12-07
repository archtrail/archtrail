import {
  type Box,
  type DrawioEdge,
  type DrawioVertex,
  drawioCells,
  drawioLayout,
  drawioPages,
  type Point,
} from '@archtrail/core';
import { escapeHtml } from './html.js';
import type { DiagramRenderer } from './plantuml.js';

/**
 * Renders draw.io diagrams without draw.io. A `.drawio.svg` already is its picture, drawn
 * by draw.io, and is returned as it is. A `.drawio` page is drawn as a schematic from the
 * positions in the file: boxes, ellipses, cylinders and actors with their labels and
 * colours, and arrows as straight lines through their waypoints. Icons and fine styling
 * are left out; export the diagram as `.drawio.svg` to show it exactly as drawn.
 */
export function drawioRenderer(): DiagramRenderer {
  return { name: 'draw.io', render: async (code) => renderDrawio(code) };
}

const SVG_START = /^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE[^>]*>\s*)?<svg\b/i;
const MARGIN = 10;
const FONT = 'Helvetica, Arial, sans-serif';
const INK = '#1f1f1f';
const PAPER = '#ffffff';
const COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]{3,20})$/i;

/**
 * The SVG for draw.io code: the code itself for a `.drawio.svg`, a schematic of the
 * first page otherwise.
 *
 * @throws When the code is neither an SVG nor a readable draw.io diagram.
 */
export function renderDrawio(code: string): string {
  if (SVG_START.test(code)) return code;
  const page = drawioPages(code)[0];
  const layout = drawioLayout(page ? drawioCells(page.xml) : []);
  const vertices = [...layout.vertices].sort(
    (a, b) => Number(b.container) - Number(a.container) || area(b.box) - area(a.box),
  );

  const boxes: Box[] = vertices.map((v) => labelBox(v));
  for (const edge of layout.edges) {
    for (const p of edge.points) boxes.push({ ...p, width: 0, height: 0 });
  }
  const bounds = union(boxes) ?? { x: 0, y: 0, width: 120, height: 40 };
  const x = Math.floor(bounds.x - MARGIN);
  const y = Math.floor(bounds.y - MARGIN);
  const width = Math.ceil(bounds.width + 2 * MARGIN);
  const height = Math.ceil(bounds.height + 2 * MARGIN);

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}" font-family="${FONT}">`,
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${PAPER}"/>`,
    ...vertices.filter((v) => v.container).map(vertex),
    ...layout.edges.map(edge),
    ...vertices.filter((v) => !v.container).map(vertex),
    ...(layout.vertices.length === 0 && layout.edges.length === 0
      ? [`<text x="${x + MARGIN}" y="${y + 25}" font-size="12" fill="${INK}">Empty page</text>`]
      : []),
    '</svg>',
  ];
  return `${parts.join('\n')}\n`;
}

function vertex(v: DrawioVertex): string {
  const style = v.cell.style;
  const { x, y, width: w, height: h } = v.box;
  const fill = color(style.get('fillColor'), v.shape === 'text' ? 'none' : PAPER);
  const stroke = color(style.get('strokeColor'), v.shape === 'text' ? 'none' : INK);
  const dash = style.get('dashed') === '1' ? ' stroke-dasharray="6 4"' : '';
  const paint = `fill="${fill}" stroke="${stroke}"${dash}`;
  let shape = '';
  if (v.shape === 'ellipse') {
    shape = `<ellipse cx="${n(x + w / 2)}" cy="${n(y + h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}" ${paint}/>`;
  } else if (v.shape === 'cylinder') {
    const ry = Math.min(h / 6, 12);
    shape =
      `<path d="M${n(x)} ${n(y + ry)} A${n(w / 2)} ${n(ry)} 0 0 1 ${n(x + w)} ${n(y + ry)} V${n(y + h - ry)} A${n(w / 2)} ${n(ry)} 0 0 1 ${n(x)} ${n(y + h - ry)} Z" ${paint}/>` +
      `<path d="M${n(x)} ${n(y + ry)} A${n(w / 2)} ${n(ry)} 0 0 0 ${n(x + w)} ${n(y + ry)}" fill="none" stroke="${stroke}"/>`;
  } else if (v.shape === 'actor') {
    const cx = x + w / 2;
    const r = Math.min(w, h) / 6;
    shape =
      `<circle cx="${n(cx)}" cy="${n(y + r)}" r="${n(r)}" ${paint}/>` +
      `<path d="M${n(cx)} ${n(y + 2 * r)} V${n(y + h * 0.65)} M${n(x)} ${n(y + h * 0.4)} H${n(x + w)} M${n(x)} ${n(y + h)} L${n(cx)} ${n(y + h * 0.65)} L${n(x + w)} ${n(y + h)}" fill="none" stroke="${stroke}"/>`;
  } else if (v.shape !== 'text') {
    const rx = style.get('rounded') === '1' ? ` rx="${n(Math.min(10, h / 4))}"` : '';
    shape = `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${rx} ${paint}/>`;
    const header = Number(style.get('startSize') ?? 23);
    if (style.has('swimlane') && header > 0 && header < h) {
      shape += `<path d="M${n(x)} ${n(y + header)} H${n(x + w)}" stroke="${stroke}"/>`;
    }
  }
  return `<g class="node" data-cell-id="${escapeHtml(v.cell.id)}">${shape}${label(v)}</g>`;
}

/** The label, wrapped to the shape, where draw.io puts it. */
function label(v: DrawioVertex): string {
  const text = v.cell.label;
  if (text === '') return '';
  const style = v.cell.style;
  const size = Number(style.get('fontSize') ?? 12) || 12;
  const fill = color(style.get('fontColor'), INK);
  const box = labelBox(v);
  const lines = wrap(text, box.width - 8, size);
  const lineHeight = size * 1.2;
  const top =
    v.container || style.has('swimlane') || style.get('verticalAlign') === 'top'
      ? box.y + 4 + size
      : box.y + box.height / 2 - ((lines.length - 1) * lineHeight) / 2 + size * 0.35;
  const left = style.get('align') === 'left';
  const anchor = left ? 'start' : 'middle';
  const tx = left ? box.x + 4 : box.x + box.width / 2;
  const weight = (Number(style.get('fontStyle') ?? 0) & 1) === 1 ? ' font-weight="bold"' : '';
  const spans = lines
    .map(
      (line, i) => `<tspan x="${n(tx)}" y="${n(top + i * lineHeight)}">${escapeHtml(line)}</tspan>`,
    )
    .join('');
  return `<text font-size="${size}" fill="${fill}" text-anchor="${anchor}"${weight}>${spans}</text>`;
}

/** Where the label goes: inside the shape, or under it for icons labelled below. */
function labelBox(v: DrawioVertex): Box {
  if (v.cell.style.get('verticalLabelPosition') !== 'bottom' || v.cell.label === '') return v.box;
  const size = Number(v.cell.style.get('fontSize') ?? 12) || 12;
  const width = Math.max(v.box.width, 120);
  return {
    x: v.box.x + v.box.width / 2 - width / 2,
    y: v.box.y + v.box.height,
    width,
    height: size * 2.6,
  };
}

function edge(e: DrawioEdge): string {
  if (e.points.length < 2) return '';
  const style = e.cell.style;
  const stroke = color(style.get('strokeColor'), INK);
  const dash = style.get('dashed') === '1' ? ' stroke-dasharray="6 4"' : '';
  const points = e.points.map((p) => `${n(p.x)},${n(p.y)}`).join(' ');
  const heads = [
    style.get('endArrow') !== 'none' ? arrowhead(e.points.at(-2), e.points.at(-1), stroke) : '',
    style.has('startArrow') && style.get('startArrow') !== 'none'
      ? arrowhead(e.points[1], e.points[0], stroke)
      : '',
  ].join('');
  const ends =
    e.from && e.to
      ? ` data-from="${escapeHtml(e.from.cell.id)}" data-to="${escapeHtml(e.to.cell.id)}"`
      : '';
  return `<g class="edge" data-cell-id="${escapeHtml(e.cell.id)}"${ends}><polyline points="${points}" fill="none" stroke="${stroke}"${dash}/>${heads}${edgeLabel(e)}</g>`;
}

function arrowhead(from: Point | undefined, to: Point | undefined, fill: string): string {
  if (!from || !to) return '';
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const corner = (turn: number) =>
    `${n(to.x - 9 * Math.cos(angle + turn))},${n(to.y - 9 * Math.sin(angle + turn))}`;
  return `<polygon points="${n(to.x)},${n(to.y)} ${corner(0.4)} ${corner(-0.4)}" fill="${fill}" stroke="none"/>`;
}

/** The label at the middle of the arrow, on a patch of paper. */
function edgeLabel(e: DrawioEdge): string {
  if (e.label === '') return '';
  const middle = Math.floor((e.points.length - 1) / 2);
  const a = e.points[middle] as Point;
  const b = e.points[middle + 1] ?? a;
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const size = Number(e.cell.style.get('fontSize') ?? 11) || 11;
  const lines = wrap(e.label, 160, size);
  const width = Math.max(...lines.map((line) => textWidth(line, size))) + 6;
  const lineHeight = size * 1.2;
  const height = lines.length * lineHeight + 2;
  const top = cy - height / 2;
  const spans = lines
    .map(
      (line, i) =>
        `<tspan x="${n(cx)}" y="${n(top + 1 + size + i * lineHeight - size * 0.2)}">${escapeHtml(line)}</tspan>`,
    )
    .join('');
  return (
    `<rect x="${n(cx - width / 2)}" y="${n(top)}" width="${n(width)}" height="${n(height)}" fill="${PAPER}"/>` +
    `<text font-size="${size}" fill="${INK}" text-anchor="middle">${spans}</text>`
  );
}

/** Greedy word wrap to `width`, from an estimate of the text's width. */
function wrap(text: string, width: number, size: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line === '' ? word : `${line} ${word}`;
    if (line !== '' && textWidth(next, size) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line !== '') lines.push(line);
  return lines;
}

function textWidth(text: string, size: number): number {
  return text.length * size * 0.55;
}

function color(value: string | undefined, fallback: string): string {
  if (value === undefined || value === 'default' || !COLOR.test(value)) return fallback;
  return value;
}

function union(boxes: readonly Box[]): Box | undefined {
  if (boxes.length === 0) return undefined;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}

function area(box: Box): number {
  return box.width * box.height;
}

function n(value: number): number {
  return Math.round(value * 10) / 10;
}
