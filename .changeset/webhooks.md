---
'@archtrail/cli': minor
---

`archtrail notify <event>` sends webhook events (`architecture.changed`, `architecture.merged`, `report.published`) as JSON, signed with HMAC-SHA256 when `ARCHTRAIL_WEBHOOK_SECRET` is set, retried on server errors. The payload carries the diff or the report and everyone the change concerns. Its JSON Schema ships as `@archtrail/cli/webhook.schema.json`.
