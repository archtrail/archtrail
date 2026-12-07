# @archtrail/cli

## 0.5.0

### Minor Changes

- 4b4ac1e: `archtrail init --agents` tells AI coding agents to keep the diagrams current: the same rules in `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md` and a Cursor rule (in a marked section, so existing content stays and running it again updates them), and the archtrail MCP server in `.mcp.json`. `archtrail diff` and the pull request comment mark the diagrams an AI agent changed (as author or `Co-authored-by:`), with a note asking reviewers to check them against the code; more agents can be named under `agents` in the config file. Commits read from git now carry the author's email.
- 0ad7cb3: `archtrail hub build` builds one static site for many repositories, listed in `archtrail.hub.yml`: repositories are cloned with a token (private ones included) or their published `architecture.json` is downloaded. The site draws the organization as a site plan (one lane per domain, arrows between systems), gives each system a page with who uses it, what it uses and the diagram and line behind each arrow, lists owners, and searches every system, element, diagram and decision. `hub.json` and each repository's manifest are written next to it.
- 241467b: `archtrail init --hub` sets up a hub repository: `archtrail.hub.yml` and a workflow that builds the hub every night, on demand and when a repository publishes (`repository_dispatch` of type `archtrail-published`, which the `architecture.yml` workflow from `archtrail init` now sends when `ARCHTRAIL_HUB` is set). `archtrail hub build --previous <hub.json> --notify` compares every cloned repository that changed since the last build and sends `architecture.merged` for each, so one webhook covers the whole organization.
- de1cab7: `archtrail mcp` runs a Model Context Protocol server, so AI coding agents can ask which systems exist, who owns them, what depends on what (with the diagram and line behind each dependency), where an element is drawn and which decisions shaped it, and can check their own diagram edits before committing (`check_diagrams`). It works on one repository, re-reading the diagrams on every question, or on a whole organization with `--hub`.
- 7b5a395: Repositories say which system they describe: `system:` in the root `architecture.yml`, or a Backstage `catalog-info.yaml` at the repository root, whose owner and domain also become defaults for every diagram. The system is written to `architecture.json`, where the hub will use it to link repositories.

### Patch Changes

- Updated dependencies [4b4ac1e]
- Updated dependencies [b9fca44]
- Updated dependencies [0ad7cb3]
- Updated dependencies [9620976]
- Updated dependencies [7b5a395]
  - @archtrail/core@0.5.0
  - @archtrail/hub@0.5.0
  - @archtrail/viewer@0.5.0

## 0.4.0

### Minor Changes

