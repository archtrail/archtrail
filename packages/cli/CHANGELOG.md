# @archtrail/cli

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
