---
"@archtrail/core": minor
"@archtrail/viewer": minor
"@archtrail/cli": minor
---

Repositories say which system they describe: `system:` in the root `architecture.yml`, or a Backstage `catalog-info.yaml` at the repository root, whose owner and domain also become defaults for every diagram. The system is written to `architecture.json`, where the hub will use it to link repositories.
