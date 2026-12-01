import { Marked, type Tokens } from 'marked';
import { escapeHtml } from './html.js';

/**
 * Renders a decision record's Markdown for a page under a strict CSP.
 *
 * Raw HTML is shown as text, never as markup. Links keep only safe targets: web and mail
 * links and anchors as written, relative links through `links` (a diagram or another
 * decision on the site); other relative links, whose files are not on the site, become
 * plain text. Images show their alternative text: the site has no copy of them.
 */
export function renderMarkdown(markdown: string, links: Readonly<Record<string, string>>): string {
  const marked = new Marked({
    gfm: true,
    async: false,
    renderer: {
      html({ text }: Tokens.HTML | Tokens.Tag) {
        return escapeHtml(text);
      },
      link({ href, title, tokens }: Tokens.Link) {
        const inner = this.parser.parseInline(tokens);
        const target = safeHref(href, links);
        if (target === undefined) return `<span class="dead-link">${inner}</span>`;
        const titleAttribute = title ? ` title="${escapeHtml(title)}"` : '';
        return `<a href="${escapeHtml(target)}"${titleAttribute}>${inner}</a>`;
      },
      image({ text }: Tokens.Image) {
        return text ? `<span class="image-alt">[${escapeHtml(text)}]</span>` : '';
      },
    },
  });
  return marked.parse(markdown) as string;
}

function safeHref(href: string, links: Readonly<Record<string, string>>): string | undefined {
  const value = href.trim();
  if (/^(?:https?:|mailto:)/i.test(value) || value.startsWith('#')) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return undefined;
  const [path = '', anchor] = value.split('#', 2);
  let decoded = path;
  try {
    decoded = decodeURI(path);
  } catch {
    // Keep the target as written.
  }
  // A link to one diagram of a Markdown file is keyed with its anchor.
  const exact = anchor ? links[`${decoded}#${anchor}`] : undefined;
  if (exact !== undefined) return exact;
  const page = links[decoded];
  if (page === undefined) return undefined;
  return anchor && !page.startsWith('../d/') ? `${page}#${anchor}` : page;
}
