---

title: Webhooks
description: Architecture events for Slack, Teams, Jira, Linear, n8n, Zapier or your own scripts
order: 18
---

archtrail sends events when the architecture changes, so any automation tool can react without polling GitHub: notify the owners in chat, comment on a ticket, update a wiki page. Connectors read these events, never the repositories ([decision 7](../../decisions/0007-connectors-read-events-not-repositories.md)).

| Event                  | When                                     | Payload                                        |
| ---------------------- | ---------------------------------------- | ---------------------------------------------- |
| `architecture.changed` | a pull request changes the model         | the diff, changed diagrams, everyone concerned |
| `architecture.merged`  | that pull request is merged              | the same                                       |
| `report.published`     | an audit report is attached to a release | the report, the release                        |

`owners` lists everyone the change concerns: the owners of the changed diagrams, and of the other diagrams that show a changed element. The payloads are described in [webhook events](../reference/webhook-events.md).

## From the Action

Give the Action's comment, cleanup and report steps a `webhook-url` and a `webhook-secret` (from repository secrets). They send the events from their privileged jobs only, so a pull request from a fork never sees the secret. See the Action's [README](https://github.com/archtrail/action#readme).

## From the command line

```sh
archtrail notify architecture.changed --from-json diff.json --pull-request 42 --url https://hooks.example.com/arch
```

The URL is `--url` or `ARCHTRAIL_WEBHOOK_URL`. Server errors are retried twice; `--dry-run` prints the payload instead of sending it.

## Slack, Teams, Jira and Linear

`--to` sends an event to native connectors instead of, or as well as, the webhook. They are thin adapters on the same events:

| `--to`   | Sends                                                                    | On                    | Needs                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------ | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slack`  | a message, one line per changed diagram, mentioning the owners concerned | every event           | `ARCHTRAIL_SLACK_WEBHOOK_URL`, a Slack [incoming webhook](https://api.slack.com/messaging/webhooks)                                                            |
| `teams`  | the same as an Adaptive Card                                             | every event           | `ARCHTRAIL_TEAMS_WEBHOOK_URL`, a Teams Workflows webhook ("When a Teams webhook request is received")                                                          |
| `jira`   | a comment on each issue the change names                                 | `architecture.merged` | `ARCHTRAIL_JIRA_TOKEN`; `ARCHTRAIL_JIRA_EMAIL` for Jira Cloud (else a Data Center personal access token); `ARCHTRAIL_JIRA_URL`, else the site of `tickets.url` |
| `linear` | the same on Linear                                                       | `architecture.merged` | `ARCHTRAIL_LINEAR_TOKEN`, a Linear API key                                                                                                                     |

```sh
archtrail notify architecture.merged --from-json diff.json --pull-request 42 --to slack,jira
```

The issues are the keys in the commit messages of the change, limited to `tickets.projects` when the config file names some. Issue trackers only hear of merged changes: a pull request pushed to ten times does not comment ten times. A comment that timed out is not sent again, since it may have been written; a rate limit is waited out, up to 30 seconds, as the service's `Retry-After` asks.

Chat messages notify the owners of what changed, not a whole channel: map CODEOWNERS owners to the people or groups to mention in the [config file](../reference/configuration.md):

```yaml
connectors:
  slack:
    owners:
      "@acme/payments": S0PAYMENTS # a user group
      "@ada": U0ADA # a member
  teams:
    owners:
      "@ada": ada@acme.com # e-mail or Entra ID
```

Owners without a mapping are named as text. `--dry-run` prints what each connector would send, without the URLs, which are secrets.

## For a whole organization

The [hub](hub.md#webhooks-for-the-whole-organization) sends `architecture.merged` for every repository it collects whose model changed, so one webhook covers them all.

## Checking the signature

When `ARCHTRAIL_WEBHOOK_SECRET` is set (environment only, never a flag, so it stays out of process lists and logs), the body is signed. Check it before trusting the event:

| Header                      | Value                                                 |
| --------------------------- | ----------------------------------------------------- |
| `X-Archtrail-Signature-256` | `sha256=` and the HMAC-SHA256 of the raw body, in hex |
| `X-Archtrail-Event`         | the event name                                        |
| `X-Archtrail-Delivery`      | the event's `id`, to drop duplicates                  |

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function verify(rawBody, header, secret) {
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  return (
    header.length === expected.length && timingSafeEqual(Buffer.from(header), Buffer.from(expected))
  );
}
```
