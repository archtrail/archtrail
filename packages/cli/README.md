# @archtrail/cli

Command-line interface for [archtrail](https://archtrail.github.io/archtrail/): architecture diagrams kept as code, published as a site and reviewed in pull requests.

> Early development. Commands and options may change before v1.0.

```sh
npm install --save-dev @archtrail/cli
```

Projects in other languages use the standalone binary or the Docker image instead, with no Node.js: see [getting started](https://archtrail.github.io/archtrail/p/getting-started.html).

```sh
archtrail init                        # example diagram, config file, GitHub workflows
archtrail validate                    # check the diagrams
archtrail serve                       # preview on http://127.0.0.1:4000, live reload
archtrail build                       # docs/architecture → _site
archtrail diff origin/main...HEAD     # what this branch changed in the architecture
archtrail report v1.0..v2.0           # audit trail: changes, pull requests, approvals
archtrail notify architecture.changed --from-json diff.json   # webhook event
archtrail hub build                   # one site for many repositories
archtrail mcp                         # MCP server for AI coding agents
```

`archtrail <command> --help` lists the options of each command.

## Documentation

- [CLI reference](https://archtrail.github.io/archtrail/p/reference-cli.html): every command and option
- [Configuration](https://archtrail.github.io/archtrail/p/reference-configuration.html): `archtrail.config.yml`
- [Validation rules](https://archtrail.github.io/archtrail/p/reference-validation-rules.html)
- Guides: [writing diagrams](https://archtrail.github.io/archtrail/p/guides-writing-diagrams.html), [rendering](https://archtrail.github.io/archtrail/p/guides-rendering.html), [reviewing changes](https://archtrail.github.io/archtrail/p/guides-review.html), [hub](https://archtrail.github.io/archtrail/p/guides-hub.html), [AI coding agents](https://archtrail.github.io/archtrail/p/guides-ai-agents.html)

The documentation is written in [`docs/guide`](https://github.com/archtrail/archtrail/tree/main/docs/guide) and built with archtrail itself.

## Webhook schema

The JSON Schema of the [webhook events](https://archtrail.github.io/archtrail/p/reference-webhook-events.html) ships with the package:

```js
import schema from '@archtrail/cli/webhook.schema.json' with { type: 'json' };
```

License: Apache-2.0
