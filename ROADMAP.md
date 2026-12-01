# Roadmap

archtrail grows in small, usable releases. Each milestone has a clear "done when".

## v0.1: Foundation

- Monorepo (pnpm, TypeScript), Apache-2.0, community files, CI
- `@archtrail/core`: discover and parse PlantUML, Mermaid and Markdown diagram sources
- Interactive static viewer: pan, zoom, fullscreen, dark mode, search index
- Per-diagram version history from git

**Done when:** a demo site builds from `examples/` in CI, and core test coverage is above 70%.

## v0.2: CLI and developer experience

- `archtrail init`: scaffolds `docs/architecture/`, an example diagram and a workflow
- `archtrail serve --watch`: local preview with live reload
- `archtrail validate`: syntax errors, required metadata, duplicate titles
- First version of the `architecture.json` manifest
- Diagram metadata (owner, domain, tags) via frontmatter or `architecture.yml`

**Done when:** zero to a working local site takes under 2 minutes.

## v0.3: The model

- Extract elements and relations from a declared subset:
  - Mermaid: flowchart, sequence
  - PlantUML: component, sequence, deployment, C4-PlantUML
- Search by component, not only by title. Filter by owner, domain and tag.
- Unparseable diagrams still render, just without a model.

**Done when:** "where does `X` appear?" returns correct results on the demo.

## v0.4: Review

- `archtrail diff base..head`: model-level diff (elements and relations added, removed, changed)
- Visual diff: rendered SVG with additions, removals and changes highlighted
- GitHub Action comments on pull requests with a summary and a preview link
- Optional strict mode: fail a PR that changes marked code paths without updating diagrams

**Done when:** a real pull request in the demo shows the visual diff comment.

## v0.5: Hub (static)

- A hub repository whose workflow collects `architecture.json` from many repositories
- Organization-wide search and a catalog by owner and domain
- Cross-system dependency graph
- Private repositories through a GitHub App or token

**Done when:** a demo hub aggregates 3 to 5 public repositories.

## v1.0: Stable

- Frozen manifest schema with semver guarantees
- Action on the GitHub Marketplace, CLI on npm
- Complete documentation, with the project site built by archtrail itself

## Later

- Self-hosted hub server: webhooks, incremental updates, SSO
- More sources: Structurizr DSL, D2, draw.io
- VS Code extension: preview and diff in the editor
