import { describe, expect, it } from 'vitest';
import { browserMermaidRenderer, krokiRenderer, systemBrowser } from '../src/index.js';

describe('krokiRenderer for Mermaid', () => {
  it('posts to the Mermaid endpoint, with its own cache key', async () => {
    const urls: string[] = [];
    const renderer = krokiRenderer({
      serverUrl: 'http://kroki.local',
      diagramType: 'mermaid',
      fetch: async (url) => {
        urls.push(String(url));
        return new Response('<svg/>', { status: 200 });
      },
    });
    await renderer.render('flowchart TD\n  A-->B');
    expect(urls).toEqual(['http://kroki.local/mermaid/svg']);
    expect(await renderer.cacheKey?.()).toBe('kroki-mermaid:http://kroki.local');
  });
});

// Runs where a browser is installed (developer machines, GitHub-hosted runners); it never
// downloads one.
const browser = await systemBrowser();

describe.runIf(browser)('browserMermaidRenderer', () => {
  it('renders valid diagrams and reports syntax errors', async () => {
    const renderer = browserMermaidRenderer({ executablePath: browser as string });
    try {
      const svg = await renderer.render('flowchart TD\n  Checkout-->Payments');
      expect(svg).toContain('<svg');
      expect(svg).toContain('Checkout');
      await expect(renderer.render('flowchart TD\n  A-->')).rejects.toThrow(/^Mermaid: /);
      // A failure leaves the page usable.
      await expect(renderer.render('sequenceDiagram\n  A->>B: hi')).resolves.toContain('<svg');
      expect(await renderer.cacheKey?.()).toMatch(/^mermaid-browser:\d+\.\d+\.\d+:redline$/);
    } finally {
      await renderer.close();
    }
  }, 60_000);
});
