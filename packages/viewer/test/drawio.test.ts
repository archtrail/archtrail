import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type DiagramSource, extractModel, parseDiagramFile } from '@archtrail/core';
import { describe, expect, it } from 'vitest';
import { buildSite, drawioRenderer, markSvg, renderDrawio } from '../src/index.js';

const fixture = (name: string) =>
  readFileSync(new URL(`../../core/test/fixtures/model/drawio/${name}`, import.meta.url), 'utf8');

describe('renderDrawio', () => {
  it('returns a .drawio.svg as it is: draw.io drew it', () => {
    const svg = fixture('picture.drawio.svg');
    expect(renderDrawio(svg)).toBe(svg);
    expect(renderDrawio(`<?xml version="1.0"?>\n<!DOCTYPE svg>\n${svg}`)).toContain('content=');
  });

  it('draws a .drawio page as a schematic, with every label', () => {
    const [diagram] = parseDiagramFile('shapes.drawio', fixture('shapes.drawio'));
    const svg = renderDrawio(diagram?.code ?? '');
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="\d+" height="\d+"/);
    for (const label of ['Web App', 'Orders', 'Customer', 'App Server', 'Payment Service']) {
      expect(svg).toContain(label);
    }
    expect(svg).toContain('<ellipse'); // Session Cache
    expect(svg).toContain(' A40 '); // the cylinder's arcs
    expect(svg).not.toContain('<script');
  });

  it('escapes labels and ignores colours that are not colours', () => {
    const svg = renderDrawio(
      '<mxGraphModel><root><mxCell id="a" value="&lt;script&gt;x&lt;/script&gt; &amp; co" style="fillColor=url(javascript:x);strokeColor=#ff0000" vertex="1" parent="1"><mxGeometry width="200" height="40" as="geometry"/></mxCell></root></mxGraphModel>',
    );
    expect(svg).toContain('&lt;script&gt;x&lt;/script&gt; &amp; co');
    expect(svg).toContain('fill="#ffffff" stroke="#ff0000"');
    expect(svg).not.toContain('javascript');
  });

  it('draws an empty page', () => {
    expect(renderDrawio('<mxGraphModel/>')).toContain('Empty page');
  });

  it('fails on code that is not draw.io', async () => {
    await expect(drawioRenderer().render('flowchart TD')).rejects.toThrow(/No draw.io diagram/);
  });
});

describe('markSvg on draw.io schematics', () => {
  it('finds elements by cell id and arrows by the shapes they join', () => {
    const [diagram] = parseDiagramFile('arrows.drawio', fixture('arrows.drawio'));
    const svg = renderDrawio(diagram?.code ?? '');
    const result = markSvg(svg, {
      elements: [{ kind: 'added', id: 'db', label: 'Orders DB' }],
      relations: [{ kind: 'changed', from: 'api', to: 'db', occurrence: 0 }],
    });
    expect(result.missed).toEqual({ elements: [], relations: [] });
  });

  it('uses the ids the model gives', () => {
    const [diagram] = parseDiagramFile('arrows.drawio', fixture('arrows.drawio'));
    const result = extractModel(diagram as DiagramSource);
    expect(result.supported && result.model.elements.map((e) => e.alias)).toEqual([
      'web',
      'api',
      'db',
    ]);
  });
});

describe('buildSite with draw.io', () => {
  it('renders draw.io pages and their history without any renderer configured', async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'archtrail-drawio-'));
    try {
      const [current] = parseDiagramFile('arrows.drawio', fixture('arrows.drawio'));
      const [old] = parseDiagramFile('arrows.drawio', fixture('containers.drawio'));
      const diagram = current as DiagramSource;
      const result = await buildSite({
        diagrams: [
          diagram,
          parseDiagramFile('picture.drawio.svg', fixture('picture.drawio.svg'))[0] as DiagramSource,
        ],
        outDir,
        history: new Map([
          [
            diagram.id,
            [
              {
                commit: 'b'.repeat(40),
                date: '2026-01-02T00:00:00Z',
                author: 'A',
                subject: 'Now',
                code: diagram.code,
              },
              {
                commit: 'a'.repeat(40),
                date: '2026-01-01T00:00:00Z',
                author: 'A',
                subject: 'Then',
                code: old?.code ?? '',
              },
            ],
          ],
        ]),
      });
      expect(result.errors).toEqual([]);
      expect(await readFile(join(outDir, 'd', 'arrows-drawio.svg'), 'utf8')).toContain(
        'Orders API',
      );
      expect(await readFile(join(outDir, 'd', 'picture-drawio-svg.svg'), 'utf8')).toBe(
        fixture('picture.drawio.svg').trim(),
      );
      const page = await readFile(join(outDir, 'd', 'arrows-drawio.html'), 'utf8');
      expect(page).toContain('draw.io');
      const versions = await readdir(join(outDir, 'd', 'v'));
      expect(versions.filter((file) => file.endsWith('.svg'))).toHaveLength(2);
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });
});
