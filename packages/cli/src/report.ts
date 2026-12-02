import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  type Commit,
  type DiagramDiff,
  type DiscoveredProject,
  diffArchitecture,
  discoverProject,
  discoverProjectAtRevision,
  EMPTY_IDENTITY,
  findTicketKeys,
  isEmptyModelDiff,
  listCommits,
  readDecisions,
  ticketUrl,
} from '@archtrail/core';
import type { ArchtrailConfig } from './config.js';
import { type GitHubApi, gitHubApi } from './github-api.js';
import { type CliIo, UsageError } from './io.js';
import { code, mdText, mention, plural } from './markdown-text.js';
import { findDecisionsDir, loadSource, parseCommandArgs } from './options.js';
import { splitOwners } from './review.js';

export const REPORT_HELP = `Usage: archtrail report [<from>..<to>] [dir] [options]

An audit trail of the architecture: for each diagram in <dir> (default from the config
file, else docs/architecture), every change to its model, with its commit, author and
date, the pull request it came in, who approved it, the tickets it names and the
decisions linked to the diagram. Evidence for ISO 27001, SOC 2, DORA or NIS2 audits.

  archtrail report                 the whole history of HEAD
  archtrail report v1.0..v2.0      what v2.0 changed since v1.0, e.g. for a release
  archtrail report v1.0..          since v1.0, up to HEAD

Only the commits of the branch itself count (git log --first-parent): a merged pull
request is one change, its merge commit. Needs the full history (in GitHub Actions,
actions/checkout with fetch-depth: 0).

With GITHUB_TOKEN and GITHUB_REPOSITORY set, as in GitHub Actions, pull requests and
their approvals are read from the GitHub API (the token needs pull-requests: read).
Otherwise pull request numbers come from merge commit messages ("Merge pull request #12"
or "Title (#12)"), without approvals.

Options:
  -f, --format <name>  markdown (default) or json
      --json           Same as --format json
  -o, --out <file>     Write the report to <file> instead of standard output
      --repo <owner/name>
                       GitHub repository, instead of GITHUB_REPOSITORY
      --no-github      Do not call the GitHub API
      --decisions <dir>
                       Architecture Decision Records (default as for build)
  -c, --config <file>  Config file (default: archtrail.config.yml, .yaml or .json in the
                       current directory, if present)
  -h, --help           Show this help`;

const REPORT_OPTIONS = {
  format: { type: 'string', short: 'f' },
  json: { type: 'boolean' },
  out: { type: 'string', short: 'o' },
  repo: { type: 'string' },
  github: { type: 'boolean' },
  decisions: { type: 'string' },
  config: { type: 'string', short: 'c' },
  help: { type: 'boolean', short: 'h' },
} as const;

/** The report, as `--format json` writes it. */
export interface ArchitectureReport {
  /** The range as written, or `null` for the whole history. */
  range: string | null;
  /** The commit the report ends at. */
  head: string;
  generatedAt: string;
  /** `owner/name`, when the GitHub API was used. */
  repository: string | null;
  /** Commits that changed the diagrams directory. */
  commits: number;
  diagrams: ReportDiagram[];
}

export interface ReportDiagram {
  id: string;
  title: string;
  path: string;
  /** Owners now: `owner` metadata, else CODEOWNERS. Empty for a removed diagram. */
  owners: string[];
  /** `false` when the diagram no longer exists at the end of the range. */
  exists: boolean;
  decisions: { id: string; title: string; status?: string }[];
  /** Newest first. */
  changes: ReportChange[];
}

export interface ReportChange {
  commit: string;
  date: string;
  author: string;
  /** First line of the commit message. */
  subject: string;
  status: DiagramDiff['status'];
  summary: string;
  pullRequest?: {
    number: number;
    title?: string;
    url?: string;
    author?: string;
    mergedBy?: string;
    /** Users whose last review approved it. Absent when it could not be read. */
    approvers?: string[];
  };
  tickets: { key: string; url: string }[];
}

