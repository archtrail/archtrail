---
"@archtrail/core": patch
---

Read more of the diagrams real repositories have, found by running archtrail on 27 public repositories:

- Structurizr: a file that does not start with `workspace` (a model, views or styles to `!include`, or an empty placeholder) is no longer reported as a broken workspace; `tag` works like `tags`; `a -> this` inside an element's block; text blocks (`"""`) are one value.
- PlantUML: the pixel rows of a `sprite $name [48x48/16] {` block are no longer reported as skipped statements.
- Mermaid: node labels that span lines, quoted or not (`a(("Awaiting` … `header"))`), are read instead of reported as skipped.
