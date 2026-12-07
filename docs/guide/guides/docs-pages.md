---

title: Docs pages
description: Guides, runbooks and arc42 next to the diagrams, under a Docs tab
order: 13
---

A site can carry its own documentation: guides, an arc42 document, runbooks, a getting-started page. These pages are an example: this whole site is `archtrail build` on the archtrail repository ([decision 11](../../decisions/0011-docs-pages-are-a-product-feature.md)).

## Set up

Point `pages` in the [config file](../reference/configuration.md) at a directory of Markdown files, or pass `--pages <dir>`:

```yaml
pages: docs/guide
home: docs # optional: open the site on the Docs home page
```

Every `.md` file in that directory and below becomes a page under a Docs tab, with the other pages beside it. There is no default directory: a `docs` directory often holds files that are not meant for the site.

## Pages

- **Title** from `title` in the front matter, else the first `#` heading, else the file name. `description` shows under the title.
- **Order**: `README.md` or `index.md` at the top is the Docs home page and comes first; then by `order` in the front matter, else a number prefix of the file name (`01-install.md`), else by path.
- **Groups**: pages in a subdirectory are grouped under its name: `guides/ci.md` is under Guides.

```markdown
---

title: Getting started
description: Install archtrail, set up a repository, preview and publish its site
order: 1
---

## Install

...
```

## Links and images

- **Links** to other pages, to diagram files and to decision records go to their pages on the site, `#anchors` included: headings get the same ids as on GitHub, so the same Markdown works in both places.
- A page lists the diagrams it links to under its text.
- **Images** inside the pages directory are copied into the site. An image outside it, or missing, is a `page` warning in `validate`.
- Raw HTML is shown as text, and links to files that are not on the site become plain text, as in decisions. Link to anything else with a full URL.

## Opening on the docs

With `home: docs`, the site opens on the Docs home page and the diagrams list moves to `diagrams.html`: a project site whose first page explains the project. Without it, the site opens on the diagrams, and the Docs tab is one tab among the others.
