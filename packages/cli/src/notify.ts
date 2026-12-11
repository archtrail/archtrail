import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { ArchtrailConfig } from './config.js';
import { CONNECTORS, type Connector, deliveries } from './connectors.js';
import { type CliIo, UsageError } from './io.js';
import { loadSource, parseCommandArgs } from './options.js';
import type { ArchitectureReport } from './report.js';
import { reviewContext } from './review.js';
import { parseSavedDiff, type SavedDiff } from './saved-diff.js';

export const WEBHOOK_SCHEMA_URL =
  'https://raw.githubusercontent.com/archtrail/archtrail/main/packages/cli/schema/webhook-event.schema.json';

export const WEBHOOK_EVENTS = [
  'architecture.changed',
  'architecture.merged',
  'report.published',
] as const;
export type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];

export const NOTIFY_HELP = `Usage: archtrail notify <event> [options]

Sends one webhook event, as JSON in a POST request, so any automation tool (n8n,
Zapier, Power Automate, a script) can react to architecture changes.

Events:
  architecture.changed  A pull request changes the model: --from-json <diff.json>
  architecture.merged   Such a pull request was merged: --from-json <diff.json>
  report.published      An audit report was published: --report <report.json>

The URL is --url or ARCHTRAIL_WEBHOOK_URL. With ARCHTRAIL_WEBHOOK_SECRET set (only
from the environment, never a flag), the body is signed with HMAC-SHA256 in the
X-Archtrail-Signature-256 header, as "sha256=<hex>". Failed deliveries are retried
twice. The payload's JSON Schema: ${WEBHOOK_SCHEMA_URL}

--to sends the event to native connectors instead of, or as well as, the webhook:
  slack    a message mentioning the owners concerned (ARCHTRAIL_SLACK_WEBHOOK_URL)
  teams    an Adaptive Card mentioning them (ARCHTRAIL_TEAMS_WEBHOOK_URL)
  jira     on architecture.merged, a comment on each issue the change names
           (ARCHTRAIL_JIRA_TOKEN, ARCHTRAIL_JIRA_EMAIL for Jira Cloud,
           ARCHTRAIL_JIRA_URL or tickets.url in the config file)
  linear   on architecture.merged, the same on Linear (ARCHTRAIL_LINEAR_TOKEN;
           ARCHTRAIL_LINEAR_API_URL for another endpoint)
Owners are mapped to Slack ids and Teams e-mails under connectors in the config file.

Options:
      --url <url>               Where to send the event (env: ARCHTRAIL_WEBHOOK_URL)
      --to <list>               webhook, slack, teams, jira, linear; comma-separated or
                                repeated (default: webhook)
      --from-json <file>        The diff, saved with \`archtrail diff --format json\`
      --report <file>           The report, saved with \`archtrail report --format json\`
      --pull-request <number>   The pull request the diff belongs to
      --pull-request-title <text>
      --pull-request-url <url>
      --release-tag <tag>       The release the report belongs to
      --release-url <url>
      --dry-run                 Print the payload instead of sending it
  -c, --config <file>           Config file, for owners as with \`diff\`
  -h, --help                    Show this help`;

const NOTIFY_OPTIONS = {
  url: { type: 'string' },
  to: { type: 'string', multiple: true },
  'from-json': { type: 'string' },
  report: { type: 'string' },
  'pull-request': { type: 'string' },
  'pull-request-title': { type: 'string' },
  'pull-request-url': { type: 'string' },
  'release-tag': { type: 'string' },
  'release-url': { type: 'string' },
  'dry-run': { type: 'boolean' },
  config: { type: 'string', short: 'c' },
  help: { type: 'boolean', short: 'h' },
} as const;

/** One webhook event, as sent. */
export interface WebhookEvent {
  $schema: string;
  schemaVersion: 1;
  event: WebhookEventName;
  /** Unique per event; also in the X-Archtrail-Delivery header. */
  id: string;
  createdAt: string;
  generator: { name: 'archtrail'; version: string };
  /** `owner/name`, from GITHUB_REPOSITORY. */
  repository: string | null;
  pullRequest?: { number: number; title?: string; url?: string };
  release?: { tag: string; url?: string };
  /** Everyone the change concerns: owners of the changed diagrams and of the others it reaches. */
  owners?: string[];
  diagrams?: {
    id: string;
    title: string;
    path: string;
    status: string;
    owners: string[];
  }[];
  diff?: SavedDiff;
  report?: ArchitectureReport;
}