export async function reportCommand(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, REPORT_OPTIONS);
  if (values.help) {
    io.stdout(REPORT_HELP);
    return 0;
  }
  const format = values.format ?? (values.json ? 'json' : 'markdown');
  if (format !== 'markdown' && format !== 'json') {
    throw new UsageError(`Unknown format "${format}". Use markdown or json.`);
  }
  if (values.json && format !== 'json') {
    throw new UsageError(`--json and --format ${format} contradict each other.`);
  }

  const [first, ...rest] = positionals;
  const isRange = first?.includes('..');
  const { config, sourceDir } = await loadSource(values, isRange ? rest : positionals, io);
  const { base, head } = parseReportRange(isRange ? first : undefined);
  const github = values.github === false ? undefined : gitHubApi(io, values.repo);

  const report = await buildReport({
    sourceDir,
    config,
    base,
    head,
    range: isRange ? (first ?? null) : null,
    github,
    io,
    decisionsDir: await findDecisionsDir(values, config, io),
  });

  const output =
    format === 'json' ? JSON.stringify(report, null, 2) : reportMarkdown(report, config);
  if (values.out === undefined) io.stdout(output);
  else {
    const file = resolve(io.cwd, values.out);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `${output}\n`);
    io.stderr(`Wrote ${file}`);
  }
  return 0;
}

function parseReportRange(spec: string | undefined): { base?: string; head: string } {
  if (spec === undefined) return { head: 'HEAD' };
  if (spec.includes('...')) {
    throw new UsageError('A report covers a range of history: use <from>..<to>, not "...".');
  }
  const [from = '', to = ''] = spec.split('..');
  return { ...(from !== '' && { base: from }), head: to || 'HEAD' };
}

async function buildReport(options: {
  sourceDir: string;
  config: ArchtrailConfig | undefined;
  base?: string | undefined;
  head: string;
  range: string | null;
  github: GitHubApi | undefined;
  decisionsDir: string | undefined;
  io: CliIo;
}): Promise<ArchitectureReport> {
  const { sourceDir, config, github, io } = options;
  const discover = { ...(config?.ignore && { ignore: config.ignore }) };
  const commits = await listCommits(sourceDir, options.base, options.head, {
    paths: ['.'],
    firstParent: true,
  });
  const headCommit = commits[0]?.sha ?? options.head;

  const projects = new Map<string, Promise<DiscoveredProject>>();
  const projectAt = (sha: string | undefined): Promise<DiscoveredProject> => {
    if (sha === undefined) return Promise.resolve(EMPTY_PROJECT);
    let project = projects.get(sha);
    if (!project) {
      project = discoverProjectAtRevision(sourceDir, sha, discover);
      projects.set(sha, project);
    }
    return project;
  };

  const pulls = new PullRequests(github, io);
  /** Messages of the commits a merge commit brought in: the pull request's own. */
  const mergedMessages = async (commit: Commit): Promise<string[]> => {
    if (commit.parents.length < 2 || commit.parents[0] === undefined) return [];
    try {
      const merged = await listCommits(sourceDir, commit.parents[0], commit.sha);
      return merged.map((c) => c.message);
    } catch {
      return [];
    }
  };
  const diagrams = new Map<string, ReportDiagram>();
  // Oldest first, so the title of a diagram is its latest one.
  for (const commit of [...commits].reverse()) {
    const [before, after] = await Promise.all([
      projectAt(commit.parents[0]),
      projectAt(commit.sha),
    ]);
    const diff = diffArchitecture(before.diagrams, after.diagrams, { identity: after.identity });
    if (diff.diagrams.length === 0) continue;

    const pullRequest = await pulls.of(commit);
    const tickets = config?.tickets
      ? findTicketKeys(
          [commit.message, pullRequest?.title ?? '', ...(await mergedMessages(commit))],
          {
            ...(config.tickets.projects && { projects: config.tickets.projects }),
          },
        ).map((key) => ({ key, url: ticketUrl(config.tickets?.url ?? '', key) }))
      : [];
    for (const change of diff.diagrams) {
      let entry = diagrams.get(change.id);
      if (!entry) {
        entry = {
          id: change.id,
          title: change.title,
          path: change.path,
          owners: [],
          exists: false,
          decisions: [],
          changes: [],
        };
        diagrams.set(change.id, entry);
      }
      entry.title = change.title;
      entry.path = change.path;
      entry.changes.unshift({
        commit: commit.sha,
        date: commit.date,
        author: commit.author,
        subject: commit.message.split('\n')[0] ?? '',
        status: change.status,
        summary: changeSummary(change),
        ...(pullRequest && { pullRequest }),
        tickets,
      });
    }
  }

  // Owners and decisions as they are now: the working tree, when it is at the end of the range.
  let current: DiscoveredProject | undefined;
  try {
    current =
      options.head === 'HEAD'
        ? await discoverProject(sourceDir, discover)
        : await projectAt(headCommit);
  } catch {
    current = undefined;
  }
  const byId = new Map((current?.diagrams ?? []).map((d) => [d.id, d]));
  const decisions =
    options.decisionsDir && current
      ? (await readDecisions(options.decisionsDir, { sourceDir, diagrams: current.diagrams }))
          .decisions
      : [];
  for (const entry of diagrams.values()) {
    const diagram = byId.get(entry.id);
    entry.exists = diagram !== undefined;
    entry.owners = diagram?.metadata?.owner ? splitOwners(diagram.metadata.owner) : [];
    entry.decisions = decisions
      .filter((decision) => decision.diagrams.includes(entry.id))
      .map((decision) => ({
        id: decision.id,
        title: decision.title,
        ...(decision.status !== undefined && { status: decision.status }),
      }));
  }

  return {
    range: options.range,
    head: headCommit,
    generatedAt: new Date().toISOString(),
    repository: github?.repository ?? null,
    commits: commits.length,
    diagrams: [...diagrams.values()].sort((a, b) =>
      a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
    ),
  };
}

