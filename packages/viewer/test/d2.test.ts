import { describe, expect, it } from 'vitest';
import { krokiRenderer, localD2Renderer, markSvg } from '../src/index.js';

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

describe('D2 renderers', () => {
  it('render through Kroki with the d2 type', async () => {
    const requests: string[] = [];
    const renderer = krokiRenderer({
      serverUrl: 'http://kroki.local/',
      diagramType: 'd2',
      fetch: (async (url: string) => {
        requests.push(url);
        return new Response('<svg/>', { status: 200 });
      }) as typeof fetch,
    });
    expect(await renderer.render('a -> b')).toBe('<svg/>');
    expect(requests).toEqual(['http://kroki.local/d2/svg']);
    expect(await renderer.cacheKey?.()).toBe('kroki-d2:http://kroki.local');
  });

  it('say how to install D2 when the executable is missing', async () => {
    const renderer = localD2Renderer({ binPath: 'archtrail-no-such-d2' });
    await expect(renderer.render('a -> b')).rejects.toThrow(/D2 is not installed.*--kroki/);
    await expect(renderer.cacheKey?.()).rejects.toThrow(/not installed/);
  });
});

describe('markSvg on D2 drawings', () => {
  // D2 names each shape and connection by its absolute id, base64-encoded as a class, with
  // HTML entities escaped first (`->` is written `-&gt;`).
  const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100"><g>
<g class="${b64('shop')}"><g class="shape"><rect x="0" y="0" width="400" height="100"/></g></g>
<g class="${b64('shop.web')}"><g class="shape"><rect x="10" y="40" width="80" height="30"/></g><text x="20" y="60">Web</text></g>
<g class="${b64('psp')}"><g class="shape"><rect x="300" y="40" width="80" height="30"/></g><text x="310" y="60">PSP</text></g>
<g class="${b64('(shop.web -&gt; psp)[0]')}"><path d="M90,55 L300,55" fill="none"/></g>
<g class="${b64('shop.(web &lt;- api)[0]')}"><path d="M50,70 L50,90" fill="none"/></g>
</g></svg>`;

  it('finds shapes and connections by their ids, also inside containers and reversed', () => {
    const { svg, missed } = markSvg(source, {
      elements: [{ kind: 'added', id: 'shop.web', label: 'Not the label' }],
      relations: [
        { kind: 'added', from: 'shop.web', to: 'psp', occurrence: 0 },
        { kind: 'changed', from: 'shop.api', to: 'shop.web', occurrence: 0 },
      ],
    });
    expect(missed).toEqual({ elements: [], relations: [] });
    expect(svg).toContain('<path d="M90,55 L300,55" fill="none" stroke="#d23a26"');
  });
});