- 390b729: Architecture Decision Records in the MADR and adr-tools formats are shown in the site: a page per record, a list of them, a Decisions panel (`d`) on the diagrams a record links to or whose elements it names, and a Decisions section on element pages. archtrail finds them in `.adr-dir`, `docs/adr`, `docs/decisions` and similar directories, or where `--decisions` or `decisions` in the config file says. `architecture.json` lists them with the diagrams and elements they are about, and `validate` warns about front matter that names diagrams that do not exist. New in core: `readDecisions`, `parseDecision`, `mentionedElements`.
- ecffea7: `archtrail diff --from-json <file>` prints a diff saved with `--format json` again, without git, checking every field so a tampered file is refused. `--images-url <url>` adds the before and after images, published at that URL, to the Markdown output. The JSON output now includes the `range`.
- 850b4d3: `validate` reads the elements and relations of each diagram. It warns about element names in different diagrams that look like a typo of each other ("Payment Service" and "Payment Servce") and about lines it could not read, and notes diagrams outside the supported syntax subset with a new `info` severity that never fails. An `elements:` section in `architecture.yml` declares synonyms (`Orders DB: [PostgreSQL]`) and names that only look alike (`distinct`).
- e4d6080: `archtrail init` also writes the review workflows of the archtrail Action: `architecture-diff.yml`, `architecture-comment.yml` and `architecture-cleanup.yml` (the pull request comment, split so forks never get write access) and `architecture-report.yml` (the audit report on every release). `--no-review` leaves them out.
- bc57d3a: `architecture.json` now carries the model: every element and relation, merged across diagrams (declared synonyms included), with the diagrams and lines they come from, and per diagram the keys of its elements or why it has no model. A JSON Schema describes the file; it ships as `@archtrail/core/schema.json` and every manifest points to it in `$schema`. New in core: `buildProjectModel`. New `buildSite` option: `identity`.
- ec7ec64: New `archtrail diff <base>[..<head>]` command: which diagrams were added, removed or modified between two versions, and in each, which elements and relations were added, removed or changed. `main...HEAD` compares from where a branch started, like a pull request; a single revision compares with the working tree. Output as text, JSON or Markdown (also written to the GitHub Actions job summary). New in core: `diffArchitecture`, `discoverProjectAtRevision`, `mergeBase`.
- 2905365: Review context in `archtrail diff --format markdown`: each changed diagram names its owners (its `owner` metadata, else `CODEOWNERS`) and the other diagrams that show a changed element, with theirs. Issue keys such as `PAY-123` in the range's commit messages and in `--ticket-text` are linked through `tickets.url` in the config file; `--format json` lists them in `tickets`. Diagrams without an `owner` now take it from `CODEOWNERS` everywhere (site, search, `validate`). Labels can no longer mention GitHub users in the Markdown. New in core: `parseCodeOwners`, `ownersOf`, `readCodeOwners`, `findTicketKeys`, `ticketUrl`, `isTicketKey`, `listCommits`.
- 32b477f: PlantUML diagrams may no longer read URLs or files outside the project while they render, so a pull request from a fork cannot make CI read its files or call out. `!include` of the standard library and of relative paths inside the project still works. URLs and absolute paths are refused unless a prefix is allowed with `allowIncludes` in the config file or `--allow-include`; `validate` reports them as `plantuml-file-access` errors. The jar now runs in PlantUML's `ALLOWLIST` security profile, from the project directory. New in core: `plantUmlFileAccess`, `describeFileAccess`. New in viewer: `includeRoot` and `allowUrls` options of `javaPlantUmlRenderer`.
- f6ffb1d: `archtrail report [<from>..<to>]`: an audit trail of the architecture, in Markdown or JSON. For each diagram, every change to its model (first-parent history, so a merged pull request is one change) with commit, author, date, pull request, approvers (from the GitHub API with `GITHUB_TOKEN`), tickets, owners and linked decisions. `listCommits` in core now returns `parents` and takes `firstParent`, and lists the whole history without a base.
- cedaa81: Strict mode: `strict` rules in the config file mark code paths and the diagrams that describe them, and `archtrail diff --strict` exits with 1 when such code changed without those diagrams. The result is in the JSON (`strict`) and in the Markdown, as a warning. New in core: `changedFiles`.
- 58fdb86: The site now has a page per element (`e/<key>.html`): the diagrams it appears in, with the line and the name it has there, its owners, domains and tags, and every relation to and from it. `elements.html` lists all elements by kind. The index search also matches element names and lists the matching elements, new filters narrow diagrams by owner, domain and tag, and both are kept in the URL so results can be linked. Diagram pages get an elements panel (`e`) linking to each element's page.
- f5d1f3d: `archtrail diff --images <dir>` writes before and after images of each changed diagram, marked like a revised drawing: what did not change fades, added elements are framed and tagged NEW, changed ones CHANGED, removed ones REMOVED on the before image, and changed relations are redrawn in the accent colour. Works on PlantUML and Mermaid SVG. New in viewer: `markSvg`. New in core: `diagramMarks`.
- 4082666: `archtrail notify <event>` sends webhook events (`architecture.changed`, `architecture.merged`, `report.published`) as JSON, signed with HMAC-SHA256 when `ARCHTRAIL_WEBHOOK_SECRET` is set, retried on server errors. The payload carries the diff or the report and everyone the change concerns. Its JSON Schema ships as `@archtrail/cli/webhook.schema.json`.

### Patch Changes

- Updated dependencies [390b729]
- Updated dependencies [850b4d3]
- Updated dependencies [bc57d3a]
- Updated dependencies [ec7ec64]
- Updated dependencies [f59a100]
- Updated dependencies [9926431]
- Updated dependencies [2905365]
- Updated dependencies [32b477f]
- Updated dependencies [f6ffb1d]
- Updated dependencies [de6acee]
- Updated dependencies [cedaa81]
- Updated dependencies [58fdb86]
- Updated dependencies [485130a]
- Updated dependencies [f5d1f3d]
  - @archtrail/core@0.4.0
  - @archtrail/viewer@0.4.0

## 0.2.1

### Patch Changes

- d225ae4: Published through npm trusted publishing: no long-lived npm token, provenance attached automatically.
- Updated dependencies [d225ae4]
  - @archtrail/core@0.2.1
  - @archtrail/viewer@0.2.1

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
  - @archtrail/viewer@0.2.0
