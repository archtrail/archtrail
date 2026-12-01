# @archtrail/core

Core library for [archtrail](https://github.com/archtrail/archtrail): discover and parse architecture diagrams kept as code.

> Early development. The API may change before v1.0.

```ts
import { discoverDiagrams } from '@archtrail/core';

const diagrams = await discoverDiagrams('docs/architecture');
// [{ id, title, format: 'mermaid' | 'plantuml', path, category, code }, ...]
```

- Finds `.puml`, `.plantuml`, `.pu`, `.mmd`, `.mermaid` files, plus every ` ```mermaid `, ` ```plantuml ` and ` ```puml ` block in Markdown.
- Titles come from the nearest Markdown heading, the diagram's own title (`title ...`, Mermaid frontmatter, `%% title:`), or the file name.
- Ids are stable, URL-safe and unique. Output is sorted by path, so it is the same on every machine.

License: Apache-2.0
