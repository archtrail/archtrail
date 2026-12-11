---

title: Webhook events
description: The payload of every event archtrail sends
order: 35
---

Every event is a JSON `POST`. The [JSON Schema](https://raw.githubusercontent.com/archtrail/archtrail/main/packages/cli/schema/webhook-event.schema.json) describes the payload; it also ships in the npm package as `@archtrail/cli/webhook.schema.json`. How to receive and check events: [webhooks](../guides/webhooks.md).

```json
{
  "$schema": "https://raw.githubusercontent.com/archtrail/archtrail/main/packages/cli/schema/webhook-event.schema.json",
  "schemaVersion": 1,
  "event": "architecture.changed",
  "id": "…",
  "createdAt": "2026-12-07T10:00:00.000Z",
  "generator": { "name": "archtrail", "version": "0.5.0" },
  "repository": "acme/payments",
  "pullRequest": {
    "number": 42,
    "title": "Screen orders for fraud",
    "url": "https://github.com/acme/payments/pull/42"
  },
  "owners": ["@acme/payments", "@acme/orders"],
  "diagrams": [
    {
      "id": "payments-checkout-md",
      "title": "Checkout sequence",
      "path": "payments/checkout.md",
      "status": "modified",
      "owners": ["@acme/payments"]
    }
  ],
  "diff": { "…": "as archtrail diff --format json writes it" }
}
```

## Fields

| Field           | In                                            | Description                                                                                                        |
| --------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `schemaVersion` | every event                                   | `1`. Raised only for changes that break readers                                                                    |
| `event`         | every event                                   | `architecture.changed`, `architecture.merged` or `report.published`                                                |
| `id`            | every event                                   | Unique per event, to drop duplicate deliveries; also in `X-Archtrail-Delivery`                                     |
| `createdAt`     | every event                                   | ISO 8601                                                                                                           |
| `generator`     | every event                                   | `name` and `version` of archtrail                                                                                  |
| `repository`    | every event                                   | `owner/name` on GitHub, when known                                                                                 |
| `pullRequest`   | `architecture.changed`, `architecture.merged` | `number`, `title`, `url`                                                                                           |
| `owners`        | `architecture.changed`, `architecture.merged` | Everyone the change concerns: owners of the changed diagrams and of the other diagrams that show a changed element |
| `diagrams`      | `architecture.changed`, `architecture.merged` | Each changed diagram: `id`, `title`, `path`, `status` (`added`, `removed`, `modified`), `owners`                   |
| `diff`          | `architecture.changed`, `architecture.merged` | The whole diff, as `archtrail diff --format json` writes it                                                        |
| `release`       | `report.published`                            | `tag`, `url`                                                                                                       |
| `report`        | `report.published`                            | The audit report, as `archtrail report --format json` writes it                                                    |

## Headers

| Header                      | Value                                                    |
| --------------------------- | -------------------------------------------------------- |
| `X-Archtrail-Event`         | The event name                                           |
| `X-Archtrail-Delivery`      | The event's `id`                                         |
| `X-Archtrail-Signature-256` | `sha256=<HMAC-SHA256 of the raw body, hex>`, when signed |

Events are frozen at `schemaVersion` 1, under the same rules as `architecture.json`: fields and new event names may be added, nothing a reader relies on changes. Ignore fields and events you do not know. See [compatibility](manifest.md#compatibility).
