import type { HubEdge, HubIndex, HubSystem } from '@archtrail/hub';
import { html, type Raw } from './html.js';

/**
 * Drawing of the whole organization, as a site plan: one horizontal lane per domain,
 * systems placed left to right by how deep they sit in the dependency graph, and
 * orthogonal arrows between them. Solid arrows are drawn in some diagram; dashed ones
 * are only declared with `dependsOn`.
 */

const LANE_LABEL = 112;
const PAD = 24;
const BOX_W = 160;
const BOX_H = 44;
const COL_W = BOX_W + 72;
const ROW_H = BOX_H + 30;
const LANE_PAD = 22;
/** Lane of systems that name no domain. */
export const NO_DOMAIN = 'Other';

export interface PlanBox {
  system: HubSystem;
  lane: number;
  layer: number;
  x: number;
  y: number;
}

export interface PlanLane {
  name: string;
  y: number;
  height: number;
  systems: number;
}

export interface PlanLayout {
  width: number;
  height: number;
  lanes: PlanLane[];
  boxes: Map<string, PlanBox>;
}

/** The domain a system is drawn in: its own, else the one all its diagrams share. */
export function domainOf(system: HubSystem): string {
  if (system.domain !== undefined) return system.domain;
  return system.domains.length === 1 ? (system.domains[0] as string) : NO_DOMAIN;
}

/**
 * The column of each system: one right of the rightmost system that depends on it, so
 * arrows point right. Edges that close a cycle are left out of the layering.
 */
export function layers(index: HubIndex): Map<string, number> {
  const keys = index.systems.map((s) => s.key);
  const out = new Map<string, string[]>(keys.map((k) => [k, []]));
  for (const edge of index.edges) out.get(edge.from)?.push(edge.to);

  // Depth-first order; edges to a system still on the stack close a cycle.
  const state = new Map<string, 'open' | 'done'>();
  const order: string[] = [];
  const forward = new Set<string>();
  const visit = (key: string) => {
    state.set(key, 'open');
    for (const to of out.get(key) ?? []) {
      if (state.get(to) === 'open') continue;
      forward.add(`${key}\0${to}`);
      if (!state.has(to)) visit(to);
    }
    state.set(key, 'done');
    order.push(key);
  };
  for (const key of keys) if (!state.has(key)) visit(key);

  const layer = new Map<string, number>(keys.map((k) => [k, 0]));
  for (const key of order.reverse()) {
    for (const to of out.get(key) ?? []) {
      if (!forward.has(`${key}\0${to}`)) continue;
      layer.set(to, Math.max(layer.get(to) ?? 0, (layer.get(key) ?? 0) + 1));
    }
  }
  return layer;
}

export function layoutPlan(index: HubIndex): PlanLayout {
  const layerOf = layers(index);
  const domains = [...new Set(index.systems.map(domainOf))].sort((a, b) =>
    a === NO_DOMAIN ? 1 : b === NO_DOMAIN ? -1 : a.localeCompare(b, 'en', { sensitivity: 'base' }),
  );
  const columns = Math.max(1, ...[...layerOf.values()].map((l) => l + 1));
  const lanes: PlanLane[] = [];
  const boxes = new Map<string, PlanBox>();
  let y = PAD;
  domains.forEach((domain, lane) => {
    const systems = index.systems.filter((s) => domainOf(s) === domain);
    const rows = new Map<number, number>();
    for (const system of systems) {
      const layer = layerOf.get(system.key) ?? 0;
      const row = rows.get(layer) ?? 0;
      rows.set(layer, row + 1);
      boxes.set(system.key, {
        system,
        lane,
        layer,
        x: PAD + LANE_LABEL + 28 + layer * COL_W,
        y: y + LANE_PAD + row * ROW_H,
      });
    }
    const height = LANE_PAD * 2 + Math.max(...rows.values()) * ROW_H - (ROW_H - BOX_H);
    lanes.push({ name: domain, y, height, systems: systems.length });
    y += height;
  });
  return {
    width: PAD * 2 + LANE_LABEL + 28 + columns * COL_W - (COL_W - BOX_W) + 28,
    height: y + PAD,
    lanes,
    boxes,
  };
}

/** Only declared, never drawn: dashed. */
export function isDeclaredOnly(edge: HubEdge): boolean {
  return edge.evidence.every((e) => e.kind === 'declared');
}