const EMPTY_PROJECT: DiscoveredProject = { diagrams: [], issues: [], identity: EMPTY_IDENTITY };

function changeSummary(change: DiagramDiff): string {
  const model = change.model;
  if (!model) return `${change.status}, no model`;
  if (change.status === 'added') {
    return `added: ${plural(model.elements.added.length, 'element')}, ${plural(model.relations.added.length, 'relation')}`;
  }
  if (change.status === 'removed') {
    return `removed: ${plural(model.elements.removed.length, 'element')}, ${plural(model.relations.removed.length, 'relation')}`;
  }
  if (isEmptyModelDiff(model)) return 'layout, style or comments only';
  const parts = [
    ['+', model.elements.added.length, 'element'],
    ['−', model.elements.removed.length, 'element'],
    ['~', model.elements.changed.length, 'element'],
    ['+', model.relations.added.length, 'relation'],
    ['−', model.relations.removed.length, 'relation'],
    ['~', model.relations.changed.length, 'relation'],
  ] as const;
  return parts
    .filter(([, n]) => n > 0)
    .map(([sign, n, word]) => `${sign}${plural(n, word)}`)
    .join(', ');
}

/** Pull requests of commits, from the GitHub API when there is one, else from messages. */
class PullRequests {
  private readonly cache = new Map<number, Promise<ReportChange['pullRequest']>>();
  private warned = false;

  constructor(
    private readonly github: GitHubApi | undefined,
    private readonly io: CliIo,
  ) {}

  async of(commit: Commit): Promise<ReportChange['pullRequest'] | undefined> {
    let number = numberFromMessage(commit.message);
    if (this.github) {
      try {
        const pulls = await this.github.get<{ number: number; merged_at: string | null }[]>(
          `/commits/${commit.sha}/pulls`,
        );
        number = (pulls.find((p) => p.merged_at) ?? pulls[0])?.number ?? number;
      } catch (error) {
        this.warn(error);
      }
    }
    if (number === undefined) return undefined;
    let pull = this.cache.get(number);
    if (!pull) {
      pull = this.details(number);
      this.cache.set(number, pull);
    }
    return pull;
  }

