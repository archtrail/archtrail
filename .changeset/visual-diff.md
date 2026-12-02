---
'@archtrail/core': minor
'@archtrail/viewer': minor
'@archtrail/cli': minor
---

`archtrail diff --images <dir>` writes before and after images of each changed diagram, marked like a revised drawing: what did not change fades, added elements are framed and tagged NEW, changed ones CHANGED, removed ones REMOVED on the before image, and changed relations are redrawn in the accent colour. Works on PlantUML and Mermaid SVG. New in viewer: `markSvg`. New in core: `diagramMarks`.
