---
"@archtrail/core": minor
"@archtrail/viewer": minor
"@archtrail/cli": minor
---

Structurizr DSL as a diagram source: each view of a `.dsl` workspace (system landscape, system context, container, component, dynamic) is a diagram, drawn as C4-PlantUML by the PlantUML renderer already configured (a local jar or Kroki). Each view's model holds what it shows: people, software systems, containers and components, and the relationships between them, moved up to the nearest shown parent as in Structurizr. History, `diff` and the visual diff work as for the other formats; `validate` reports workspaces it cannot read and statements left out of the model.
