---

title: AI coding agents
description: Agents that keep the diagrams current, an MCP server, and reviews that say what an agent changed
order: 20
---

When AI agents write the code, the diagrams are what people review. archtrail helps in three places: it tells agents to keep the diagrams current, answers their questions about the architecture, and marks what they changed in the pull request.

## Tell agents to keep the diagrams current

```console
$ archtrail init --agents
  create  AGENTS.md
  create  CLAUDE.md
  create  .github/copilot-instructions.md
  create  .cursor/rules/archtrail.mdc
  create  .mcp.json
```

The rules are the same in each file: when a change adds, removes or rewires a service, a database, a queue or a dependency, find the diagrams that draw it (with the MCP server's `get_element`), update them in the same change with the names the other diagrams use, and check them with `check_diagrams` or `archtrail validate` before committing.

Existing `AGENTS.md`, `CLAUDE.md` and Copilot instructions keep their content: the rules go in a section between `<!-- archtrail:begin -->` and `<!-- archtrail:end -->`, which running the command again updates. `.mcp.json` gets an `archtrail` server next to the ones it has.

## The MCP server

`archtrail mcp` runs a [Model Context Protocol](https://modelcontextprotocol.io) server on stdin and stdout, so agents (Claude Code, Cursor, Copilot, any MCP client) can ask about the architecture instead of guessing it from code. Add it to the agent, for example in `.mcp.json`:

```json
{ "mcpServers": { "archtrail": { "command": "archtrail", "args": ["mcp"] } } }
```

| Tool             | Answers                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `search`         | Systems, elements, diagrams and decisions matching every word of a query                                                                                     |
| `list_systems`   | Every system with its owner, domain, and what it depends on and is used by                                                                                   |
| `get_system`     | One system: owners, repository, dependencies both ways with the diagram and line behind each, diagrams, decisions                                            |
| `get_element`    | Where an element is drawn (file and line), what it uses and what uses it, its owners and the decisions that name it: the diagrams to update when it changes  |
| `list_decisions` | Decision records, for a system or naming an element                                                                                                          |
| `check_diagrams` | The checks of `validate` on the diagrams as they are on disk, and for the files given, which other diagrams draw each of their elements. One repository only |

On one repository it reads the diagrams again on every question, so it sees the agent's own edits. With `--hub <dir|url>` it answers for every repository of a [hub](hub.md), from its output directory or the URL it is published at.

Every tool only reads. Paths are relative to the repository root, so the agent can open them directly. Nothing is rendered, so the server needs neither Java nor a browser. Why it has no SDK dependency: [decision 10](../../decisions/0010-a-hand-rolled-mcp-server.md).

## Review what an agent changed

The [pull request comment](review.md#changes-by-ai-coding-agents) marks the diagrams an agent changed, with a note asking reviewers to check them against the code. The demo has [an example](https://github.com/archtrail/demo-orders/pull/1).
