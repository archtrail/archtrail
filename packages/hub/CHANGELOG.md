# @archtrail/hub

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