export async function notifyCommand(
  args: string[],
  io: CliIo,
  version: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, NOTIFY_OPTIONS);
  if (values.help) {
    io.stdout(NOTIFY_HELP);
    return 0;
  }
  const [event, ...rest] = positionals;
  if (event === undefined || !(WEBHOOK_EVENTS as readonly string[]).includes(event)) {
    throw new UsageError(`Name the event: one of ${WEBHOOK_EVENTS.join(', ')}.`);
  }
  if (rest.length > 0) throw new UsageError(`Unexpected argument: ${rest[0]}`);
  const targets = connectorsOf(values.to);
  const url = values.url ?? io.env.ARCHTRAIL_WEBHOOK_URL;
  if (targets.includes('webhook') && !values['dry-run'] && !url) {
    throw new UsageError('Pass --url or set ARCHTRAIL_WEBHOOK_URL.');
  }
  if (url && !/^https?:\/\//.test(url)) throw new UsageError(`Not an http(s) URL: ${url}`);

  const payload = newEvent(event as WebhookEventName, version, io.env.GITHUB_REPOSITORY ?? null);
  const config = (await loadSource(values, [], io)).config;

  const number = values['pull-request'];
  if (number !== undefined) {
    if (!/^[1-9]\d*$/.test(number)) throw new UsageError(`Not a pull request number: ${number}`);
    payload.pullRequest = {
      number: Number(number),
      ...(values['pull-request-title'] !== undefined && { title: values['pull-request-title'] }),
      ...(values['pull-request-url'] !== undefined && { url: values['pull-request-url'] }),
    };
  }

  if (event === 'report.published') {
    if (values.report === undefined) throw new UsageError('report.published needs --report.');
    payload.report = JSON.parse(
      await readFile(resolve(io.cwd, values.report), 'utf8'),
    ) as ArchitectureReport;
    if (values['release-tag'] !== undefined) {
      payload.release = {
        tag: values['release-tag'],
        ...(values['release-url'] !== undefined && { url: values['release-url'] }),
      };
    }
  } else {
    if (values['from-json'] === undefined) throw new UsageError(`${event} needs --from-json.`);
    const diff = parseSavedDiff(
      await readFile(resolve(io.cwd, values['from-json']), 'utf8'),
      values['from-json'],
    );
    const { sourceDir } = await loadSource(values, [], io);
    Object.assign(payload, await concerned(diff, sourceDir, config), { diff });
  }

  const body = JSON.stringify(payload);
  let ok = true;
  for (const target of targets) {
    if (target === 'webhook') {
      if (values['dry-run']) io.stdout(JSON.stringify(payload, null, 2));
      else ok = (await deliver(url as string, payload, body, io, fetchImpl)) && ok;
      continue;
    }
    let requests: ReturnType<typeof deliveries>;
    try {
      requests = deliveries(target, payload, { config, env: io.env });
    } catch (error) {
      io.stderr(`error: ${target}: ${(error as Error).message}`);
      ok = false;
      continue;
    }
    if (requests.length === 0) {
      io.stderr(`${target}: nothing to send for ${payload.event}`);
    }
    for (const request of requests) {
      if (values['dry-run']) {
        // The URL is left out: a chat webhook URL is a secret.
        io.stdout(`${request.label}:\n${JSON.stringify(JSON.parse(request.body), null, 2)}`);
        continue;
      }
      ok =
        (await post(request.label, request.url, request.headers, request.body, io, fetchImpl, {
          ...(request.once && { once: true }),
          ...(request.refused && { refused: request.refused }),
        })) && ok;
    }
  }
  return ok ? 0 : 1;
}

/** The connectors `--to` names, comma-separated or repeated; the webhook when none. */
function connectorsOf(values: readonly string[] | undefined): Connector[] {
  const names = (values ?? ['webhook']).flatMap((value) => value.split(',')).map((v) => v.trim());
  for (const name of names) {
    if (!(CONNECTORS as readonly string[]).includes(name)) {
      throw new UsageError(`Unknown connector "${name}": one of ${CONNECTORS.join(', ')}.`);
    }
  }
  return [...new Set(names)] as Connector[];
}

