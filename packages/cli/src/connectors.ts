import type { ArchtrailConfig } from './config.js';
import type { CliIo } from './io.js';
import type { WebhookEvent } from './notify.js';

/**
 * Native connectors: thin adapters that turn a webhook event into a Slack or Microsoft
 * Teams message, or a comment on the Jira or Linear issues a change names. They read only
 * the event, never the repository.
 */
export const CONNECTORS = ['webhook', 'slack', 'teams', 'jira', 'linear'] as const;
export type Connector = (typeof CONNECTORS)[number];

/** What a message says, before it is shaped for one tool. */
export interface Summary {
  /** One line: what happened, and where. */
  title: string;
  /** Link to the pull request or the release, when known. */
  url?: string;
  /** One line per diagram, at most {@link MAX_LINES}. */
  lines: string[];
  /** CODEOWNERS owners the change concerns. */
  owners: string[];
}

const MAX_LINES = 15;

/** The summary of an event, for people. */
export function summarize(event: WebhookEvent): Summary {
  const where = event.repository ? ` in ${event.repository}` : '';
  const pr = event.pullRequest;
  const prText = pr ? ` #${pr.number}${pr.title ? ` ${pr.title}` : ''}` : '';
  const owners = event.owners ?? [];

  if (event.event === 'report.published') {
    const tag = event.release?.tag;
    const report = event.report as { diagrams?: unknown[] } | undefined;
    const count = report?.diagrams?.length ?? 0;
    return {
      title: `Architecture audit report${tag ? ` for ${tag}` : ''}${where}`,
      ...(event.release?.url && { url: event.release.url }),
      lines: [
        `${count} ${count === 1 ? 'diagram' : 'diagrams'} changed since the previous release.`,
      ],
      owners,
    };
  }

  const verb =
    event.event === 'architecture.merged' ? 'Architecture change merged' : 'Architecture changed';
  const diagrams = event.diff?.diagrams ?? [];
  const lines = diagrams.map((diagram) => {
    const parts: string[] = [];
    const model = diagram.model;
    if (model) {
      const count = (n: number, what: string, how: string) =>
        n > 0 ? parts.push(`${n} ${what}${n === 1 ? '' : 's'} ${how}`) : 0;
      count(model.elements.added.length, 'element', 'added');
      count(model.elements.removed.length, 'element', 'removed');
      count(model.elements.changed.length, 'element', 'changed');
      count(model.relations.added.length, 'relation', 'added');
      count(model.relations.removed.length, 'relation', 'removed');
      count(model.relations.changed.length, 'relation', 'changed');
    }
    const status = diagram.status === 'modified' ? '' : ` (${diagram.status})`;
    return `${diagram.title}${status}${parts.length > 0 ? `: ${parts.join(', ')}` : ''}`;
  });
  if (lines.length > MAX_LINES) {
    const more = lines.length - (MAX_LINES - 1);
    lines.splice(MAX_LINES - 1, lines.length, `and ${more} more diagrams`);
  }
  return {
    title: `${verb}${prText}${where}`,
    ...(pr?.url && { url: pr.url }),
    lines,
    owners,
  };
}

