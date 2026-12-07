---
"@archtrail/core": minor
"@archtrail/hub": minor
---

`architecture.json` and the webhook events are frozen at `schemaVersion` 1, with a documented compatibility policy: releases only add optional fields and values to the open lists (`format`, element `kind`, event names). The schemas now accept values a later version may add, and the hub reads manifests from newer archtrail versions: an unknown element kind becomes `element`, an unknown format is shown as written. `ELEMENT_KINDS` and `DIAGRAM_FORMATS` list the values this version writes.
