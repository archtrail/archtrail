# @archtrail/backstage-plugin

A [Backstage](https://backstage.io) frontend plugin that shows what an entity's architecture diagrams say about it, from the `architecture.json` that [archtrail](https://github.com/archtrail/archtrail) publishes with every site.

- **`EntityArchtrailCard`**, for the overview page: the element that stands for the entity (kind, technology, description), the arrows to and from it, and the diagrams it appears in, each linked to its page on the archtrail site.
- **`EntityArchtrailContent`**, for a tab: the card, a table of those diagrams with format, category, owner and last change, and the decisions about the entity.

Nothing is stored in Backstage: the plugin fetches `architecture.json` from the site when the page opens.

> Not published to npm yet. Build it from this repository to try it.

## Point an entity at its site

```yaml
# catalog-info.yaml
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: payment-service
  annotations:
    archtrail.github.io/site: https://acme.github.io/payments/
    # Optional: the element's name in the diagrams, when it differs from the entity's
    archtrail.github.io/element: Payment Service
spec:
  type: service
  owner: team-payments
  lifecycle: production
```

The entity is matched to an element of the model by name, as archtrail matches elements across diagrams: case, accents and punctuation do not count, and the element's other names (synonyms) count too. It tries the `archtrail.github.io/element` annotation, else the entity's title, else its name. When nothing matches, as for a `System` or a whole repository, every diagram of the site is listed.

### Sites that need credentials

For a site Backstage cannot fetch directly, such as private GitHub Pages, serve it through the [Backstage proxy](https://backstage.io/docs/plugins/proxying) and give the annotation a path, which is read relative to the proxy:

```yaml
# app-config.yaml
proxy:
  endpoints:
    /archtrail/payments:
      target: https://internal-docs.acme.com/payments
      headers:
        Authorization: Bearer ${ARCHTRAIL_SITE_TOKEN}
```

```yaml
annotations:
  archtrail.github.io/site: /archtrail/payments/
```

## Add it to the app

```tsx
// packages/app/src/components/catalog/EntityPage.tsx
import {
  EntityArchtrailCard,
  EntityArchtrailContent,
  isArchtrailAvailable,
} from '@archtrail/backstage-plugin';

// In the overview grid:
<EntitySwitch>
  <EntitySwitch.Case if={isArchtrailAvailable}>
    <Grid item md={6}>
      <EntityArchtrailCard />
    </Grid>
  </EntitySwitch.Case>
</EntitySwitch>

// As a tab:
<EntityLayout.Route path="/architecture" title="Architecture" if={isArchtrailAvailable}>
  <EntityArchtrailContent />
</EntityLayout.Route>
```

## Compatibility

The plugin reads `architecture.json` version 1, which is [frozen](https://archtrail.github.io/archtrail/p/reference-manifest.html#compatibility): it keeps working with every archtrail release that writes it. Unknown fields are ignored and unknown element kinds are shown as plain elements; a manifest of another version is refused with a message.

Written against `@backstage/core-plugin-api` 1.x, `@backstage/plugin-catalog-react` 4.x and React 17 or 18.
