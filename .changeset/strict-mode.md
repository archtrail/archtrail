---
'@archtrail/core': minor
'@archtrail/cli': minor
---

Strict mode: `strict` rules in the config file mark code paths and the diagrams that describe them, and `archtrail diff --strict` exits with 1 when such code changed without those diagrams. The result is in the JSON (`strict`) and in the Markdown, as a warning. New in core: `changedFiles`.