/** Orthogonal route from the right side of `a` to the left side of `b`, or a loop below. */
function route(a: PlanBox, b: PlanBox, slot: number): string {
  const ay = a.y + BOX_H / 2;
  const by = b.y + BOX_H / 2;
  if (b.layer > a.layer) {
    const x1 = a.x + BOX_W;
    const channel = x1 + (COL_W - BOX_W) / 2 + slot * 6;
    return `M${x1} ${ay}H${channel}V${by}H${b.x}`;
  }
  // Same column or backwards (a cycle): leave from the bottom, come back into the bottom.
  const ax = a.x + BOX_W / 2 + slot * 6;
  const bx = b.x + BOX_W / 2 - slot * 6;
  const low = Math.max(a.y, b.y) + BOX_H + 14 + Math.abs(slot) * 4;
  return `M${ax} ${a.y + BOX_H}V${low}H${bx}V${b.y + BOX_H}`;
}

/** Shortens names to fit a box, keeping the full name in the tooltip. */
export function fit(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function planSvg(index: HubIndex, base = ''): Raw {
  const plan = layoutPlan(index);
  const slots = new Map<string, number>();
  const slotOf = (edge: HubEdge) => {
    const id = `${edge.from}`;
    const n = slots.get(id) ?? 0;
    slots.set(id, n + 1);
    return ((n % 5) - 2) as number;
  };
  const names = new Map(index.systems.map((s) => [s.key, s.name]));

  return html`<svg class="plan" viewBox="0 0 ${plan.width} ${plan.height}" width="${plan.width}" height="${plan.height}" role="group" aria-label="Systems by domain, with the dependencies between them">
<defs>
  <marker id="plan-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="plan-head" d="M0 0 10 5 0 10z"/></marker>
  <marker id="plan-arrow-now" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="plan-head is-now" d="M0 0 10 5 0 10z"/></marker>
</defs>
${plan.lanes.map(
  (lane) => html`<g class="plan-lane">
  <rect class="plan-lane-frame" x="${PAD}" y="${lane.y}" width="${plan.width - PAD * 2}" height="${lane.height}"/>
  <rect class="plan-lane-label" x="${PAD + 1}" y="${lane.y + 1}" width="${LANE_LABEL - 1}" height="${lane.height - 2}"/>
  <text class="plan-domain" x="${PAD + 12}" y="${lane.y + 24}">${fit(lane.name, 14)}<title>${lane.name}</title></text>
  <text class="plan-note" x="${PAD + 12}" y="${lane.y + 40}">${lane.systems} sys</text>
</g>`,
)}
<line class="plan-lane-frame" x1="${PAD + LANE_LABEL}" y1="${PAD}" x2="${PAD + LANE_LABEL}" y2="${plan.height - PAD}"/>
<g class="plan-edges">
${index.edges.map((edge) => {
  const a = plan.boxes.get(edge.from);
  const b = plan.boxes.get(edge.to);
  if (!a || !b) return '';
  const drawn = edge.evidence.filter((e) => e.kind === 'drawn').length;
  const why = drawn > 0 ? `drawn ${drawn} time${drawn === 1 ? '' : 's'}` : 'declared';
  return html`<path class="plan-edge${isDeclaredOnly(edge) ? ' is-declared' : ''}" data-from="${edge.from}" data-to="${edge.to}" d="${route(a, b, slotOf(edge))}" marker-end="url(#plan-arrow)"><title>${names.get(edge.from)} → ${names.get(edge.to)} (${why})</title></path>`;
})}
</g>
${[...plan.boxes.values()].map(
  (
    box,
  ) => html`<a class="plan-system" href="${base}s/${box.system.key}.html" data-system="${box.system.key}">
  <title>${box.system.name}${box.system.owner ? ` · ${box.system.owner}` : ''}</title>
  <rect class="plan-box" x="${box.x}" y="${box.y}" width="${BOX_W}" height="${BOX_H}"/>
  <text class="plan-name" x="${box.x + 10}" y="${box.y + 19}">${fit(box.system.name, 22)}</text>
  <text class="plan-note" x="${box.x + 10}" y="${box.y + 34}">${fit(box.system.owner ?? box.system.source, 26)}</text>
</a>`,
)}
</svg>`;
}
