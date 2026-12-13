---
"@archtrail/core": minor
---

Read more of the diagrams real repositories have, found by running archtrail on 27 public repositories:

- Structurizr: a file that does not start with `workspace` (a model, views or styles to `!include`, or an empty placeholder) is no longer reported as a broken workspace; `tag` works like `tags`; `a -> this` inside an element's block; text blocks (`"""`) are one value.
- PlantUML: the pixel rows of a `sprite $name [48x48/16] {` block are no longer reported as skipped statements.
- Mermaid: node labels that span lines, quoted or not (`a(("Awaiting` … `header"))`), are read instead of reported as skipped.
- Mermaid: `architecture-beta` diagrams have a model: groups are boundaries, services elements, edges relations, including through junctions.

Fewer warnings that the author cannot act on:

- `duplicate-title` no longer warns about titles taken from the file name (`architecture.drawio` in two folders), only about titles written in a diagram. Two untitled Structurizr views that would get the same default title (two dynamic views of a system) now add their key: `[Dynamic] Shop (SignIn)`.
- A draw.io arrow with an end on no labelled shape, such as an arrow to an icon, is now an `info` note instead of a `model-skipped` warning. Skipped statements carry `drawing: true` in that case.
- `similar-elements` no longer pairs a one-word name with its plural ("Plugin" and "Plugins").
