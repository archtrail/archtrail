---
"@archtrail/core": minor
"@archtrail/cli": minor
---

`archtrail init --agents` tells AI coding agents to keep the diagrams current: the same rules in `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md` and a Cursor rule (in a marked section, so existing content stays and running it again updates them), and the archtrail MCP server in `.mcp.json`. `archtrail diff` and the pull request comment mark the diagrams an AI agent changed (as author or `Co-authored-by:`), with a note asking reviewers to check them against the code; more agents can be named under `agents` in the config file. Commits read from git now carry the author's email.
