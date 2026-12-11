import { type EdgeEvidence, type HubEdge, type HubIndex, neighbours } from '@archtrail/hub';
import { html, type Raw } from './html.js';
import { fit, isDeclaredOnly } from './hub-plan.js';

/**
 * Detail drawing of one system, as called out from the site plan: the system in the
 * middle with its owner and counts, the systems that depend on it on the left, the
 * systems it depends on on the right, and on each arrow where it was drawn.
 */

const SIDE_W = 190;
const GAP = 150;
const CENTER_W = 230;
const BOX_H = 52;
const ROW_H = BOX_H + 26;
const TOP = 48;
const WIDTH = 20 + SIDE_W + GAP + CENTER_W + GAP + SIDE_W + 20;
const LEFT_X = 20;
const CENTER_X = LEFT_X + SIDE_W + GAP;
const RIGHT_X = CENTER_X + CENTER_W + GAP;

/** "context.mmd:6", "declared", and how many more. */
export function evidenceSummary(edge: HubEdge, index: HubIndex): { what: string; where: string } {
  const drawn = edge.evidence.filter(
    (e): e is Extract<EdgeEvidence, { kind: 'drawn' }> => e.kind === 'drawn',
  );
  const first = drawn[0];
  if (!first) return { what: 'declared', where: 'dependsOn' };
  const what = [first.label, first.technology].filter(Boolean).join(' · ');
  const system = index.systems.find((s) => s.key === first.system);
  const path = system?.manifest.diagrams.find((d) => d.id === first.diagram)?.path ?? first.diagram;
  const more = edge.evidence.length - 1;
  return { what, where: `${path.split('/').pop()}:${first.line}${more > 0 ? ` +${more}` : ''}` };
}

export function calloutSvg(index: HubIndex, key: string, base = '../'): Raw {
  const system = index.systems.find((s) => s.key === key);
  if (!system) return html``;
  const { dependsOn, usedBy } = neighbours(index, key);
  const names = new Map(index.systems.map((s) => [s.key, s]));
  const rows = Math.max(1, usedBy.length, dependsOn.length);
  const height = TOP + rows * ROW_H + 24;
  const centerH = Math.max(124, rows * ROW_H - 26);
  const centerY = TOP + (rows * ROW_H - 26 - centerH) / 2;
  const sideY = (count: number, i: number) => TOP + ((rows - count) * ROW_H) / 2 + i * ROW_H;
  const port = (count: number, i: number) => centerY + (centerH * (i + 1)) / (count + 1);

  const side = (edges: HubEdge[], left: boolean) =>
    edges.map((edge, i) => {
      const other = names.get(left ? edge.from : edge.to);
      if (!other) return '';
      const x = left ? LEFT_X : RIGHT_X;
      const y = sideY(edges.length, i);
      const mid = y + BOX_H / 2;
      const target = port(edges.length, i);
      // Bend near the middle box, so the long run beside the other box carries the labels.
      const bend = left ? CENTER_X - 22 : CENTER_X + CENTER_W + 22;
      const d = left
        ? `M${x + SIDE_W} ${mid}H${bend}V${target}H${CENTER_X}`
        : `M${CENTER_X + CENTER_W} ${target}H${bend}V${mid}H${x}`;
      const { what, where } = evidenceSummary(edge, index);
      const labelX = left ? x + SIDE_W + 8 : bend + 8;
      const labelY = mid - 6;
      return html`<g class="callout-link${isDeclaredOnly(edge) ? ' is-declared' : ''}${left ? '' : ' is-now'}">
  <path class="callout-edge" d="${d}" marker-end="url(#callout-arrow${left ? '' : '-now'})"/>
  ${what ? html`<text class="callout-note" x="${labelX}" y="${labelY}">${fit(what, 18)}<title>${what}</title></text>` : ''}
  <text class="callout-note" x="${labelX}" y="${mid + 14}">${fit(where, 18)}<title>${where}</title></text>
</g>
<a class="callout-system" href="${base}s/${other.key}.html">
  <title>${other.name}</title>
  <rect class="callout-box" x="${x}" y="${y}" width="${SIDE_W}" height="${BOX_H}"/>
  <text class="callout-name" x="${x + 12}" y="${y + 22}">${fit(other.name, 24)}</text>
  <text class="callout-note" x="${x + 12}" y="${y + 39}">${fit(other.owner ?? other.source, 28)}</text>
</a>`;
    });

  const counts = system.counts;
  const lines = [
    system.owner ? `OWNER  ${system.owner}` : undefined,
    system.domain ? `DOMAIN ${system.domain}` : undefined,
    `${counts.diagrams} diagram${counts.diagrams === 1 ? '' : 's'} · ${counts.decisions} decision${counts.decisions === 1 ? '' : 's'}`,
  ].filter((line): line is string => line !== undefined);

  return html`<svg class="callout" viewBox="0 0 ${WIDTH} ${height}" width="${WIDTH}" height="${height}" role="group" aria-label="${system.name}: ${usedBy.length} systems depend on it, it depends on ${dependsOn.length}">
<defs>
  <marker id="callout-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="plan-head" d="M0 0 10 5 0 10z"/></marker>
  <marker id="callout-arrow-now" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="plan-head is-now" d="M0 0 10 5 0 10z"/></marker>
</defs>
<text class="plan-domain" x="${LEFT_X}" y="22">Used by</text>
<text class="plan-domain" x="${RIGHT_X}" y="22">Depends on</text>
${
  // The axis stops short of the system in the middle, which it would otherwise cross.
  centerY <= 32
    ? html`<line class="callout-axis" x1="${LEFT_X}" y1="32" x2="${CENTER_X - 12}" y2="32"/>
<line class="callout-axis" x1="${CENTER_X + CENTER_W + 12}" y1="32" x2="${WIDTH - 20}" y2="32"/>`
    : html`<line class="callout-axis" x1="${LEFT_X}" y1="32" x2="${WIDTH - 20}" y2="32"/>`
}
${usedBy.length === 0 ? html`<text class="callout-note" x="${LEFT_X}" y="${centerY + centerH / 2}">Nothing in the hub</text>` : side(usedBy, true)}
${dependsOn.length === 0 ? html`<text class="callout-note" x="${RIGHT_X}" y="${centerY + centerH / 2}">Nothing in the hub</text>` : side(dependsOn, false)}
<rect class="callout-box is-now" x="${CENTER_X}" y="${centerY}" width="${CENTER_W}" height="${centerH}"/>
<text class="callout-title" x="${CENTER_X + 14}" y="${centerY + 28}">${fit(system.name, 22)}<title>${system.name}</title></text>
<line class="callout-rule" x1="${CENTER_X}" y1="${centerY + 42}" x2="${CENTER_X + CENTER_W}" y2="${centerY + 42}"/>
${lines.map((line, i) => html`<text class="callout-note" x="${CENTER_X + 14}" y="${centerY + 62 + i * 17}">${fit(line, 32)}</text>`)}
</svg>`;
}
