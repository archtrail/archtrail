---
'@archtrail/core': minor
'@archtrail/cli': minor
---

`archtrail report [<from>..<to>]`: an audit trail of the architecture, in Markdown or JSON. For each diagram, every change to its model (first-parent history, so a merged pull request is one change) with commit, author, date, pull request, approvers (from the GitHub API with `GITHUB_TOKEN`), tickets, owners and linked decisions. `listCommits` in core now returns `parents` and takes `firstParent`, and lists the whole history without a base.
