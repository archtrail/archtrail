---
"@archtrail/cli": minor
---

`archtrail mcp` runs a Model Context Protocol server, so AI coding agents can ask which systems exist, who owns them, what depends on what (with the diagram and line behind each dependency), where an element is drawn and which decisions shaped it, and can check their own diagram edits before committing (`check_diagrams`). It works on one repository, re-reading the diagrams on every question, or on a whole organization with `--hub`.
