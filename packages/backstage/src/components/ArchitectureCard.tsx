import { InfoCard, Link, Progress, ResponseErrorPanel } from '@backstage/core-components';
import { MissingAnnotationEmptyState } from '@backstage/plugin-catalog-react';
import { pageUrl, SITE_ANNOTATION } from '../manifest.js';
import { useArchitecture } from './useArchitecture.js';

const MAX_DIAGRAMS = 8;

/**
 * A card for an entity's overview page: the element that stands for the entity, what it
 * talks to, and the diagrams it appears in, linked to the archtrail site.
 */
export function ArchitectureCard() {
  const { missing, loading, error, value } = useArchitecture();
  if (missing) return <MissingAnnotationEmptyState annotation={SITE_ANNOTATION} />;
  if (loading) return <Progress />;
  if (error || !value) return <ResponseErrorPanel error={error ?? new Error('No manifest')} />;

  const { href, manifest, architecture } = value;
  const { element, diagrams, relations } = architecture;
  const site = pageUrl(href, './');
  return (
    <InfoCard
      title="Architecture"
      subheader={manifest.title}
      deepLink={{ title: 'Open the architecture site', link: site }}
    >
      {element ? (
        <p>
          <strong>{element.label}</strong> ({element.kind}
          {element.technology ? `, ${element.technology}` : ''})
          {element.description ? ` — ${element.description}` : ''}
        </p>
      ) : (
        <p>
          No element of the diagrams is named after this entity: showing every diagram of the
          repository. Set the <code>archtrail.github.io/element</code> annotation to the element's
          name to narrow it down.
        </p>
      )}
      {relations.length > 0 && (
        <ul>
          {relations.map((relation) => (
            <li key={`${relation.direction}:${relation.other}`}>
              {relation.direction === 'out' ? '→ ' : '← '}
              {relation.other}
              {relation.label ? `: ${relation.label}` : ''}
              {relation.technology ? ` (${relation.technology})` : ''}
            </li>
          ))}
        </ul>
      )}
      <p>
        {diagrams.length === 1 ? '1 diagram' : `${diagrams.length} diagrams`}
        {diagrams.length > MAX_DIAGRAMS ? `, first ${MAX_DIAGRAMS}:` : ':'}
      </p>
      <ul>
        {diagrams.slice(0, MAX_DIAGRAMS).map((diagram) => (
          <li key={diagram.id}>
            <Link to={pageUrl(href, diagram.page)}>{diagram.title}</Link>
          </li>
        ))}
      </ul>
    </InfoCard>
  );
}
