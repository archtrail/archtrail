import { discoveryApiRef, fetchApiRef, useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { useEffect, useState } from 'react';
import {
  ELEMENT_ANNOTATION,
  type EntityArchitecture,
  entityArchitecture,
  type Manifest,
  ManifestError,
  manifestUrl,
  readManifest,
  SITE_ANNOTATION,
} from '../manifest.js';

export interface ArchitectureState {
  /** The annotation is missing: the entity has no archtrail site. */
  missing: boolean;
  loading: boolean;
  error?: Error;
  value?: { href: string; manifest: Manifest; architecture: EntityArchitecture };
}

/** Fetches the manifest the entity's annotation points at, and what it says about the entity. */
export function useArchitecture(): ArchitectureState {
  const { entity } = useEntity();
  const fetchApi = useApi(fetchApiRef);
  const discoveryApi = useApi(discoveryApiRef);
  const annotations = entity.metadata.annotations ?? {};
  const site = annotations[SITE_ANNOTATION];
  const element = annotations[ELEMENT_ANNOTATION];
  const { name, title } = entity.metadata;

  const [state, setState] = useState<ArchitectureState>({ missing: !site, loading: true });

  useEffect(() => {
    if (!site) {
      setState({ missing: true, loading: false });
      return undefined;
    }
    let current = true;
    setState({ missing: false, loading: true });
    (async () => {
      const proxy = site.trim().startsWith('/') ? await discoveryApi.getBaseUrl('proxy') : '';
      const href = manifestUrl(site, proxy);
      const response = await fetchApi.fetch(href);
      if (!response.ok) {
        throw new ManifestError(`Could not read ${href}: HTTP ${response.status}.`);
      }
      const manifest = readManifest(await response.json());
      const architecture = entityArchitecture(manifest, {
        name,
        ...(title && { title }),
        ...(element && { element }),
      });
      return { href, manifest, architecture };
    })().then(
      (value) => current && setState({ missing: false, loading: false, value }),
      (error: unknown) =>
        current &&
        setState({
          missing: false,
          loading: false,
          error: error instanceof Error ? error : new Error(String(error)),
        }),
    );
    return () => {
      current = false;
    };
  }, [site, element, name, title, fetchApi, discoveryApi]);

  return state;
}
