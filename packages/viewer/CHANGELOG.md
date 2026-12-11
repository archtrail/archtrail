# @archtrail/viewer

## 0.7.0

### Minor Changes

- d69e342: Diagram ids, and so page URLs, include the file extension: `payments/checkout.mmd` is `payments-checkout-mmd`, its page `d/payments-checkout-mmd.html`. Two files that share a name (`api.mmd`, `api.puml`) no longer compete for one id, so adding a file never moves the page of another. Every page URL changes once with this release: links to `d/<id>.html` from outside the site need updating; links between diagrams, pages and decisions follow by themselves.
  
  Also, found by testing the CLI end to end:
  
  - `diff --images` marks added, removed and changed messages of PlantUML sequence diagrams again. PlantUML 1.2025 names their participants by alias (`data-participant-1`), which was not read, so no message was ever marked.
  - `validate` checks the syntax of diagrams that only miss required metadata, instead of reporting syntax errors only after the metadata is fixed.
  - A `.drawio` file that is cut off is an error, instead of an empty page.
  - Render errors point to the line the renderer names (PlantUML, Mermaid, D2), and PlantUML syntax errors read as one sentence.
  - A known decision status is written in lower case (`Accepted` and `accepted` are both `accepted`, `Superseded by …` is `superseded by …`), so records in either style read the same in reports, the hub and the manifest. Other statuses stay as written.
  - D2 renders are cached even when no PlantUML renderer is configured, and `build` says how many D2 diagrams it rendered and took from the cache.
  - `build` says "1 diagram page", and prints PlantUML cache numbers only when there was PlantUML to render. The config file `init` writes links to the configuration reference.
  - Unknown options are reported without Node's advice about `--`.

### Patch Changes

- d7f9aec: Safer links and comments, clearer messages:
  
  - Links taken from a manifest or a hub are only followed when they are http(s) or relative: the hub no longer links to `javascript:` or other schemes.
  - `gitlab comment` and `bitbucket comment` update only a comment archtrail's own account wrote; a comment someone else wrote with the same marker is left alone.
  - Pull request titles and diagram names cannot add links or formatting to Teams, Jira or Linear messages.
  - `notify --to linear` reports GraphQL errors, which Linear answers with HTTP 200, and `ARCHTRAIL_LINEAR_API_URL` points it at another endpoint. Jira and Linear comments are not sent again after a timeout, a rate limit's `Retry-After` is waited out (up to 30 seconds), and a network error says its cause.
  - `hub build --notify` fills in the ticket keys of the commits since the previous build, and a failed clone shows git's `fatal:` line.
  - `mcp --hub` also takes the path of `hub.json`; `serve` explains a port already in use; counts read "1 system", "1 diagram page".
  - The GitLab note only mentions faded images when it has images.
  - Site: code blocks, the diagram source and the hub plans can be scrolled from the keyboard; wide hub plans fade at the side there is more to see; on a phone, diagrams open at a readable size and the tools fit one row; every format has its glyph; the search field runs the full width.
  - Diff images of Mermaid diagrams are drawn in the site's graphite palette, and the label of a changed relation is no longer faded.
- Updated dependencies [d7f9aec]
- Updated dependencies [d69e342]
  - @archtrail/hub@0.7.0
  - @archtrail/core@0.7.0

## 0.6.0

### Minor Changes

