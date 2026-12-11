# @archtrail/core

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

## 0.6.0

### Minor Changes

- 3f99352: D2 as a diagram source: `.d2` files and `d2` blocks in Markdown. Shapes become elements, with a kind from their `shape` (person, cylinder, queue, cloud, package), containers become their children's parents, and connections become relations; the columns of a `sql_table` belong to the table. D2 renders at build time with Kroki next to `--kroki`, else with the local `d2` executable (`ARCHTRAIL_D2`, or the PATH); the Docker image includes D2. History, `diff` and the visual diff work as for the other formats.
- fbd7246: Docs pages: `pages: <dir>` in the config file (or `--pages <dir>`) turns a directory of Markdown files into pages under a Docs tab, with the other pages beside them, links to diagrams, decisions and other pages, and their images copied into the site. `home: docs` opens the site on the Docs home page and moves the diagrams list to `diagrams.html`. Headings in decisions and pages get GitHub-style ids, so `#anchor` links work.
- 1aaee2b: Read more of the PlantUML and Mermaid found in real repositories: official C4-PlantUML URLs render from PlantUML's bundled copy instead of failing, dotted sequence aliases, `[ … ]` descriptions, stereotypes before `as`, multi-line Mermaid Markdown strings, links and `%%{init}%%` directives, legacy activity diagrams reported as unsupported, procedure bodies ignored, and fewer false typo warnings.
- 52db991: draw.io as a diagram source: `.drawio` files (one diagram per page, compressed or not) and `.drawio.svg` files. Labelled shapes become elements, with a kind from the shape (cylinder, actor, queue, cube, containers), and arrows between them relations, also when an arrow was drawn next to a shape without being connected to it. A `.drawio.svg` shows as draw.io drew it; a `.drawio` is drawn as a schematic, with nothing to install. History, `diff` and the visual diff work as for the other formats. `validate` reports unreadable files and arrows that lead to no labelled shape.
- beb768e: `architecture.json` and the webhook events are frozen at `schemaVersion` 1, with a documented compatibility policy: releases only add optional fields and values to the open lists (`format`, element `kind`, event names). The schemas now accept values a later version may add, and the hub reads manifests from newer archtrail versions: an unknown element kind becomes `element`, an unknown format is shown as written. `ELEMENT_KINDS` and `DIAGRAM_FORMATS` list the values this version writes.
- a9fbd5d: Structurizr DSL as a diagram source: each view of a `.dsl` workspace (system landscape, system context, container, component, dynamic) is a diagram, drawn as C4-PlantUML by the PlantUML renderer already configured (a local jar or Kroki). Each view's model holds what it shows: people, software systems, containers and components, and the relationships between them, moved up to the nearest shown parent as in Structurizr. History, `diff` and the visual diff work as for the other formats; `validate` reports workspaces it cannot read and statements left out of the model.

### Patch Changes

- 9835dd1: Documentation moved to archtrail's own site, https://archtrail.github.io/archtrail/, built by archtrail from this repository. `model-skipped` warnings link to its supported syntax page, `archtrail --help` to the site, and the CLI README is now a short introduction that links to the reference.

## 0.5.0

### Minor Changes

- 4b4ac1e: `archtrail init --agents` tells AI coding agents to keep the diagrams current: the same rules in `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md` and a Cursor rule (in a marked section, so existing content stays and running it again updates them), and the archtrail MCP server in `.mcp.json`. `archtrail diff` and the pull request comment mark the diagrams an AI agent changed (as author or `Co-authored-by:`), with a note asking reviewers to check them against the code; more agents can be named under `agents` in the config file. Commits read from git now carry the author's email.
- b9fca44: New package `@archtrail/hub`: reads `archtrail.hub.yml`, downloads and checks `architecture.json` manifests, and indexes many repositories into systems, elements, a cross-system dependency graph (drawn arrows and declared `dependsOn`, each with its evidence), a catalog by owner and domain, and search. `architecture.json` now records the diagrams directory relative to the repository root (`repository.directory`), so the hub can link to diagram files.
- 7b5a395: Repositories say which system they describe: `system:` in the root `architecture.yml`, or a Backstage `catalog-info.yaml` at the repository root, whose owner and domain also become defaults for every diagram. The system is written to `architecture.json`, where the hub will use it to link repositories.

### Patch Changes

- 9620976: Replies in sequence diagrams (dotted arrows in Mermaid; dashed arrows in PlantUML sequence diagrams) are marked `reply` in the model and `architecture.json`, and the hub no longer counts them as dependencies: "Payments -->> Orders: charged" no longer makes Payments depend on Orders.

## 0.4.0

### Minor Changes

