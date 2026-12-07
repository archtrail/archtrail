# 10. A hand-rolled MCP server

Date: 2026-12-07

## Status

Accepted

## Context

AI coding agents change architecture as they change code. They should be able to ask which systems exist, where an element is drawn and which decisions shaped it, and check their diagram edits before they commit. The Model Context Protocol is how agents such as Claude Code, Cursor and Copilot call tools.

## Decision

`archtrail mcp` is an MCP server over stdin and stdout, written directly on the JSON-RPC protocol, without an SDK dependency. Its tools only read: `search`, `list_systems`, `get_system`, `get_element`, `list_decisions` and `check_diagrams`. On one repository it reads the diagrams again on every question; with `--hub` it answers for every repository of a hub.

## Consequences

- The standalone binary and the Docker image stay small, and the server needs neither Java nor a browser.
- Following new versions of the protocol is our work, not a dependency update.
- `archtrail init --agents` adds the rules that tell agents to use it to `AGENTS.md`, `CLAUDE.md`, Cursor and Copilot.
