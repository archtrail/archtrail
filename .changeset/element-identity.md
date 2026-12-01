---
"@archtrail/core": minor
"@archtrail/cli": minor
---

`validate` reads the elements and relations of each diagram. It warns about element names in different diagrams that look like a typo of each other ("Payment Service" and "Payment Servce") and about lines it could not read, and notes diagrams outside the supported syntax subset with a new `info` severity that never fails. An `elements:` section in `architecture.yml` declares synonyms (`Orders DB: [PostgreSQL]`) and names that only look alike (`distinct`).
