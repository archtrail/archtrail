---
"@archtrail/core": minor
"@archtrail/viewer": minor
"@archtrail/cli": minor
---

draw.io as a diagram source: `.drawio` files (one diagram per page, compressed or not) and `.drawio.svg` files. Labelled shapes become elements, with a kind from the shape (cylinder, actor, queue, cube, containers), and arrows between them relations, also when an arrow was drawn next to a shape without being connected to it. A `.drawio.svg` shows as draw.io drew it; a `.drawio` is drawn as a schematic, with nothing to install. History, `diff` and the visual diff work as for the other formats. `validate` reports unreadable files and arrows that lead to no labelled shape.