- 3f99352: D2 as a diagram source: `.d2` files and `d2` blocks in Markdown. Shapes become elements, with a kind from their `shape` (person, cylinder, queue, cloud, package), containers become their children's parents, and connections become relations; the columns of a `sql_table` belong to the table. D2 renders at build time with Kroki next to `--kroki`, else with the local `d2` executable (`ARCHTRAIL_D2`, or the PATH); the Docker image includes D2. History, `diff` and the visual diff work as for the other formats.
- fbd7246: Docs pages: `pages: <dir>` in the config file (or `--pages <dir>`) turns a directory of Markdown files into pages under a Docs tab, with the other pages beside them, links to diagrams, decisions and other pages, and their images copied into the site. `home: docs` opens the site on the Docs home page and moves the diagrams list to `diagrams.html`. Headings in decisions and pages get GitHub-style ids, so `#anchor` links work.
- 1aaee2b: Read more of the PlantUML and Mermaid found in real repositories: official C4-PlantUML URLs render from PlantUML's bundled copy instead of failing, dotted sequence aliases, `[ … ]` descriptions, stereotypes before `as`, multi-line Mermaid Markdown strings, links and `%%{init}%%` directives, legacy activity diagrams reported as unsupported, procedure bodies ignored, and fewer false typo warnings.
- 52db991: draw.io as a diagram source: `.drawio` files (one diagram per page, compressed or not) and `.drawio.svg` files. Labelled shapes become elements, with a kind from the shape (cylinder, actor, queue, cube, containers), and arrows between them relations, also when an arrow was drawn next to a shape without being connected to it. A `.drawio.svg` shows as draw.io drew it; a `.drawio` is drawn as a schematic, with nothing to install. History, `diff` and the visual diff work as for the other formats. `validate` reports unreadable files and arrows that lead to no labelled shape.
- a9fbd5d: Structurizr DSL as a diagram source: each view of a `.dsl` workspace (system landscape, system context, container, component, dynamic) is a diagram, drawn as C4-PlantUML by the PlantUML renderer already configured (a local jar or Kroki). Each view's model holds what it shows: people, software systems, containers and components, and the relationships between them, moved up to the nearest shown parent as in Structurizr. History, `diff` and the visual diff work as for the other formats; `validate` reports workspaces it cannot read and statements left out of the model.
- 0f4d7de: Accessibility pass on the viewer and the hub: a skip link and a `main` landmark on every page; the diagram canvas names its keyboard controls; a Mermaid drawing is one image named after the diagram; Escape closes the side panels and returns focus to their button; toolbar buttons have accessible names that start with their visible text; the theme button reports its state; decorative arrows are hidden from screen readers; links in the light theme reach 4.5:1 contrast; the hub's plan and callout drawings keep their system links reachable by screen readers.

### Patch Changes

- a9fbd5d: Visual diffs find C4-PlantUML elements and relations by their alias again with PlantUML 1.2025, which draws C4 macros without qualified names: they were found only by label, and changed relations were not marked.
- 8ef4fc2: Keep the title block on one row when a page has three count cells (the hub), instead of wrapping "Drawn with" onto a second row.
- Updated dependencies [3f99352]
- Updated dependencies [fbd7246]
- Updated dependencies [9835dd1]
- Updated dependencies [1aaee2b]
- Updated dependencies [52db991]
- Updated dependencies [beb768e]
- Updated dependencies [a9fbd5d]
  - @archtrail/core@0.6.0
  - @archtrail/hub@0.6.0

## 0.5.0

### Minor Changes

- 0ad7cb3: `archtrail hub build` builds one static site for many repositories, listed in `archtrail.hub.yml`: repositories are cloned with a token (private ones included) or their published `architecture.json` is downloaded. The site draws the organization as a site plan (one lane per domain, arrows between systems), gives each system a page with who uses it, what it uses and the diagram and line behind each arrow, lists owners, and searches every system, element, diagram and decision. `hub.json` and each repository's manifest are written next to it.
- 7b5a395: Repositories say which system they describe: `system:` in the root `architecture.yml`, or a Backstage `catalog-info.yaml` at the repository root, whose owner and domain also become defaults for every diagram. The system is written to `architecture.json`, where the hub will use it to link repositories.

### Patch Changes

- Updated dependencies [4b4ac1e]
- Updated dependencies [b9fca44]
- Updated dependencies [9620976]
- Updated dependencies [7b5a395]
  - @archtrail/core@0.5.0
  - @archtrail/hub@0.5.0

## 0.4.0

### Minor Changes

