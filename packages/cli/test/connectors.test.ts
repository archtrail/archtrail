import { describe, expect, it } from 'vitest';
import {
  deliveries,
  jiraWiki,
  markdown,
  slackMessage,
  summarize,
  teamsMessage,
} from '../src/connectors.js';
import type { WebhookEvent } from '../src/notify.js';

const event = (over: Partial<WebhookEvent> = {}): WebhookEvent =>
  ({
    $schema: '',
    schemaVersion: 1,
    event: 'architecture.merged',
    id: 'id',
    createdAt: '2026-12-08T00:00:00Z',
    generator: { name: 'archtrail', version: '0.0.0' },
    repository: 'acme/shop',
    pullRequest: {
      number: 7,
      title: 'Refunds <!channel>',
      url: 'https://github.com/acme/shop/pull/7',
    },
    owners: ['@acme/payments', '@ada'],
    diff: {
      range: 'a...b',
      base: 'a',
      head: 'b',
      tickets: ['PAY-12', 'OPS-3', 'PAY-12'],
      elements: { added: [], removed: [] },
      relations: { added: [], removed: [] },
      diagrams: [
        {
          id: 'refund',
          status: 'added',
          title: 'Refund flow',
          path: 'payments/refund.puml',
          format: 'plantuml',
        },
      ],
    },
    ...over,
  }) as WebhookEvent;

describe('connectors', () => {
  it('summarize a change in one title and a line per diagram', () => {
    expect(summarize(event())).toEqual({
      title: 'Architecture change merged #7 Refunds <!channel> in acme/shop',
      url: 'https://github.com/acme/shop/pull/7',
      lines: ['Refund flow (added)'],
      owners: ['@acme/payments', '@ada'],
    });
  });

  it('escape Slack markup, so a pull request title cannot ping a channel', () => {
    const message = slackMessage(summarize(event()), { '@ada': 'U0ADA' });
    const text = JSON.stringify(message.blocks);
    expect(text).toContain('Refunds &lt;!channel&gt;');
    expect(text).toContain('Owners: @acme/payments <@U0ADA>');
  });

  it('mention Teams owners mapped to an e-mail', () => {
    const card = teamsMessage(summarize(event()), { '@ada': 'ada@acme.com' });
    const content = card.attachments[0]?.content as { msteams?: { entities: unknown[] } };
    expect(content.msteams?.entities).toEqual([
      { type: 'mention', text: '<at>ada</at>', mentioned: { id: 'ada@acme.com', name: 'ada' } },
    ]);
  });

  it('write Markdown for Linear and wiki markup for Jira Data Center', () => {
    const summary = summarize(event());
    expect(markdown(summary)).toBe(
      '**[Architecture change merged \\#7 Refunds \\<\\!channel\\> in acme/shop](<https://github.com/acme/shop/pull/7>)**\n\n- Refund flow (added)',
    );
    expect(jiraWiki(summary)).toMatch(
      /^\*\[Architecture change merged .*\|https:\/\/github.com\/acme\/shop\/pull\/7\]\*\n\* Refund flow \(added\)$/,
    );
  });

  it('keep titles and diagram names from adding links or formatting', () => {
    const summary = {
      ...summarize(event()),
      title: 'Click [here](https://evil.example) *now* [x|https://evil.example]',
      lines: ['[a](https://evil.example)'],
    };
    expect(markdown(summary)).not.toMatch(/[^\\]\[here\]\(/);
    expect(markdown(summary)).toContain('\\[a\\](https://evil.example)');
    expect(jiraWiki(summary)).toContain('\\[x\\|https://evil.example\\]');
    expect(jiraWiki(summary)).toContain('\\*now\\*');
    expect(JSON.stringify(teamsMessage(summary, {}))).not.toContain('](https');
  });

  it('comment once per issue, in the projects the config names', () => {
    const settings = {
      config: {
        file: 'x',
        tickets: { url: 'https://acme.atlassian.net/browse/{key}', projects: ['PAY'] },
      },
      env: { ARCHTRAIL_JIRA_TOKEN: 'pat', ARCHTRAIL_LINEAR_TOKEN: 'lin' },
    };
    const jira = deliveries('jira', event(), settings);
    expect(jira.map((d) => [d.label, d.url, d.headers.Authorization])).toEqual([
      ['Jira PAY-12', 'https://acme.atlassian.net/rest/api/2/issue/PAY-12/comment', 'Bearer pat'],
    ]);
    const linear = deliveries('linear', event(), settings);
    expect(linear).toHaveLength(1);
    expect(JSON.parse(linear[0]?.body ?? '').variables.issueId).toBe('PAY-12');
    expect(linear[0]?.headers.Authorization).toBe('lin');
  });

  it('leave issues alone until the change is merged', () => {
    const settings = { config: undefined, env: { ARCHTRAIL_LINEAR_TOKEN: 'lin' } };
    expect(deliveries('linear', event({ event: 'architecture.changed' }), settings)).toEqual([]);
  });
});