- 390b729: Architecture Decision Records in the MADR and adr-tools formats are shown in the site: a page per record, a list of them, a Decisions panel (`d`) on the diagrams a record links to or whose elements it names, and a Decisions section on element pages. archtrail finds them in `.adr-dir`, `docs/adr`, `docs/decisions` and similar directories, or where `--decisions` or `decisions` in the config file says. `architecture.json` lists them with the diagrams and elements they are about, and `validate` warns about front matter that names diagrams that do not exist. New in core: `readDecisions`, `parseDecision`, `mentionedElements`.
- 850b4d3: `validate` reads the elements and relations of each diagram. It warns about element names in different diagrams that look like a typo of each other ("Payment Service" and "Payment Servce") and about lines it could not read, and notes diagrams outside the supported syntax subset with a new `info` severity that never fails. An `elements:` section in `architecture.yml` declares synonyms (`Orders DB: [PostgreSQL]`) and names that only look alike (`distinct`).
- bc57d3a: `architecture.json` now carries the model: every element and relation, merged across diagrams (declared synonyms included), with the diagrams and lines they come from, and per diagram the keys of its elements or why it has no model. A JSON Schema describes the file; it ships as `@archtrail/core/schema.json` and every manifest points to it in `$schema`. New in core: `buildProjectModel`. New `buildSite` option: `identity`.
- ec7ec64: New `archtrail diff <base>[..<head>]` command: which diagrams were added, removed or modified between two versions, and in each, which elements and relations were added, removed or changed. `main...HEAD` compares from where a branch started, like a pull request; a single revision compares with the working tree. Output as text, JSON or Markdown (also written to the GitHub Actions job summary). New in core: `diffArchitecture`, `discoverProjectAtRevision`, `mergeBase`.
- f59a100: Extract a model (elements and relations) from Mermaid flowcharts and sequence diagrams with `extractModel`. Elements are identified across diagrams by their normalized label; statements outside the supported subset are reported as skipped.
- 9926431: `extractModel` also reads PlantUML component, deployment and sequence diagrams and C4-PlantUML (elements, boundaries, relations, technology and description). Class, state, activity and other diagram types are reported as outside the supported subset.
- 2905365: Review context in `archtrail diff --format markdown`: each changed diagram names its owners (its `owner` metadata, else `CODEOWNERS`) and the other diagrams that show a changed element, with theirs. Issue keys such as `PAY-123` in the range's commit messages and in `--ticket-text` are linked through `tickets.url` in the config file; `--format json` lists them in `tickets`. Diagrams without an `owner` now take it from `CODEOWNERS` everywhere (site, search, `validate`). Labels can no longer mention GitHub users in the Markdown. New in core: `parseCodeOwners`, `ownersOf`, `readCodeOwners`, `findTicketKeys`, `ticketUrl`, `isTicketKey`, `listCommits`.
- 32b477f: PlantUML diagrams may no longer read URLs or files outside the project while they render, so a pull request from a fork cannot make CI read its files or call out. `!include` of the standard library and of relative paths inside the project still works. URLs and absolute paths are refused unless a prefix is allowed with `allowIncludes` in the config file or `--allow-include`; `validate` reports them as `plantuml-file-access` errors. The jar now runs in PlantUML's `ALLOWLIST` security profile, from the project directory. New in core: `plantUmlFileAccess`, `describeFileAccess`. New in viewer: `includeRoot` and `allowUrls` options of `javaPlantUmlRenderer`.
- f6ffb1d: `archtrail report [<from>..<to>]`: an audit trail of the architecture, in Markdown or JSON. For each diagram, every change to its model (first-parent history, so a merged pull request is one change) with commit, author, date, pull request, approvers (from the GitHub API with `GITHUB_TOKEN`), tickets, owners and linked decisions. `listCommits` in core now returns `parents` and takes `firstParent`, and lists the whole history without a base.
- cedaa81: Strict mode: `strict` rules in the config file mark code paths and the diagrams that describe them, and `archtrail diff --strict` exits with 1 when such code changed without those diagrams. The result is in the JSON (`strict`) and in the Markdown, as a warning. New in core: `changedFiles`.
- f5d1f3d: `archtrail diff --images <dir>` writes before and after images of each changed diagram, marked like a revised drawing: what did not change fades, added elements are framed and tagged NEW, changed ones CHANGED, removed ones REMOVED on the before image, and changed relations are redrawn in the accent colour. Works on PlantUML and Mermaid SVG. New in viewer: `markSvg`. New in core: `diagramMarks`.

## 0.2.1

### Patch Changes

- d225ae4: Published through npm trusted publishing: no long-lived npm token, provenance attached automatically.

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