- 390b729: Architecture Decision Records in the MADR and adr-tools formats are shown in the site: a page per record, a list of them, a Decisions panel (`d`) on the diagrams a record links to or whose elements it names, and a Decisions section on element pages. archtrail finds them in `.adr-dir`, `docs/adr`, `docs/decisions` and similar directories, or where `--decisions` or `decisions` in the config file says. `architecture.json` lists them with the diagrams and elements they are about, and `validate` warns about front matter that names diagrams that do not exist. New in core: `readDecisions`, `parseDecision`, `mentionedElements`.
- bc57d3a: `architecture.json` now carries the model: every element and relation, merged across diagrams (declared synonyms included), with the diagrams and lines they come from, and per diagram the keys of its elements or why it has no model. A JSON Schema describes the file; it ships as `@archtrail/core/schema.json` and every manifest points to it in `$schema`. New in core: `buildProjectModel`. New `buildSite` option: `identity`.
- 32b477f: PlantUML diagrams may no longer read URLs or files outside the project while they render, so a pull request from a fork cannot make CI read its files or call out. `!include` of the standard library and of relative paths inside the project still works. URLs and absolute paths are refused unless a prefix is allowed with `allowIncludes` in the config file or `--allow-include`; `validate` reports them as `plantuml-file-access` errors. The jar now runs in PlantUML's `ALLOWLIST` security profile, from the project directory. New in core: `plantUmlFileAccess`, `describeFileAccess`. New in viewer: `includeRoot` and `allowUrls` options of `javaPlantUmlRenderer`.
- 58fdb86: The site now has a page per element (`e/<key>.html`): the diagrams it appears in, with the line and the name it has there, its owners, domains and tags, and every relation to and from it. `elements.html` lists all elements by kind. The index search also matches element names and lists the matching elements, new filters narrow diagrams by owner, domain and tag, and both are kept in the URL so results can be linked. Diagram pages get an elements panel (`e`) linking to each element's page.
- 485130a: The site has tabs for Diagrams, Elements and Decisions, with their counts, when it has more than diagrams. Element and decision pages link back to their list, and their header search opens it, filtered. `elements.html` shows elements as cards with a search and a kind filter, `decisions.html` gets a search, and both keep them in the URL. The index search still finds diagrams by the elements they draw, and links to the same search on the elements page instead of listing elements itself. `/` focuses the search on every page.
- f5d1f3d: `archtrail diff --images <dir>` writes before and after images of each changed diagram, marked like a revised drawing: what did not change fades, added elements are framed and tagged NEW, changed ones CHANGED, removed ones REMOVED on the before image, and changed relations are redrawn in the accent colour. Works on PlantUML and Mermaid SVG. New in viewer: `markSvg`. New in core: `diagramMarks`.

### Patch Changes

- de6acee: Marks on diagrams wider than 800 units grow with them, so tags stay readable when a wide diagram is shown scaled down.
- Updated dependencies [390b729]
- Updated dependencies [850b4d3]
- Updated dependencies [bc57d3a]
- Updated dependencies [ec7ec64]
- Updated dependencies [f59a100]
- Updated dependencies [9926431]
- Updated dependencies [2905365]
- Updated dependencies [32b477f]
- Updated dependencies [f6ffb1d]
- Updated dependencies [cedaa81]
- Updated dependencies [f5d1f3d]
  - @archtrail/core@0.4.0

## 0.2.1

### Patch Changes

- d225ae4: Published through npm trusted publishing: no long-lived npm token, provenance attached automatically.
- Updated dependencies [d225ae4]
  - @archtrail/core@0.2.1

## 0.2.0

### Minor Changes

- af2e347: First public release (v0.2): CLI and distribution.
  
  - `archtrail build`, `serve --watch`, `init` and `validate`
  - `archtrail.config.yml`: sources, ignore patterns, title, theme, renderer
  - Diagram metadata (owner, domain, tags) from frontmatter or `architecture.yml`
  - `architecture.json` manifest with `schemaVersion`
  - Pluggable rendering: `local` (PlantUML JAR, headless browser for Mermaid) or `kroki`; public servers only on opt-in
  - Render cache keyed by diagram content
  - `validate --format github`: workflow annotations and a job summary
  - Mermaid bundled with the viewer: works offline and under a strict CSP
  - Standalone archives for Linux, macOS and Windows, install scripts, Docker image on GHCR

### Patch Changes

- Updated dependencies [af2e347]
  - @archtrail/core@0.2.0
