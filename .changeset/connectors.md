---
"@archtrail/cli": minor
---

`notify --to slack,teams,jira,linear`: native connectors on the webhook events. Slack and Microsoft Teams get a message with a line per changed diagram that mentions the owners concerned (mapped from CODEOWNERS under `connectors` in the config file), not the whole channel. Jira and Linear get a comment on each issue a merged change names. `--to webhook` stays the default.
