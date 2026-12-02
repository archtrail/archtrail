---
'@archtrail/cli': minor
---

`archtrail init` also writes the review workflows of the archtrail Action: `architecture-diff.yml`, `architecture-comment.yml` and `architecture-cleanup.yml` (the pull request comment, split so forks never get write access) and `architecture-report.yml` (the audit report on every release). `--no-review` leaves them out.
