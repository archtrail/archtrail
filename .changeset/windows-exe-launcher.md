---
"@archtrail/cli": patch
---

The Windows archive now has `bin\archtrail.exe` next to `bin\archtrail.cmd`, so package managers that install only an `.exe`, such as winget, can install archtrail. Homebrew (`brew install archtrail/tap/archtrail`) and Scoop (`scoop install archtrail/archtrail` from `https://github.com/archtrail/scoop-bucket`) install archtrail too.
