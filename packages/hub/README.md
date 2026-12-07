# @archtrail/hub

Hub library for [archtrail](https://github.com/archtrail/archtrail): collect the `architecture.json` manifests of many repositories, index and search them, and link the systems they describe into one dependency graph.

> Early development. The API may change before v1.0.

The pieces do not care how manifests arrive: downloaded from a published site, built from a clone, or pushed to a server. `archtrail hub` uses them to build a static hub site.

```ts
import { buildHubIndex, fetchManifest, searchHub, searchRecords } from '@archtrail/hub';

const manifest = await fetchManifest('https://acme.github.io/payments/architecture.json');
const index = buildHubIndex([
  { source: 'acme/payments', manifest, site: 'https://acme.github.io/payments/' },
  // ...one entry per repository
]);

index.systems; // one per repository: name, owner, domain, counts, links
index.edges; // { from, to, evidence } between systems
searchHub(searchRecords(index), 'stripe'); // systems, elements, diagrams, decisions
```

## Systems and dependencies

Each repository is one system: the one it declares (`system:` in its root `architecture.yml`, or its Backstage `catalog-info.yaml`), else one named after the repository.

A system depends on another when:

- **drawn:** a diagram in any repository has an arrow whose ends belong to different systems. An end belongs to the system it is named like (its key or one of its other names matches the system's key); any other element belongs to the repository that draws it. "Checkout → Payments" in the Orders repository and "Orders → Payments API" in the Payments repository both make Orders depend on Payments.
- **declared:** the system lists the other one under `dependsOn`. Names that match no system in the hub are kept in `unresolved`.

Every edge keeps its evidence: which diagram, at which line, drew it.

## API

| Function                              | Does                                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| `parseHubConfig(text)`                | Reads `archtrail.hub.yml`; throws `HubConfigError` listing every problem               |
| `fetchManifest(url, options)`         | Downloads and checks a published `architecture.json`                                   |
| `readManifest(data)`                  | Checks parsed JSON is a manifest of a schema version this package reads                |
| `buildHubIndex(inputs, options)`      | Systems, elements across repositories, edges between systems, issues                   |
| `neighbours(index, key)`              | What a system depends on, and what depends on it                                       |
| `catalog(index, 'owner' \| 'domain')` | Systems grouped by owner or domain, including the owners and domains of their diagrams |
| `diagramLink(system, diagram)`        | The diagram's page on the published site, else its file at the indexed commit          |
| `searchRecords(index)`                | Everything searchable, as a flat list the static site ships as JSON                    |
| `searchHub(records, query, options)`  | Records matching every word, best first                                                |