/** An event with its envelope filled in: id, time, generator and repository. */
export function newEvent(
  event: WebhookEventName,
  version: string,
  repository: string | null,
): WebhookEvent {
  return {
    $schema: WEBHOOK_SCHEMA_URL,
    schemaVersion: 1,
    event,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    generator: { name: 'archtrail', version },
    repository,
  };
}

/** Owners and diagrams a diff concerns, from the diagrams and CODEOWNERS in `sourceDir`. */
export async function concerned(
  diff: Pick<SavedDiff, 'diagrams'>,
  sourceDir: string,
  config: ArchtrailConfig | undefined,
): Promise<Pick<WebhookEvent, 'owners' | 'diagrams'>> {
  const { ownership } = await reviewContext(diff, { sourceDir, config });
  const owners = new Set<string>();
  const diagrams = diff.diagrams.map((d) => {
    const own = ownership.get(d.id);
    for (const owner of own?.owners ?? []) owners.add(owner);
    for (const other of own?.alsoIn ?? []) for (const owner of other.owners) owners.add(owner);
    return { id: d.id, title: d.title, path: d.path, status: d.status, owners: own?.owners ?? [] };
  });
  return { owners: [...owners], diagrams };
}

const ATTEMPTS = 3;

/**
 * POSTs an event, signed when ARCHTRAIL_WEBHOOK_SECRET is set, retrying twice on network
 * and server errors. Never throws.
 * @returns Whether it was delivered.
 */
export async function deliver(
  url: string,
  payload: WebhookEvent,
  body: string,
  io: CliIo,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': `archtrail/${payload.generator.version}`,
    'X-Archtrail-Event': payload.event,
    'X-Archtrail-Delivery': payload.id,
  };
  const secret = io.env.ARCHTRAIL_WEBHOOK_SECRET;
  if (secret) {
    headers['X-Archtrail-Signature-256'] =
      `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  }
  return post(payload.event, url, headers, body, io, fetchImpl, {
    sentAs: `${payload.event} (${payload.id})`,
  });
}

export interface PostOptions {
  /** What is sent, in the message that says it was sent; the label by default. */
  sentAs?: string;
  /** Not sent again after a timeout or a dropped connection: it may have arrived. */
  once?: boolean;
  /** Why a successful HTTP response still did not deliver it, if it did not. */
  refused?: (response: string) => string | undefined;
}

/** The longest wait a `Retry-After` header gets. */
const MAX_RETRY_AFTER_MS = 30_000;

/**
 * POSTs a body, retrying twice on network and server errors. Never throws.
 * @param label - What is sent, for messages: `architecture.merged`, `Jira PAY-12`.
 * @returns Whether it was delivered.
 */
export async function post(
  label: string,
  url: string,
  headers: Record<string, string>,
  body: string,
  io: CliIo,
  fetchImpl: typeof fetch,
  options: PostOptions = {},
): Promise<boolean> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    let problem: string;
    let wait = 500 * 4 ** (attempt - 1);
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) {
        const refusal = options.refused?.(await response.text());
        if (refusal === undefined) {
          io.stderr(`Sent ${options.sentAs ?? label}: HTTP ${response.status}`);
          return true;
        }
        problem = refusal;
        attempt = ATTEMPTS;
      } else {
        problem = `HTTP ${response.status}`;
        // A client error will not go away on its own.
        if (response.status < 500 && response.status !== 429) attempt = ATTEMPTS;
        wait = Math.max(wait, retryAfter(response.headers.get('retry-after')) ?? 0);
      }
    } catch (error) {
      problem = errorText(error);
      if (options.once) attempt = ATTEMPTS;
    }
    if (attempt < ATTEMPTS) {
      io.stderr(`warning: ${label} not delivered (${problem}), retrying`);
      await new Promise((done) => setTimeout(done, wait));
    } else {
      io.stderr(`error: ${label} not delivered: ${problem}`);
    }
  }
  return false;
}

/** Milliseconds a `Retry-After` header asks to wait, in seconds or as a date, capped. */
export function retryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isNaN(ms) ? undefined : Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}

/** An error's message, with what caused it: fetch only says "fetch failed". */
function errorText(error: unknown): string {
  const message = (error as Error).message;
  const cause = (error as { cause?: { code?: string; message?: string } }).cause;
  const detail = cause?.code ?? cause?.message;
  return detail && !message.includes(detail) ? `${message}: ${detail}` : message;
}
