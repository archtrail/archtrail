---
'@archtrail/core': minor
'@archtrail/cli': minor
---

New `archtrail diff <base>[..<head>]` command: which diagrams were added, removed or modified between two versions, and in each, which elements and relations were added, removed or changed. `main...HEAD` compares from where a branch started, like a pull request; a single revision compares with the working tree. Output as text, JSON or Markdown (also written to the GitHub Actions job summary). New in core: `diffArchitecture`, `discoverProjectAtRevision`, `mergeBase`.
