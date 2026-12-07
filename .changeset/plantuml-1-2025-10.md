---
"@archtrail/cli": patch
---

The Docker image ships PlantUML 1.2025.10 (was 1.2024.8), whose C4 library renders the current C4-PlantUML samples, including `C4_Sequence`. Not 1.2026.x: from 1.2026.0, PlantUML's `ALLOWLIST` security profile lets `!include ../file` read files outside the allowed directory.