/** A request one connector makes. */
export interface Delivery {
  connector: Connector;
  /** What it is for, in messages: `Slack`, `Jira PAY-12`. */
  label: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

export interface ConnectorSettings {
  config: ArchtrailConfig | undefined;
  env: CliIo['env'];
}

/**
 * The requests that deliver an event to one connector. Chat connectors get every event;
 * the issue trackers only `architecture.merged`, the change that actually happened, so a
 * pull request that is pushed to ten times does not comment ten times.
 *
 * @throws Error naming the setting that is missing.
 */
export function deliveries(
  connector: Exclude<Connector, 'webhook'>,
  event: WebhookEvent,
  settings: ConnectorSettings,
): Delivery[] {
  const summary = summarize(event);
  const { env, config } = settings;
  const json = { 'Content-Type': 'application/json' };
  switch (connector) {
    case 'slack': {
      const url = required(env.ARCHTRAIL_SLACK_WEBHOOK_URL, 'ARCHTRAIL_SLACK_WEBHOOK_URL');
      const body = slackMessage(summary, config?.connectors?.slack?.owners ?? {});
      return [{ connector, label: 'Slack', url, headers: json, body: JSON.stringify(body) }];
    }
    case 'teams': {
      const url = required(env.ARCHTRAIL_TEAMS_WEBHOOK_URL, 'ARCHTRAIL_TEAMS_WEBHOOK_URL');
      const body = teamsMessage(summary, config?.connectors?.teams?.owners ?? {});
      return [{ connector, label: 'Teams', url, headers: json, body: JSON.stringify(body) }];
    }
    case 'jira': {
      if (event.event !== 'architecture.merged') return [];
      const keys = issueKeys(event, config);
      if (keys.length === 0) return [];
      const base = jiraBase(env, config);
      const token = required(env.ARCHTRAIL_JIRA_TOKEN, 'ARCHTRAIL_JIRA_TOKEN');
      const email = env.ARCHTRAIL_JIRA_EMAIL;
      // Jira Cloud: an API token with the account's e-mail, and the v3 API with rich text.
      // Jira Data Center: a personal access token, and the v2 API with wiki markup.
      const headers = {
        ...json,
        Authorization: email
          ? `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`
          : `Bearer ${token}`,
      };
      return keys.map((key) => ({
        connector,
        label: `Jira ${key}`,
        url: `${base}/rest/api/${email ? 3 : 2}/issue/${encodeURIComponent(key)}/comment`,
        headers,
        body: JSON.stringify({ body: email ? jiraDocument(summary) : jiraWiki(summary) }),
      }));
    }
    case 'linear': {
      if (event.event !== 'architecture.merged') return [];
      const keys = issueKeys(event, config);
      if (keys.length === 0) return [];
      const token = required(env.ARCHTRAIL_LINEAR_TOKEN, 'ARCHTRAIL_LINEAR_TOKEN');
      const query =
        'mutation ($issueId: String!, $body: String!) { commentCreate(input: { issueId: $issueId, body: $body }) { success } }';
      return keys.map((key) => ({
        connector,
        label: `Linear ${key}`,
        url: 'https://api.linear.app/graphql',
        headers: { ...json, Authorization: token },
        body: JSON.stringify({ query, variables: { issueId: key, body: markdown(summary) } }),
      }));
    }
  }
}

/** Issue keys of the change, limited to `tickets.projects` when the config names some. */
function issueKeys(event: WebhookEvent, config: ArchtrailConfig | undefined): string[] {
  const projects = config?.tickets?.projects;
  const keys = event.diff?.tickets ?? [];
  return [...new Set(keys)].filter(
    (key) => !projects || projects.includes(key.slice(0, key.lastIndexOf('-')).toUpperCase()),
  );
}

/** `ARCHTRAIL_JIRA_URL`, else the site of `tickets.url`. */
function jiraBase(env: CliIo['env'], config: ArchtrailConfig | undefined): string {
  const explicit = env.ARCHTRAIL_JIRA_URL;
  if (explicit) return explicit.replace(/\/+$/, '');
  const tickets = config?.tickets?.url;
  if (tickets) {
    const browse = tickets.indexOf('/browse/');
    return browse > 0 ? tickets.slice(0, browse) : new URL(tickets).origin;
  }
  throw new Error('Set ARCHTRAIL_JIRA_URL, or tickets.url in the config file.');
}

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Set ${name}.`);
  return value;
}

/**
 * A Slack message for an incoming webhook. Owners are mentioned when the config maps them
 * to Slack ids (`U…` a person, `S…` a user group), so the people concerned are notified,
 * not everyone in the channel.
 */
export function slackMessage(summary: Summary, owners: Readonly<Record<string, string>>) {
  const text = (value: string) =>
    value.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string);
  const title = summary.url ? `<${summary.url}|${text(summary.title)}>` : text(summary.title);
  const mentions = summary.owners.map((owner) => {
    const id = owners[owner];
    if (!id) return text(owner);
    return id.startsWith('S') ? `<!subteam^${id}>` : `<@${id}>`;
  });
  const blocks: unknown[] = [{ type: 'section', text: { type: 'mrkdwn', text: `*${title}*` } }];
  if (summary.lines.length > 0) {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: summary.lines.map((line) => `• ${text(line)}`).join('\n') },
    });
  }
  if (mentions.length > 0) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `Owners: ${mentions.join(' ')}` }],
    });
  }
  return { text: summary.title, blocks };
}

/**
 * A Microsoft Teams message for a Workflows webhook ("When a Teams webhook request is
 * received"): an Adaptive Card that mentions the owners the config maps to an e-mail or
 * Entra ID, so they are notified.
 */
export function teamsMessage(summary: Summary, owners: Readonly<Record<string, string>>) {
  const entities: unknown[] = [];
  const names = summary.owners.map((owner) => {
    const id = owners[owner];
    if (!id) return owner;
    const name = owner.replace(/^@/, '');
    entities.push({ type: 'mention', text: `<at>${name}</at>`, mentioned: { id, name } });
    return `<at>${name}</at>`;
  });
  const body: unknown[] = [
    { type: 'TextBlock', text: summary.title, weight: 'Bolder', wrap: true },
    ...summary.lines.map((line) => ({
      type: 'TextBlock',
      text: `- ${line}`,
      wrap: true,
      spacing: 'None',
    })),
  ];
  if (names.length > 0)
    body.push({
      type: 'TextBlock',
      text: `Owners: ${names.join(', ')}`,
      wrap: true,
      isSubtle: true,
    });
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body,
          ...(summary.url && {
            actions: [{ type: 'Action.OpenUrl', title: 'Open', url: summary.url }],
          }),
          ...(entities.length > 0 && { msteams: { entities } }),
        },
      },
    ],
  };
}

/** Markdown, for Linear. */
export function markdown(summary: Summary): string {
  const title = summary.url ? `[${summary.title}](${summary.url})` : summary.title;
  return [`**${title}**`, '', ...summary.lines.map((line) => `- ${line}`)].join('\n');
}

/** Jira Cloud's rich text (Atlassian Document Format). */
export function jiraDocument(summary: Summary) {
  const titleText = {
    type: 'text',
    text: summary.title,
    marks: [
      { type: 'strong' },
      ...(summary.url ? [{ type: 'link', attrs: { href: summary.url } }] : []),
    ],
  };
  return {
    type: 'doc',
    version: 1,
    content: [
      { type: 'paragraph', content: [titleText] },
      ...(summary.lines.length > 0
        ? [
            {
              type: 'bulletList',
              content: summary.lines.map((line) => ({
                type: 'listItem',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: line }] }],
              })),
            },
          ]
        : []),
    ],
  };
}

/** Jira Data Center's wiki markup. */
export function jiraWiki(summary: Summary): string {
  const title = summary.url ? `[${summary.title}|${summary.url}]` : summary.title;
  return [`*${title}*`, ...summary.lines.map((line) => `* ${line}`)].join('\n');
}
