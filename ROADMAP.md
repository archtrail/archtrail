# Roadmap

archtrail grows in small, usable releases. Each milestone has a clear "done when".

The latest release is **v0.7.0**. Milestones v0.1 to v0.5 each shipped as their release. The items already checked under [v1.0](#v10-stable) and [Beyond GitHub](#beyond-github) shipped in v0.6 and v0.7; what is left before v1.0 is unchecked. The [changelog](packages/cli/CHANGELOG.md) lists every release.

## Direction

- **Architecture changes get reviewed like code.** The product is the review: what changed in the architecture, who changed it, who approved it and why. The site, the history and the catalog all serve that.
- **Works in any project, whatever its language.** archtrail reads diagrams, not code. It ships as a standalone binary and a Docker image, so Java, Python, Go or .NET projects never need Node.js. The npm packages are one channel among several.
- **Diagram-first.** Teams keep the diagrams they already write (PlantUML, Mermaid, D2, draw.io, Structurizr DSL); archtrail extracts a model from them. It does not ask anyone to learn a new modelling language.
- **A declared syntax subset.** Model extraction supports a documented subset of each diagram language. Anything outside it still renders, just without a model. The subset grows over time.
- **Diagrams that keep up with AI-written code.** When coding agents write most of a change, people review the architecture, not every line. Agents update the diagrams in the same pull request, archtrail shows what that changed, and strict mode catches the pull requests that forgot.
- **GitHub first.** Every review feature arrives on GitHub first, through the Action. GitLab and Bitbucket get the review comment from the CLI; the CLI and Docker image run in any CI.
- **Connectors read events, not repositories.** Other tools connect through published, versioned events and `architecture.json`, so the same connector works from the Action and from the hub.

## v0.1: Foundation

- [x] Monorepo (pnpm, TypeScript), Apache-2.0, community files, CI
- [x] `@archtrail/core`: discover and parse PlantUML, Mermaid and Markdown diagram sources
- [x] Interactive static viewer: pan, zoom, fullscreen, dark mode, search index
- [x] Demo site built from `examples/` and deployed to GitHub Pages
- [x] Per-diagram version history from git (requires a full clone, `fetch-depth: 0`, in CI)
- [x] Test coverage measured in CI, with a threshold that fails the build

**Done when:** a demo site builds from `examples/` in CI, each diagram page shows its git history, and core test coverage is above 70%.

## v0.2: CLI, distribution and developer experience

- [x] `archtrail build`: replaces `scripts/build-demo.mjs`; the demo is built with the CLI
- [x] `archtrail serve --watch`: local preview with live reload
- [x] `archtrail init`: scaffolds `docs/architecture/`, an example diagram and a workflow
- [x] `archtrail validate`: syntax errors, duplicate titles
- [x] Configuration file (`archtrail.config.*`): sources, ignore patterns, title, theme, renderer
- [x] Diagram metadata (owner, domain, tags) via frontmatter or `architecture.yml`, with `validate` checking required fields
- [x] First version of the `architecture.json` manifest, with a `schemaVersion` field from day one
- Pluggable rendering, the same choice for both formats:
  - [x] `local`: PlantUML through the JAR (needs Java); Mermaid through a headless browser, downloaded on first use
  - [x] `kroki`: a Kroki server renders both PlantUML and Mermaid, no Java or browser needed
  - [x] public servers only on explicit opt-in, because diagrams would leave the machine
- The viewer keeps rendering Mermaid in the browser; build-time Mermaid SVGs are only needed for visual diffs (v0.4)
- [x] Render cache keyed by diagram content, so unchanged diagrams are not re-rendered; in CI it persists across runs (`actions/cache`)
- [x] CI output: `validate --format github` reports issues as workflow annotations, shown inline on the pull request's changed lines, and every run writes a job summary (diagrams built, issues found)
- [x] Mermaid bundled with the viewer instead of loaded from a CDN: sites work offline and under a strict CSP
- [x] Distribution (built and tested in CI; the first release is published by hand, see RELEASING.md):
  - standalone binaries for Linux, macOS and Windows on GitHub Releases, with an install script
  - Docker image on GHCR (`ghcr.io/archtrail/archtrail`) with Java, PlantUML and a browser included, ready for any CI
  - npm packages `@archtrail/core`, `@archtrail/viewer` and `@archtrail/cli`
- [x] Release tooling (Changesets) that publishes all channels from one version

**Done when:** zero to a working local site takes under 2 minutes, in a Java or Python project, without installing Node.js or Java.

## v0.3: The model

- [x] A written specification of the supported syntax subset (`docs/guide/reference/supported-syntax.md`), with a fixture test for every rule:
  - Mermaid: flowchart, sequence
  - PlantUML: component, sequence, deployment, C4-PlantUML
- [x] Extract elements and relations from that subset
- [x] Search by component, not only by title. Filter by owner, domain and tag.
- [x] Unparseable diagrams still render, just without a model; `validate` reports what was skipped and why.
- [x] The manifest carries the model; a JSON Schema for `architecture.json` is published so any language can read it.
- [x] Architecture Decision Records: ADRs kept in the repository (MADR and adr-tools formats) are shown in the site and linked to the diagrams they shaped, so a diagram page answers "why does it look like this?"

**Done when:** "where does `X` appear?" returns correct results on the demo.

## v0.4: Review

- [x] `archtrail diff base..head`: model-level diff (elements and relations added, removed, changed); `base...head` compares from where a branch started, like a pull request
- [x] Visual diff: rendered SVG with additions, removals and changes highlighted (`archtrail diff --images`): unchanged parts fade, changes are framed and tagged NEW, CHANGED or REMOVED
- [x] GitHub Action ([`archtrail/action`](https://github.com/archtrail/action)): diff and comment on pull requests. It runs on every pull request and exits early when no diagram changed, so it can be a required status check (a `paths:` filter would leave a required check pending)
  - [x] build and deploy the site to Pages from the Action (`archtrail/action/pages`)
- [x] Pull request comment, updated in place (one comment per PR, never a new one per push):
  - a short text summary: what was added, removed and changed, per diagram
  - inline before/after images of the changed diagrams
  - the full preview site attached as a workflow artifact
- [x] Preview images are pushed to a dedicated branch (`archtrail-previews`) and **cleaned up automatically** when the pull request is closed or merged
- [x] Safe on pull requests from forks: no secrets exposed to untrusted code
  - [x] two workflows, hidden behind the Action: `pull_request` builds the diff with read-only permissions and uploads it as an artifact; `workflow_run` posts the comment with write permissions, never runs code from the pull request, and checks the artifact as untrusted input (no `pull_request_target`, except for the cleanup, which checks out nothing)
  - [x] PlantUML `!include` of remote URLs and absolute paths disabled by default (`allowIncludes` lets trusted prefixes through); the jar also runs in PlantUML's `ALLOWLIST` security profile
- [x] Optional strict mode: fail a PR that changes marked code paths without updating diagrams
- [x] Audit trail: `archtrail report` exports, per diagram, every change with its author, date, pull request, approvers and linked decisions, as evidence for ISO 27001, SOC 2, DORA or NIS2 audits. The Action attaches it to every GitHub Release, so each shipped version carries its architecture changes and approvals
- [x] Ticket links: issue keys (Jira, Linear and similar, e.g. `PAY-123`) found in commit messages and pull request titles are added to the report and the PR comment, linked through a configurable URL template. No API calls and no tokens
- [x] CODEOWNERS: the pull request comment names the owners of the changed diagrams and elements. CODEOWNERS is also a fallback source of ownership when `architecture.yml` says nothing
- [x] Webhook events, with a published JSON Schema: `architecture.changed` (a pull request changes the model, with its diff and the affected owners), `architecture.merged` and `report.published`. Sent only from the privileged `workflow_run` job, so pull requests from forks never see the webhook secret. Any automation tool (n8n, Zapier, Power Automate, an internal script) can react to them

**Done when:** a real pull request in the demo shows the visual diff comment, and closing it removes its preview images.

## v0.5: Hub (static)

- [x] A hub repository whose workflow collects `architecture.json` from many repositories, on a schedule and, for instant updates, when a repository's Action sends it a `repository_dispatch` after publishing
- [x] Organization-wide search and a catalog by owner and domain
- [x] Cross-system dependency graph
- [x] Private repositories through a token
- [x] Backstage metadata: owner, domain and system read from the `catalog-info.yaml` files teams already keep, so a Backstage organization does not need a second `architecture.yml`
- [x] The hub sends the same webhook events as the Action, for the whole organization
- [x] MCP server (`archtrail mcp`): AI coding agents can ask which systems exist, who owns them, what depends on what and which decisions shaped them; works on one repository or on the hub
- [x] Agents keep diagrams current:
  - `archtrail init --agents` writes instructions for AI coding agents (`AGENTS.md`, `CLAUDE.md`, Cursor rules, Copilot instructions): when a change adds, removes or rewires a service, a database or a dependency, update the diagrams in the same pull request
  - MCP tools for that loop: which diagrams draw this element, and does my edited diagram still parse and link up (the checks of `validate`, before the commit)
  - the pull request comment says when a diagram was updated by an agent, so reviewers know what to look at
- [x] Built from reusable pieces in `@archtrail/hub` (collect, index, search, dependency graph), independent of how manifests arrive, so the same code can later run behind webhooks in a hub server

**Done when:** a demo hub aggregates 3 to 5 public repositories, and a coding agent asked to add a service to the demo updates its diagrams in the same pull request.

## v1.0: Stable

- [x] Frozen manifest schema with semver guarantees: `architecture.json` and the webhook events stay at `schemaVersion` 1, which only grows ([compatibility](docs/guide/reference/manifest.md#compatibility))
- [ ] Action on the GitHub Marketplace
- [ ] Package managers: Homebrew and Scoop (done), winget
- [x] Complete documentation, with the project site built by archtrail itself, including a "compared to Structurizr, Backstage and Kroki" page
- [x] Accessibility pass on the viewer (keyboard navigation, contrast, screen-reader labels)
- [x] pre-commit hooks: `archtrail-validate` (the command on the PATH) and `archtrail-validate-docker`
- [x] draw.io as a diagram source: `.drawio` and `.drawio.svg`, with a model of their shapes and arrows
- [x] D2 as a diagram source: `.d2` files and `d2` blocks in Markdown, rendered with `d2` or Kroki
- [x] Structurizr DSL as a diagram source: one diagram per view, drawn as C4-PlantUML, with the model of what each view shows

## Beyond GitHub

The review, where teams already are: other CI platforms, chat, issue trackers, editors and portals.

- [x] Native connectors built on the webhook events: Slack and Microsoft Teams messages that mention the owners of the affected diagrams, not a whole channel; a comment on the linked Jira or Linear issue when the change is merged ([connectors](docs/guide/guides/webhooks.md#slack-teams-jira-and-linear))
- [x] GitLab merge requests: one note per merge request with before and after images, from a CI template ([GitLab](docs/guide/guides/gitlab.md))
- [x] Bitbucket Cloud pull requests: one comment per pull request, from a pipeline step ([Bitbucket](docs/guide/guides/bitbucket.md))
- [x] VS Code extension: preview, diff with the base branch, problems on save (`packages/vscode`; not on the Marketplace yet)
- [x] Backstage plugin that reads `architecture.json`: an entity's diagrams, element, arrows and decisions (`packages/backstage`; not on npm yet)
- [x] Native wrappers that run the standalone release: pip, `dotnet tool`, Maven and Gradle plugins (`wrappers/`; not published yet)

## Later

- Self-hosted hub server: webhooks, incremental updates
- Confluence: export diagram and decision pages, kept in sync on merge (to be decided)
