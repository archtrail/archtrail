---
"@archtrail/hub": minor
"@archtrail/core": minor
---

New package `@archtrail/hub`: reads `archtrail.hub.yml`, downloads and checks `architecture.json` manifests, and indexes many repositories into systems, elements, a cross-system dependency graph (drawn arrows and declared `dependsOn`, each with its evidence), a catalog by owner and domain, and search. `architecture.json` now records the diagrams directory relative to the repository root (`repository.directory`), so the hub can link to diagram files.
