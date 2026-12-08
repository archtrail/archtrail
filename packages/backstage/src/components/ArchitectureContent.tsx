import {
  Content,
  Link,
  Progress,
  ResponseErrorPanel,
  Table,
  type TableColumn,
} from '@backstage/core-components';
import { MissingAnnotationEmptyState } from '@backstage/plugin-catalog-react';
import {
  type ManifestDecision,
  type ManifestDiagram,
  pageUrl,
  SITE_ANNOTATION,
} from '../manifest.js';
import { ArchitectureCard } from './ArchitectureCard.js';
import { useArchitecture } from './useArchitecture.js';

/**
 * A tab for an entity page: the card, every diagram the entity appears in with its owner
 * and last change, and the decisions about it.
 */
export function ArchitectureContent() {
  const { missing, loading, error, value } = useArchitecture();
  if (missing) return <MissingAnnotationEmptyState annotation={SITE_ANNOTATION} />;
  if (loading) return <Progress />;
  if (error || !value) return <ResponseErrorPanel error={error ?? new Error('No manifest')} />;

  const { href, architecture } = value;
  const link = (page: string, text: string) => <Link to={pageUrl(href, page)}>{text}</Link>;

  const diagramColumns: TableColumn<ManifestDiagram>[] = [
    { title: 'Diagram', field: 'title', render: (row) => link(row.page, row.title) },
    { title: 'Format', field: 'format' },
    { title: 'Category', field: 'category' },
    { title: 'Owner', field: 'owner' },
    {
      title: 'Last changed',
      render: (row) => {
        const last = row.history?.lastChanged;
        if (!last?.date) return '';
        return `${last.date.slice(0, 10)}${last.author ? ` by ${last.author}` : ''}`;
      },
    },
  ];
  const decisionColumns: TableColumn<ManifestDecision>[] = [
    { title: 'Decision', field: 'title', render: (row) => link(row.page, row.title) },
    { title: 'Status', field: 'status' },
    { title: 'Date', field: 'date' },
  ];

  return (
    <Content>
      <div style={{ display: 'grid', gap: 24 }}>
        <ArchitectureCard />
        <Table
          title="Diagrams"
          options={{ paging: architecture.diagrams.length > 20, pageSize: 20, search: true }}
          columns={diagramColumns}
          data={architecture.diagrams}
        />
        {architecture.decisions.length > 0 && (
          <Table
            title="Decisions"
            options={{ paging: false, search: false }}
            columns={decisionColumns}
            data={architecture.decisions}
          />
        )}
      </div>
    </Content>
  );
}
