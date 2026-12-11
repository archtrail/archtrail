import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { markSvg } from '../src/index.js';
import { boundingBox, parseSvg, pathPoints, walk } from '../src/svg-tree.js';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/svg/${name}.svg`, import.meta.url), 'utf8');

/** The frames and tags the overlay draws, as `KIND@x,y`. */
function tags(svg: string): string[] {
  const overlay = svg.slice(svg.indexOf('<g class="archtrail-diff"'));
  return [...overlay.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"[^>]*>(\w+)<\/text>/g)].map(
    (m) => m[3] as string,
  );
}

describe('parseSvg and boundingBox', () => {
  it('applies nested transforms', () => {
    const root = parseSvg(
      '<svg viewBox="0 0 100 100"><g transform="translate(10, 20)"><g id="n" transform="translate(5 5) scale(2)"><rect x="-1" y="-1" width="2" height="2"/></g></g></svg>',
    );
    const node = [...walk(root)].find((n) => n.attrs.id === 'n');
    expect(node && boundingBox(node)).toEqual({ x: 13, y: 23, width: 4, height: 4 });
  });

  it('bounds text laid out as positioned tspans line by line', () => {
    const root = parseSvg(
      '<svg><text id="t" font-size="10" text-anchor="middle"><tspan x="100" y="50">Orders</tspan><tspan x="100" y="62">DB</tspan></text></svg>',
    );
    const node = [...walk(root)].find((n) => n.attrs.id === 't');
    expect(node && boundingBox(node)).toEqual({ x: 83.5, y: 42, width: 33, height: 22 });
  });

  it('bounds relative paths and arcs', () => {
    const points = pathPoints('M0,10 a5,5 0,0,0 20,0 l0,30 h-20 z');
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    expect(Math.min(...xs)).toBeLessThanOrEqual(0);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...ys)).toBe(40);
  });

  it('keeps text, decodes entities and ignores comments and CDATA styles', () => {
    const root = parseSvg(
      '<?xml version="1.0"?><svg><style><![CDATA[a>b{}]]></style><!-- <g> --><text x="1" y="2">A &amp; B</text></svg>',
    );
    expect(root.children.map((n) => n.name)).toEqual(['style', 'text']);
    expect(root.children[1]?.text).toBe('A & B');
  });
});

describe('markSvg', () => {
  it('ghosts a PlantUML diagram and frames elements by their alias', () => {
    const { svg, missed } = markSvg(fixture('plantuml-component'), {
      elements: [
        { kind: 'added', id: 'Fraud', label: 'Fraud Service' },
        { kind: 'changed', id: 'Orders', label: 'Order Service' },
      ],
      relations: [],
    });
    expect(missed).toEqual({ elements: [], relations: [] });
    expect(tags(svg)).toEqual(['NEW', 'CHANGED']);
    expect(svg).toContain('mask="url(#archtrail-diff-ghost)"');
    expect(svg).toContain('stroke-dasharray="6 4"');
    expect(svg.match(/<rect class="archtrail-paper"/g)).toHaveLength(1);
    // Still one well-formed SVG.
    expect(() => parseSvg(svg)).not.toThrow();
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
  });

  it('finds PlantUML sequence participants by their label', () => {
    const { svg, missed } = markSvg(fixture('plantuml-sequence'), {
      elements: [{ kind: 'removed', id: 'PS', label: 'Payment Service' }],
      relations: [],
    });
    expect(missed.elements).toEqual([]);
    // The head and the foot box of the participant.
    expect(tags(svg)).toEqual(['REMOVED', 'REMOVED']);
    expect(svg).toContain('fill="url(#archtrail-diff-hatch)"');
  });

  it('marks Mermaid flowchart nodes, subgraphs and edges', () => {
    const { svg, missed } = markSvg(
      fixture('mermaid-flowchart'),
      {
        elements: [
          { kind: 'added', id: 'db', label: 'Orders DB' },
          { kind: 'changed', id: 'Data', label: 'Data' },
        ],
        relations: [
          { kind: 'changed', from: 'web', to: 'api', occurrence: 0 },
          { kind: 'added', from: 'api', to: 'db', occurrence: 0 },
        ],
      },
      { idPrefix: 'x' },
    );
    expect(missed).toEqual({ elements: [], relations: [] });
    expect(tags(svg)).toEqual(['NEW', 'CHANGED']);
    expect(svg).toContain('<path d="M164,102.57434844970703L317.046875,102.57434844970703"');
    expect(svg).toContain('mask="url(#x-ghost)"');
    // The label of the changed edge is cut out of the ghosting, so it reads at full ink.
    const mask = /<mask id="x-ghost"[\s\S]*?<\/mask>/.exec(svg)?.[0] ?? '';
    expect(mask).toContain('<rect x="202" y="89.57" width="81.05" height="25" fill="#000"/>');
  });

  it('marks Mermaid sequence participants and messages', () => {
    const { svg, missed } = markSvg(fixture('mermaid-sequence'), {
      elements: [{ kind: 'added', id: 'C', label: 'Customer' }],
      relations: [{ kind: 'changed', from: 'Orders API', to: 'C', occurrence: 0 }],
    });
    expect(missed).toEqual({ elements: [], relations: [] });
    expect(tags(svg)).toEqual(['NEW', 'NEW']);
    expect(svg).toMatch(/<line x1="274" y1="161" x2="82" y2="161"[^>]*stroke-dasharray="6 4"/);
  });

  it('understands the entity and link markup of newer PlantUML versions', () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100" width="300px" height="100px" style="width:300px;height:100px;"><g>
<g class="entity" data-qualified-name="Web" id="ent0002"><rect x="10" y="40" width="80" height="30"/><text x="20" y="60">Web App</text></g>
<g class="entity" data-qualified-name="Shop.Api" id="ent0003"><rect x="200" y="40" width="80" height="30"/><text x="210" y="60">Orders API</text></g>
<g class="link" data-entity-1="ent0002" data-entity-2="ent0003" id="lnk4"><path d="M90,55 L200,55" fill="none"/><polygon points="200,55,192,51,192,59"/></g>
</g></svg>`;
    const { svg, missed } = markSvg(source, {
      elements: [{ kind: 'added', id: 'Api', label: 'Orders API' }],
      relations: [{ kind: 'added', from: 'Web', to: 'Api', occurrence: 0 }],
    });
    expect(missed).toEqual({ elements: [], relations: [] });
    expect(svg).toContain('<path d="M90,55 L200,55" fill="none" stroke="#d23a26"');
    // The tag above the box at y=34 still fits: the view box grows only when needed.
    expect(svg).toContain('viewBox="0 0 300 100"');
  });

  it('finds C4 macros by their alias, also a Structurizr identifier written with dots', () => {
    // PlantUML 1.2025 draws C4 macros without qualified names; links name the aliases.
    const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><g>
<g class="entity" data-entity="shop_web" id="entity_shop_web"><rect x="10" y="40" width="80" height="30"/><text x="20" y="60">Storefront</text></g>
<g class="entity" data-entity="psp" id="entity_psp"><rect x="200" y="40" width="80" height="30"/><text x="210" y="60">Payments</text></g>
<g class="link" data-entity-1="shop_web" data-entity-2="psp" id="link_shop_web_psp"><path d="M90,55 L200,55" fill="none"/></g>
</g></svg>`;
    const { svg, missed } = markSvg(source, {
      elements: [
        { kind: 'added', id: 'shop.web', label: 'Not the label' },
        { kind: 'changed', id: 'psp', label: 'Not the label either' },
      ],
      relations: [{ kind: 'added', from: 'shop.web', to: 'psp', occurrence: 0 }],
    });
    expect(missed).toEqual({ elements: [], relations: [] });
    expect(tags(svg)).toEqual(['NEW', 'CHANGED']);
    expect(svg).toContain('<path d="M90,55 L200,55" fill="none" stroke="#d23a26"');
  });

  it('marks PlantUML 1.2025 sequence participants and messages, named by alias', () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120"><g>
<g class="participant participant-head" data-participant="Payments"><rect x="10" y="20" width="80" height="30"/><text x="20" y="40">Payment Service</text></g>
<g class="participant participant-head" data-participant="RQ"><rect x="200" y="20" width="80" height="30"/><text x="210" y="40">Refund Queue</text></g>
<g class="message" data-participant-1="Payments" data-participant-2="Ledger"><line x1="50" y1="70" x2="240" y2="70"/></g>
<g class="message" data-participant-1="Payments" data-participant-2="RQ"><line x1="50" y1="90" x2="240" y2="90"/><polygon points="240,90,232,86,232,94"/></g>
</g></svg>`;
    const { svg, missed } = markSvg(source, {
      elements: [{ kind: 'added', id: 'RQ', label: 'Not the label' }],
      relations: [{ kind: 'added', from: 'Payments', to: 'RQ', occurrence: 0 }],
    });
    expect(missed).toEqual({ elements: [], relations: [] });
    expect(tags(svg)).toEqual(['NEW']);
    expect(svg).toContain('<line x1="50" y1="90" x2="240" y2="90" stroke="#d23a26"');
    expect(svg).not.toContain('<line x1="50" y1="70" x2="240" y2="70" stroke="#d23a26"');
  });

  it('grows the view box and pixel size when a tag would be cut off', () => {
    const source =
      '<svg viewBox="0 0 100 50" width="100px" height="50px" style="width:100px;height:50px;"><g id="elem_A"><rect x="5" y="5" width="40" height="20"/></g></svg>';
    const { svg } = markSvg(source, {
      elements: [{ kind: 'changed', id: 'A', label: 'A' }],
      relations: [],
    });
    expect(svg).toMatch(
      /^<svg viewBox="-2 -16 102 66" width="102px" height="66px" style="width:102px;height:66px;">/,
    );
  });

  it('reports what it cannot find and still returns the diagram', () => {
    const source = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    const { svg, missed } = markSvg(source, {
      elements: [{ kind: 'added', id: 'nope', label: 'Nope' }],
      relations: [{ kind: 'added', from: 'a', to: 'b', occurrence: 0 }],
    });
    expect(missed.elements).toHaveLength(1);
    expect(missed.relations).toHaveLength(1);
    expect(svg).not.toContain('archtrail-diff');
    expect(svg).toContain(
      '<rect class="archtrail-paper" x="0" y="0" width="10" height="10" fill="#ffffff"/>',
    );
  });

  it('uses the accent and paper colours it is given', () => {
    const source =
      '<svg viewBox="0 0 100 100"><g id="elem_A"><rect x="30" y="30" width="20" height="20"/></g></svg>';
    const { svg } = markSvg(
      source,
      { elements: [{ kind: 'added', id: 'A', label: 'A' }], relations: [] },
      { accent: '#0055aa', paper: '#fafafa', ghost: 0.5 },
    );
    expect(svg).toContain('stroke="#0055aa"');
    expect(svg).toContain('fill="#fafafa" fill-opacity="0.5"');
  });

  it('grows the marks on wide drawings, so tags stay readable when scaled down', () => {
    const source =
      '<svg viewBox="0 0 3200 400"><g id="elem_A"><rect x="100" y="100" width="200" height="100"/></g></svg>';
    const { svg } = markSvg(source, {
      elements: [{ kind: 'changed', id: 'A', label: 'A' }],
      relations: [],
    });
    expect(svg).toContain('font-size="40"');
    expect(svg).toContain('stroke-width="8" stroke-dasharray="24 16"');
  });
});
