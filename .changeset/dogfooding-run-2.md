---
"@archtrail/core": patch
---

Read more of the diagrams real repositories have, found by running archtrail on 27 public repositories:

- Structurizr: a file that does not start with `workspace` (a model, views or styles to `!include`, or an empty placeholder) is no longer reported as a broken workspace; `tag` works like `tags`; `a -> this` inside an element's block; text blocks (`"""`) are one value.
- Mermaid: node labels that span lines, quoted or not (`a(("Awaiting` … `header"))`), are read instead of reported as skipped.
