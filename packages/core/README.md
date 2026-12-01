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

## Version history

```ts
import { discoverDiagrams, readDiagramHistory } from '@archtrail/core';

const diagrams = await discoverDiagrams('docs/architecture');
const { status, warning, versions } = await readDiagramHistory('docs/architecture', diagrams);
// versions.get(id) → [{ commit, date, author, subject, code }, ...], newest first
```

- Reads every committed version from git, following renames. Commits that left a diagram unchanged are skipped.
- Each Markdown block has its own history, matched by its position in the file.
- Never throws for a missing repository or a shallow clone. `status` is `'complete'`, `'shallow'` (older versions missing; in GitHub Actions use `fetch-depth: 0`) or `'unavailable'` (not a git repository, or git is not installed), and `warning` explains the gap.

License: Apache-2.0
