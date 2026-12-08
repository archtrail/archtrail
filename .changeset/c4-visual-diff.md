---
"@archtrail/viewer": patch
---

Visual diffs find C4-PlantUML elements and relations by their alias again with PlantUML 1.2025, which draws C4 macros without qualified names: they were found only by label, and changed relations were not marked.
