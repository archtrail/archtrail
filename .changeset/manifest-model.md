---
'@archtrail/core': minor
'@archtrail/viewer': minor
'@archtrail/cli': minor
---

`architecture.json` now carries the model: every element and relation, merged across diagrams (declared synonyms included), with the diagrams and lines they come from, and per diagram the keys of its elements or why it has no model. A JSON Schema describes the file; it ships as `@archtrail/core/schema.json` and every manifest points to it in `$schema`. New in core: `buildProjectModel`. New `buildSite` option: `identity`.
