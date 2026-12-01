# @archtrail/viewer

Builds a static, interactive website from architecture diagrams discovered by [`@archtrail/core`](../core).

> Early development. The API may change before v1.0.

```ts
import { discoverDiagrams } from '@archtrail/core';
import { buildSite, javaPlantUmlRenderer } from '@archtrail/viewer';

const diagrams = await discoverDiagrams('docs/architecture');
const { errors } = await buildSite({
  diagrams,
  outDir: '_site',
  title: 'Payments Architecture',
  plantuml: javaPlantUmlRenderer({ jarPath: 'plantuml.jar' }),
});
```

## What you get

- An index page with search (press `/`) grouped by category
- One page per diagram: pan (drag, arrow keys), zoom (wheel, `+`, `-`), fit (`0`, double-click), fullscreen, source view
- Light and dark themes that follow the system setting, with a toggle
- `diagrams.json`, a machine-readable listing
- Only relative links, so the site works on GitHub Pages project URLs or any sub-path

## Rendering

| Format   | Where          | Notes                                                                                                |
| -------- | -------------- | ---------------------------------------------------------------------------------------------------- |
| Mermaid  | in the browser | Loads a pinned Mermaid version from jsDelivr, `securityLevel: 'strict'`                              |
| PlantUML | at build time  | Local `plantuml.jar` (`javaPlantUmlRenderer`) or your own PlantUML server (`serverPlantUmlRenderer`) |

There is no default PlantUML server on purpose: a public server would receive your diagram source. Run one yourself with `docker run -p 8080:8080 plantuml/plantuml-server:jetty` if you do not want Java locally.

PlantUML SVGs are embedded as images, so any script inside them never runs.

A diagram that fails to render still gets a page, showing the error and its source. `buildSite` returns every failure in `errors`.

License: Apache-2.0
