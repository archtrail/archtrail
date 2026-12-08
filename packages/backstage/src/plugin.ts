import {
  createComponentExtension,
  createPlugin,
  createRoutableExtension,
  createRouteRef,
} from '@backstage/core-plugin-api';

export const rootRouteRef = createRouteRef({ id: 'archtrail' });

/** Shows architecture diagrams kept as code, from the `architecture.json` archtrail publishes. */
export const archtrailPlugin = createPlugin({
  id: 'archtrail',
  routes: { root: rootRouteRef },
});

/** A tab for entity pages: diagrams, the entity's element and arrows, decisions. */
export const EntityArchtrailContent = archtrailPlugin.provide(
  createRoutableExtension({
    name: 'EntityArchtrailContent',
    component: () =>
      import('./components/ArchitectureContent.js').then((module) => module.ArchitectureContent),
    mountPoint: rootRouteRef,
  }),
);

/** A card for entity overview pages. */
export const EntityArchtrailCard = archtrailPlugin.provide(
  createComponentExtension({
    name: 'EntityArchtrailCard',
    component: {
      lazy: () =>
        import('./components/ArchitectureCard.js').then((module) => module.ArchitectureCard),
    },
  }),
);
