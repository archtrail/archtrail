---
"@archtrail/core": minor
"@archtrail/viewer": minor
"@archtrail/cli": minor
---

D2 as a diagram source: `.d2` files and `d2` blocks in Markdown. Shapes become elements, with a kind from their `shape` (person, cylinder, queue, cloud, package), containers become their children's parents, and connections become relations; the columns of a `sql_table` belong to the table. D2 renders at build time with Kroki next to `--kroki`, else with the local `d2` executable (`ARCHTRAIL_D2`, or the PATH); the Docker image includes D2. History, `diff` and the visual diff work as for the other formats.