  private async details(number: number): Promise<ReportChange['pullRequest']> {
    if (!this.github) return { number };
    try {
      const [pull, reviews] = await Promise.all([
        this.github.get<{
          title: string;
          html_url: string;
          user: { login: string } | null;
          merged_by: { login: string } | null;
        }>(`/pulls/${number}`),
        this.github.get<{ user: { login: string } | null; state: string }[]>(
          `/pulls/${number}/reviews?per_page=100`,
        ),
      ]);
      // A user's last approving or blocking review counts; comments do not change it.
      const last = new Map<string, string>();
      for (const review of reviews) {
        if (review.user && review.state !== 'COMMENTED' && review.state !== 'PENDING') {
          last.set(review.user.login, review.state);
        }
      }
      return {
        number,
        title: pull.title,
        url: pull.html_url,
        ...(pull.user && { author: pull.user.login }),
        ...(pull.merged_by && { mergedBy: pull.merged_by.login }),
        approvers: [...last]
          .filter(([, state]) => state === 'APPROVED')
          .map(([login]) => login)
          .sort(),
      };
    } catch (error) {
      this.warn(error);
      return { number };
    }
  }

  private warn(error: unknown): void {
    if (this.warned) return;
    this.warned = true;
    this.io.stderr(
      `warning: pull requests could not be read from GitHub, the report has no approvals: ${(error as Error).message}`,
    );
  }
}

/** `Merge pull request #12 from …` (merge commit) or `Title (#12)` (squash merge). */
function numberFromMessage(message: string): number | undefined {
  const subject = message.split('\n')[0] ?? '';
  const match = /^Merge pull request #(\d+) /.exec(subject) ?? /\(#(\d+)\)\s*$/.exec(subject);
  return match ? Number(match[1]) : undefined;
}

// ------------------------------------------------------------------------ markdown

function reportMarkdown(report: ArchitectureReport, config: ArchtrailConfig | undefined): string {
  const changes = report.diagrams.reduce((n, d) => n + d.changes.length, 0);
  const scope = report.range === null ? 'the whole history' : `\`${code(report.range)}\``;
  const lines = [
    '# Architecture report',
    '',
    `${plural(changes, 'change')} to ${plural(report.diagrams.length, 'diagram')} in ${scope}, up to commit \`${report.head.slice(0, 12)}\`. Generated ${report.generatedAt.slice(0, 10)} by [archtrail](https://github.com/archtrail/archtrail).`,
  ];
  if (report.repository === null) {
    lines.push(
      '',
      '_Approvals were not read: run with `GITHUB_TOKEN` and `GITHUB_REPOSITORY` set, as in GitHub Actions._',
    );
  }
  const hasTickets = config?.tickets !== undefined;
  for (const diagram of report.diagrams) {
    lines.push('', `## ${mdText(diagram.title)}`, '');
    const facts = [`\`${code(diagram.path)}\``];
    if (!diagram.exists) facts.push('removed');
    if (diagram.owners.length > 0) facts.push(`owners: ${diagram.owners.map(mention).join(' ')}`);
    lines.push(facts.join(' · '));
    if (diagram.decisions.length > 0) {
      const decisions = diagram.decisions.map(
        (d) => `${mdText(d.title)}${d.status ? ` (${mdText(d.status)})` : ''}`,
      );
      lines.push('', `Decisions: ${decisions.join('; ')}`);
    }
    lines.push(
      '',
      `| Date | Change | Commit | Author | Pull request | Approved by${hasTickets ? ' | Tickets' : ''} |`,
      `| --- | --- | --- | --- | --- | ---${hasTickets ? ' | ---' : ''} |`,
    );
    for (const change of diagram.changes) {
      const pr = change.pullRequest;
      const pull = !pr
        ? '—'
        : pr.url
          ? `[#${pr.number}](${pr.url})${pr.title ? ` ${mdText(pr.title)}` : ''}`
          : `#${pr.number}`;
      const approvers =
        pr?.approvers === undefined
          ? '—'
          : pr.approvers.length === 0
            ? 'none'
            : pr.approvers.map((login) => mdText(login)).join(', ');
      const cells = [
        change.date.slice(0, 10),
        mdText(change.summary),
        `\`${change.commit.slice(0, 7)}\` ${mdText(change.subject)}`,
        mdText(change.author),
        pull,
        approvers,
      ];
      if (hasTickets) {
        cells.push(change.tickets.map((t) => `[${t.key}](${t.url})`).join(', ') || '—');
      }
      lines.push(`| ${cells.join(' | ')} |`);
    }
  }
  if (report.diagrams.length === 0) lines.push('', 'No diagram changed.');
  return lines.join('\n');
}
