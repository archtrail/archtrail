# @archtrail/core

Core library for [archtrail](https://github.com/archtrail/archtrail): discover, parse and model architecture diagrams kept as code.

> Early development. The API may change before v1.0.

```ts
import { discoverDiagrams } from '@archtrail/core';

const diagrams = await discoverDiagrams('docs/architecture');
// [{ id, title, format: 'mermaid' | 'plantuml' | 'drawio' | 'structurizr' | 'd2', path, category, code }, ...]
```

- Finds `.puml`, `.plantuml`, `.pu`, `.mmd`, `.mermaid`, `.drawio`, `.drawio.svg`, `.dsl` (Structurizr) and `.d2` files, plus every ` ```mermaid `, ` ```plantuml `, ` ```puml ` and ` ```d2 ` block in Markdown. A `.drawio` file gives one diagram per page, a Structurizr workspace one per view.
- Titles come from the nearest Markdown heading, the diagram's own title (`title ...`, Mermaid frontmatter, `%% title:`, a draw.io page name, a Structurizr view title), or the file name.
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

## Model

```ts
import { buildProjectModel, discoverProject } from '@archtrail/core';

const { diagrams, identity } = await discoverProject('docs/architecture');
const model = buildProjectModel(diagrams, identity);
// model.elements → [{ key, label, kind, technology?, description?, names, occurrences }, ...]
// model.relations → [{ from, to, occurrences: [{ diagram, line, label?, technology? }] }, ...]
// model.diagrams.get(id) → { supported: true, elements, skipped } | { supported: false, reason }
```

- Extracts each diagram's elements and relations ([supported syntax](https://archtrail.github.io/archtrail/p/reference-supported-syntax.html)) and merges them: the same name in two diagrams is one element, and so are names declared synonyms under `elements.synonyms` in `architecture.yml`.
- An element's `label` is the name declared in `architecture.yml`, otherwise the one most diagrams use. `names` lists the other spellings.

## Diff

```ts
import {
  diffArchitecture,
  discoverProject,
  discoverProjectAtRevision,
  mergeBase,
} from '@archtrail/core';

const base = await discoverProjectAtRevision(
  'docs/architecture',
  await mergeBase('.', 'origin/main', 'HEAD'),
);
const head = await discoverProject('docs/architecture');
const diff = diffArchitecture(base.diagrams, head.diagrams, { identity: head.identity });
// diff.diagrams → [{ id, status: 'added' | 'removed' | 'modified', title, path, model?, unsupported? }, ...]
// model → { elements: { added, removed, changed }, relations: { added, removed, changed } }
// diff.elements / diff.relations → { added, removed } across the whole project
```

- `discoverProjectAtRevision` reads a directory as it was at a git revision (branch, tag, commit), without touching the working tree.
- Diagrams are matched by id (their path). Elements are matched by key, with the head's synonyms on both sides, so declaring a synonym is no rename. Relations are matched one for one, so a message sent twice in a sequence diagram counts twice; a relation whose label or technology changed is `changed`.
- A modified diagram with an empty model diff changed only its layout, styling or comments.
- `diagramMarks(diagram, base, head, { identity })` says what to mark on each rendering: removals on the base, additions and changes on the head, with the ids the diagram source uses (aliases, node ids), which is what rendered SVG carries.

## Decisions

```ts
import { mentionedElements, readDecisions } from '@archtrail/core';

const { decisions, issues } = await readDecisions('docs/adr', { sourceDir, diagrams });
// [{ id: 'adr-0003', number: 3, title, status, date, deciders, path, body, diagrams, links }, ...]
const keys = mentionedElements(decisions[0], model.elements); // elements it names
```

- Reads Architecture Decision Records in the MADR (front matter, or `* Status:` lines) and adr-tools (`# 3. Title`, `Date:`, `## Status`) formats, sorted by number. `README`, `index` and `template` files are skipped.
- `diagrams` holds the ids of the diagrams a record links to with Markdown links, or lists under `diagrams:` in its front matter. `issues` reports entries that are not diagrams.
- `DEFAULT_DECISION_DIRS` lists where records usually live (`docs/adr`, `docs/decisions`, …).
- With `decisions` (and a `model`), `createManifest` adds `decisions` to `architecture.json`, each with the diagrams it links to and the elements it names.

## Manifest

`architecture.json` describes a repository's diagrams and the elements they show, for other tools, such as the hub that collects them from many repositories. Its [JSON Schema](schema/architecture.schema.json) ships with this package as `@archtrail/core/schema.json`, and every manifest points to it in `$schema`.

```ts
import { buildProjectModel, createManifest, readRepositoryInfo } from '@archtrail/core';

const manifest = createManifest({
  diagrams,
  title: 'Shop',
  generatorVersion: '0.7.0',
  repository: await readRepositoryInfo('docs/architecture'), // { url, commit, branch }
  history: versions, // optional: adds { revisions, lastChanged } per diagram
  model: buildProjectModel(diagrams, identity), // optional: adds elements, relations, model per diagram
});
```

```json
{
  "$schema": "https://raw.githubusercontent.com/archtrail/archtrail/main/packages/core/schema/architecture.schema.json",
  "schemaVersion": 1,
  "generator": { "name": "archtrail", "version": "0.7.0" },
  "generatedAt": "2026-02-03T04:05:06.000Z",
  "title": "Shop",
  "repository": { "url": "https://github.com/acme/shop", "commit": "…", "branch": "main" },
  "diagrams": [
    {
      "id": "payments-checkout-mmd",
      "title": "Checkout",
      "format": "mermaid",
      "path": "payments/checkout.mmd",
      "category": "payments",
      "page": "d/payments-checkout-mmd.html",
      "owner": "payments-team",
      "history": {
        "revisions": 3,
        "lastChanged": { "commit": "…", "date": "…", "author": "…", "subject": "…" }
      },
      "model": { "supported": true, "elements": ["web-app", "payment-service"], "skipped": 0 }
    }
  ],
  "elements": [
    {
      "key": "payment-service",
      "label": "Payment Service",
      "kind": "container",
      "technology": "Go",
      "names": ["payments"],
      "diagrams": [{ "id": "payments-checkout-mmd", "line": 4 }]
    }
  ],
  "relations": [
    {
      "from": "web-app",
      "to": "payment-service",
      "diagrams": [
        { "id": "payments-checkout-mmd", "line": 6, "label": "pays", "technology": "HTTPS" }
      ]
    }
  ]
}
```

- `schemaVersion` is raised only for changes that break readers; new optional fields keep it. Readers should ignore fields they do not know and reject versions they do not know.
- Diagram source code is not included. `page` is relative to the manifest; `line` is a line of the diagram's source file.
- Element `key`s are stable across diagrams and repositories: the canonical name, lower-cased, with every run of other characters replaced by a dash.
- The repository URL never contains credentials, even when the git remote does (as in many CI checkouts). Local remotes are left out.

License: Apache-2.0
