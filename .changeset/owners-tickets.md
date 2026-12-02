---
'@archtrail/core': minor
'@archtrail/cli': minor
---

Review context in `archtrail diff --format markdown`: each changed diagram names its owners (its `owner` metadata, else `CODEOWNERS`) and the other diagrams that show a changed element, with theirs. Issue keys such as `PAY-123` in the range's commit messages and in `--ticket-text` are linked through `tickets.url` in the config file; `--format json` lists them in `tickets`. Diagrams without an `owner` now take it from `CODEOWNERS` everywhere (site, search, `validate`). Labels can no longer mention GitHub users in the Markdown. New in core: `parseCodeOwners`, `ownersOf`, `readCodeOwners`, `findTicketKeys`, `ticketUrl`, `isTicketKey`, `listCommits`.
