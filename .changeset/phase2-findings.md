---
"@archtrail/cli": patch
"@archtrail/hub": patch
"@archtrail/viewer": patch
"@archtrail/backstage-plugin": patch
---

Safer links and comments, clearer messages:

- Links taken from a manifest or a hub are only followed when they are http(s) or relative: the hub and the Backstage plugin no longer link to `javascript:` or other schemes, and the plugin refuses proxy paths with `..`, `//` or backslashes.
- `gitlab comment` and `bitbucket comment` update only a comment archtrail's own account wrote; a comment someone else wrote with the same marker is left alone.
- Pull request titles and diagram names cannot add links or formatting to Teams, Jira or Linear messages.
- `notify --to linear` reports GraphQL errors, which Linear answers with HTTP 200, and `ARCHTRAIL_LINEAR_API_URL` points it at another endpoint. Jira and Linear comments are not sent again after a timeout, a rate limit's `Retry-After` is waited out (up to 30 seconds), and a network error says its cause.
- `hub build --notify` fills in the ticket keys of the commits since the previous build, and a failed clone shows git's `fatal:` line.
- `mcp --hub` also takes the path of `hub.json`; `serve` explains a port already in use; counts read "1 system", "1 diagram page".
- The GitLab note only mentions faded images when it has images.
- Site: code blocks, the diagram source and the hub plans can be scrolled from the keyboard; wide hub plans fade at the side there is more to see; on a phone, diagrams open at a readable size and the tools fit one row; every format has its glyph; the search field runs the full width.
- Diff images of Mermaid diagrams are drawn in the site's graphite palette, and the label of a changed relation is no longer faded.
