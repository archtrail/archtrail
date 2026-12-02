---
'@archtrail/cli': minor
---

`archtrail diff --from-json <file>` prints a diff saved with `--format json` again, without git, checking every field so a tampered file is refused. `--images-url <url>` adds the before and after images, published at that URL, to the Markdown output. The JSON output now includes the `range`.
