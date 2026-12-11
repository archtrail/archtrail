# @archtrail/hub

## 0.7.0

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
- Updated dependencies [d69e342]
  - @archtrail/core@0.7.0

## 0.6.0

### Minor Changes

- 1aaee2b: Read more of the PlantUML and Mermaid found in real repositories: official C4-PlantUML URLs render from PlantUML's bundled copy instead of failing, dotted sequence aliases, `[ … ]` descriptions, stereotypes before `as`, multi-line Mermaid Markdown strings, links and `%%{init}%%` directives, legacy activity diagrams reported as unsupported, procedure bodies ignored, and fewer false typo warnings.
- beb768e: `architecture.json` and the webhook events are frozen at `schemaVersion` 1, with a documented compatibility policy: releases only add optional fields and values to the open lists (`format`, element `kind`, event names). The schemas now accept values a later version may add, and the hub reads manifests from newer archtrail versions: an unknown element kind becomes `element`, an unknown format is shown as written. `ELEMENT_KINDS` and `DIAGRAM_FORMATS` list the values this version writes.

### Patch Changes

- Updated dependencies [3f99352]
- Updated dependencies [fbd7246]
- Updated dependencies [9835dd1]
- Updated dependencies [1aaee2b]
- Updated dependencies [52db991]
- Updated dependencies [beb768e]
- Updated dependencies [a9fbd5d]
  - @archtrail/core@0.6.0

## 0.5.0

### Minor Changes

- b9fca44: New package `@archtrail/hub`: reads `archtrail.hub.yml`, downloads and checks `architecture.json` manifests, and indexes many repositories into systems, elements, a cross-system dependency graph (drawn arrows and declared `dependsOn`, each with its evidence), a catalog by owner and domain, and search. `architecture.json` now records the diagrams directory relative to the repository root (`repository.directory`), so the hub can link to diagram files.

### Patch Changes

- 9620976: Replies in sequence diagrams (dotted arrows in Mermaid; dashed arrows in PlantUML sequence diagrams) are marked `reply` in the model and `architecture.json`, and the hub no longer counts them as dependencies: "Payments -->> Orders: charged" no longer makes Payments depend on Orders.
- Updated dependencies [4b4ac1e]
- Updated dependencies [b9fca44]
- Updated dependencies [9620976]
- Updated dependencies [7b5a395]
  - @archtrail/core@0.5.0
