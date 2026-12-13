---
"@archtrail/core": minor
---

Structurizr `workspace extends` and D2 imports are read, like `!include`:

- `workspace extends base.dsl {` writes out the base workspace, so the file adds elements, relationships and views to it. Its diagrams are its own views; the base's stay the base file's diagrams. A base given as a URL, or that is not there, is still an error.
- `!extend` and `!ref`, older names of `!element`, are read.
- D2 `...@file` writes out `file.d2` in place, and `x: @file` writes it out as the block of `x`, so imported shapes are part of the model and the diagram renders through Kroki. Partial imports (`x: @file.y`) are still reported as skipped.
- An import that names no file, or a base or import that leads back to itself, is an `include` warning.
- Structurizr `exclude "a -> b"` leaves the relationships from `a` to `b` out of a view (`*` for any element), instead of being reported as skipped.
- `duplicate-title` no longer warns about Structurizr's default view titles (`[Container] Shop`), which the author did not write, like titles taken from the file name.
- Structurizr relationships with an archetype (`a --https-> b`) are read like `->`.
