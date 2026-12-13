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

With version history from git:

```ts
import { discoverDiagrams, readDiagramHistory } from '@archtrail/core';

const diagrams = await discoverDiagrams('docs/architecture');
const history = await readDiagramHistory('docs/architecture', diagrams);
if (history.warning) console.warn(history.warning); // e.g. a shallow clone in CI

await buildSite({ diagrams, outDir: '_site', history: history.versions });
```

## What you get

- An index page with search (press `/`) grouped by category. Search also finds diagrams by the elements they draw, and links to the same search on the elements page. Filters for owner, domain and tag appear when diagrams have them. Search and filters are kept in the URL (`?q=orders+db&owner=payments-team`), so results can be linked.
- Tabs for Diagrams, Elements and Decisions, with their counts, when the site has more than diagrams. Element and decision pages link back to their list and have a search box that opens it, filtered.
- One page per diagram: pan (drag, arrow keys), zoom (wheel, `+`, `-`), fit (`0`, double-click), fullscreen, source view, and an elements panel (`e`) linking to each element's page
- One page per element (`e/<key>.html`): the diagrams it appears in, with the line and the name it has there, its owners, domains and tags, and every relation to and from it. `elements.html` lists them all by kind, with a search and a kind filter kept in the URL (`?q=orders&kind=database`).
- With `history`: a version history panel (`h`) listing every committed version, plus uncommitted changes. Step through versions with `[` and `]`, or arrow keys in the list. Versions load on demand; the newest ones and those next to the selected version are prefetched, so stepping feels instant.
- With `decisions` (from `readDecisions` in `@archtrail/core`): a page per Architecture Decision Record (`adr/<id>.html`), a searchable list of them (`decisions.html`), a Decisions panel (`d`) on the diagrams they link to or whose elements they name, and a Decisions section on element pages. Raw HTML in records is shown as text; links to files that are not on the site become plain text.
- Light and dark themes that follow the system setting, with a toggle
- `architecture.json`, a machine-readable manifest with the model of every diagram (see [`@archtrail/core`](../core/README.md#manifest)). Pass `repository` (from `readRepositoryInfo`) to record where the diagrams come from, and `identity` (from `discoverProject`) to merge declared synonyms.
- Only relative links, so the site works on GitHub Pages project URLs or any sub-path

## Rendering

| Format          | Where          | Notes                                                                                                                                |
| --------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Mermaid         | in the browser | Mermaid ships with the site (`assets/mermaid/`), `securityLevel: 'strict'`                                                           |
| PlantUML        | at build time  | Local `plantuml.jar` (`javaPlantUmlRenderer`), your own Kroki server (`krokiRenderer`) or PlantUML server (`serverPlantUmlRenderer`) |
| Structurizr DSL | at build time  | Each view as C4-PlantUML, through the `plantuml` renderer                                                                            |
| D2              | at build time  | The `d2` renderer: the local `d2` executable (`localD2Renderer()`) or Kroki (`krokiRenderer({ serverUrl, diagramType: 'd2' })`)      |
| draw.io         | at build time  | Built in: a `.drawio.svg` as drawn, a `.drawio` as a schematic                                                                       |

There is no default server on purpose: a public server would receive your diagram source. Run one yourself with `docker run -p 8080:8080 plantuml/plantuml-server:jetty` if you do not want Java locally.

PlantUML SVGs are embedded as images, so any script inside them never runs.

Sites load nothing from other origins, so they work offline and behind a firewall. Every page sets a Content Security Policy (`CONTENT_SECURITY_POLICY`) that allows scripts only from the site itself: no CDN, no inline scripts. Inline styles stay allowed, because Mermaid writes a `<style>` element into each SVG. Mermaid's ESM build (about 5.6 MB, without source maps) is copied only into sites that have Mermaid diagrams, and a page downloads only the chunks its diagram type needs.

For build-time Mermaid (syntax checks and visual diffs), `browserMermaidRenderer()` renders in headless Chrome with the bundled Mermaid version, the same SVG the site shows, and `krokiRenderer({ serverUrl, diagramType: 'mermaid' })` through Kroki. Close the browser renderer with `close()` when done.

`cachedRenderer(renderer, { dir })` keeps rendered SVGs on disk, keyed by the code and the renderer's `cacheKey()`, so unchanged diagrams are not rendered again across builds. Failures are not cached. `pruneRenderCache(dir, days)` removes entries unused for that long.

A diagram that fails to render still gets a page, showing the error and its source. `buildSite` returns every failure in `errors`.

With history, every PlantUML version is rendered at build time. Versions are stored by content under `d/v/`, so identical code is rendered and written once. An old version that fails to render is marked in the history panel and does not count as a build error.

## Marking changes

```ts
import { markSvg } from '@archtrail/viewer';

const { svg, missed } = markSvg(renderedSvg, {
  elements: [{ kind: 'added', id: 'Fraud', label: 'Fraud Service' }],
  relations: [{ kind: 'changed', from: 'Orders', to: 'Fraud', occurrence: 0 }],
});
```

Marks a rendered diagram in the ghosted-print style: what did not change fades towards the paper, added elements get a solid frame tagged `NEW`, changed ones a dashed frame tagged `CHANGED`, removed ones a hatched frame tagged `REMOVED`, and relations are redrawn in the accent colour. Elements are found by the ids PlantUML (`elem_…`, `data-qualified-name`) and Mermaid (node, edge and sequence `data-*` attributes) put in their SVG, else by their label. `missed` lists what could not be found. Options: `accent`, `paper`, `ghost` (how much of the unchanged drawing shows), `idPrefix`.

License: Apache-2.0
