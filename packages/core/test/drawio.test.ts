import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  drawioCells,
  drawioLayout,
  drawioPages,
  isDiagramFile,
  parseDiagramFile,
  validateDiagrams,
} from '../src/index.js';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/model/drawio/${name}`, import.meta.url), 'utf8');

const page = (name: string, cells: string) =>
  `<diagram id="${name}" name="${name}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram>`;
const box = (id: string, label: string, x = 0) =>
  `<mxCell id="${id}" value="${label}" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="80" height="40" as="geometry"/></mxCell>`;

describe('draw.io files', () => {
  it('are .drawio and .drawio.svg, not any SVG', () => {
    for (const path of ['a.drawio', 'A.DRAWIO', 'docs/a.drawio.svg']) {
      expect(isDiagramFile(path), path).toBe(true);
    }
    for (const path of ['a.svg', 'a.drawio.png', 'a.drawio.bak', 'drawio']) {
      expect(isDiagramFile(path), path).toBe(false);
    }
  });

  it('give one diagram per page, titled with the page names', () => {
    const file = `<mxfile>${page('Context', box('a', 'A'))}${page('Page-2', box('b', 'B'))}</mxfile>`;
    const diagrams = parseDiagramFile('arch/system.drawio', file);
    expect(diagrams.map(({ id, title, format }) => ({ id, title, format }))).toEqual([
      { id: 'arch-system-drawio', title: 'Context', format: 'drawio' },
      { id: 'arch-system-drawio-2', title: 'system (2)', format: 'drawio' },
    ]);
    expect(diagrams[1]?.code).toMatch(/^<mxGraphModel>.*value="B".*<\/mxGraphModel>$/);
  });

  it('take the page name as the title, or the file name for a default page name', () => {
    const [diagram] = parseDiagramFile('shapes.drawio', fixture('shapes.drawio'));
    expect(diagram).toMatchObject({ id: 'shapes-drawio', title: 'Shapes', line: 3 });
    expect(parseDiagramFile('c.drawio', fixture('compressed.drawio'))[0]?.title).toBe('c');
    expect(diagram?.code.startsWith('<mxGraphModel')).toBe(true);
  });

  it('keep a .drawio.svg whole: the picture is the file', () => {
    const svg = fixture('picture.drawio.svg');
    const [diagram] = parseDiagramFile('picture.drawio.svg', svg);
    expect(diagram).toMatchObject({
      id: 'picture-drawio-svg',
      title: 'picture',
      code: svg.trim(),
      line: 1,
    });
  });

  it('keep an unreadable file whole, and validation says why', () => {
    const diagrams = parseDiagramFile('broken.drawio', '<mxfile><nothing/></mxfile>');
    expect(diagrams).toHaveLength(1);
    expect(validateDiagrams(diagrams)).toMatchObject([
      { severity: 'error', rule: 'drawio', message: expect.stringContaining('No draw.io diagram') },
    ]);
  });

  it('warn only when a .drawio.svg has no diagram inside: the picture still shows', () => {
    const diagrams = parseDiagramFile(
      'plain.drawio.svg',
      fixture('unsupported-plain-svg.drawio.svg'),
    );
    expect(validateDiagrams(diagrams).map((i) => `${i.severity}:${i.rule}`)).toEqual([
      'warning:drawio',
    ]);
  });

  it('report a page that cannot be uncompressed', () => {
    expect(() => drawioPages('<mxfile><diagram name="P">not-deflate!</diagram></mxfile>')).toThrow(
      /Cannot uncompress the draw.io page "P"/,
    );
  });

  it('report a file that is cut off, instead of drawing an empty page', () => {
    const cut = '<mxfile>\n<diagram><mxGraphModel><root><mxCell id="0"/>';
    expect(() => drawioPages(cut)).toThrow(
      'The draw.io file is incomplete: <mxfile> on line 1 is never closed.',
    );
    const diagrams = parseDiagramFile('cut.drawio', cut);
    expect(validateDiagrams(diagrams).map((i) => `${i.severity}:${i.rule}`)).toEqual([
      'error:drawio',
    ]);
  });

  it('read an empty page as an empty model', () => {
    const diagrams = parseDiagramFile(
      'empty.drawio',
      '<mxfile><diagram name="P"></diagram></mxfile>',
    );
    expect(validateDiagrams(diagrams)).toEqual([]);
  });

  it('read old compressed pages that are not URI-encoded', async () => {
    const { deflateRawSync } = await import('node:zlib');
    const xml = `<mxGraphModel><root>${box('a', 'Ünïcode 100%')}</root></mxGraphModel>`;
    const packed = deflateRawSync(Buffer.from(xml)).toString('base64');
    const [only] = drawioPages(`<mxfile><diagram>${packed}</diagram></mxfile>`);
    expect(drawioCells(only?.xml ?? '')[0]?.label).toBe('Ünïcode 100%');
  });
});

describe('drawioLayout', () => {
  it('places shapes in page coordinates, through their parents', () => {
    const cells = drawioCells(
      `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
      <mxCell id="g" value="Group" style="swimlane" vertex="1" parent="1"><mxGeometry x="100" y="50" width="300" height="200" as="geometry"/></mxCell>
      <mxCell id="a" value="A" vertex="1" parent="g"><mxGeometry x="10" y="30" width="80" height="40" as="geometry"/></mxCell>
      <mxCell id="e" edge="1" parent="g" source="a"><mxGeometry relative="1" as="geometry"><mxPoint x="200" y="50" as="targetPoint"/></mxGeometry></mxCell>
      </root></mxGraphModel>`,
    );
    const layout = drawioLayout(cells);
    expect(layout.vertices.find((v) => v.cell.id === 'a')?.box).toEqual({
      x: 110,
      y: 80,
      width: 80,
      height: 40,
    });
    // The loose end is relative to the arrow's parent; the glued end leaves the shape's border.
    expect(layout.edges[0]?.points).toEqual([
      { x: 190, y: 100 },
      { x: 300, y: 100 },
    ]);
  });
});
