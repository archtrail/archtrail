---
"@archtrail/core": minor
---

PlantUML and Structurizr diagrams split into files with `!include` are read as one diagram. Discovery writes out every relative `!include` in place, nested, so elements declared in an included file are part of the model, a change to an included file shows in the diff of every diagram that includes it (also at a git revision), and the diagram renders the same through a local jar, a PlantUML server or Kroki, which cannot read local files.

- Paths are relative to the including file; in PlantUML, a path not found there is also tried from the diagrams directory, as before.
- A PlantUML file without `@startuml` that a diagram includes (styles, macros, shared elements) is no longer a diagram of its own, nor a "No @startuml" warning.
- Structurizr `!include <directory>` includes every file in it, in path order.
- Issues in an included file point at that file; elements and relations from it point at the `!include` line. `DiagramSource.sources` says where each line of the code comes from, and `sourceOf` resolves a line.
- An include that names no file, or a file that includes itself, is a new `include` warning.
