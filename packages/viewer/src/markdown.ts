import { Marked, type Tokens } from 'marked';
import { escapeHtml } from './html.js';

export interface RenderMarkdownOptions {
  /** Relative image targets as written, mapped to their URL on the site. Others show their text. */
  images?: Readonly<Record<string, string>>;
}

/**
 * Renders a decision record's or a page's Markdown for a page under a strict CSP.
 *
 * Raw HTML is shown as text, never as markup. Links keep only safe targets: web and mail
 * links and anchors as written, relative links through `links` (a diagram, a decision or
 * a page on the site); other relative links, whose files are not on the site, become
 * plain text. Images show when `options.images` has a copy of them on the site, else their
 * alternative text. Headings get GitHub-style ids, so `#anchor` links keep working.
 */
export function renderMarkdown(
  markdown: string,
  links: Readonly<Record<string, string>>,
  options: RenderMarkdownOptions = {},
): string {
  const images = options.images ?? {};
  const slugs = new Map<string, number>();
  const marked = new Marked({
    gfm: true,
    async: false,
    renderer: {
      code({ text, lang }: Tokens.Code) {
        // A code block scrolls sideways: tabindex lets the keyboard scroll it too.
        const language = (lang ?? '').match(/^[\w+-]+/)?.[0];
        const cls = language ? ` class="language-${escapeHtml(language)}"` : '';
        return `<pre tabindex="0"><code${cls}>${escapeHtml(text)}</code></pre>\n`;
      },
      html({ text }: Tokens.HTML | Tokens.Tag) {
        return escapeHtml(text);
      },
      heading({ tokens, depth, text }: Tokens.Heading) {
        const base = slug(text);
        const count = slugs.get(base) ?? 0;
        slugs.set(base, count + 1);
        const id = count === 0 ? base : `${base}-${count}`;
        return `<h${depth} id="${escapeHtml(id)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      link({ href, title, tokens }: Tokens.Link) {
        const inner = this.parser.parseInline(tokens);
        const target = safeHref(href, links);
        if (target === undefined) return `<span class="dead-link">${inner}</span>`;
        const titleAttribute = title ? ` title="${escapeHtml(title)}"` : '';
        return `<a href="${escapeHtml(target)}"${titleAttribute}>${inner}</a>`;
      },
      image({ href, title, text }: Tokens.Image) {
        const src = images[decode(href.trim().split('#')[0] ?? '')];
        if (src !== undefined) {
          const titleAttribute = title ? ` title="${escapeHtml(title)}"` : '';
          return `<img src="${escapeHtml(src)}" alt="${escapeHtml(text)}"${titleAttribute} loading="lazy">`;
        }
        return text ? `<span class="image-alt">[${escapeHtml(text)}]</span>` : '';
      },
    },
  });
  return marked.parse(markdown) as string;
}

/** GitHub's heading anchors: lower case, punctuation dropped, spaces as hyphens. */
export function slug(text: string): string {
  return text
    .replace(/<[^>]*>/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

function decode(text: string): string {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

function safeHref(href: string, links: Readonly<Record<string, string>>): string | undefined {
  const value = href.trim();
  if (/^(?:https?:|mailto:)/i.test(value) || value.startsWith('#')) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return undefined;
  const [path = '', anchor] = value.split('#', 2);
  const decoded = decode(path);
  // A link to one diagram of a Markdown file, or to a heading of a page, is keyed with its anchor.
  const exact = anchor ? links[`${decoded}#${anchor}`] : undefined;
  if (exact !== undefined) return exact;
  const page = links[decoded];
  if (page === undefined) return undefined;
  return anchor && !page.startsWith('../d/') && !page.includes('#') ? `${page}#${anchor}` : page;
}
