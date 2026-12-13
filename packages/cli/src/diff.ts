import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  type ArchitectureDiff,
  agentsOf,
  type DiagramDiff,
  type DiffElement,
  type DiffRelation,
  type DiscoveredProject,
  diffArchitecture,
  discoverProject,
  discoverProjectAtRevision,
  type FieldChange,
  findTicketKeys,
  isEmptyModelDiff,
  listCommits,
  type ModelDiff,
  mergeBase,
} from '@archtrail/core';
import { type DiagramImages, writeDiffImages } from './diff-images.js';
import { writeJobSummary } from './github.js';
import { type CliIo, UsageError } from './io.js';
import { code, mdText, mention, plural } from './markdown-text.js';
import {
  createRenderers,
  DEFAULT_SOURCE_DIR,
  loadSource,
  parseCommandArgs,
  SOURCE_OPTIONS,
} from './options.js';
import { type DiagramOwnership, type ReviewContext, reviewContext } from './review.js';
import { parseSavedDiff } from './saved-diff.js';
import { checkStrict, type StrictViolation } from './strict.js';

export const DIFF_HELP = `Usage: archtrail diff <base>[..<head>] [dir] [options]

Compares the architecture of two versions of the diagrams in <dir> (default:
${DEFAULT_SOURCE_DIR}): which diagrams were added, removed or modified, and in each,
which elements and relations were added, removed or changed.

  archtrail diff main               main against the working tree
  archtrail diff v1.0..v2.0         two tags, branches or commits
  archtrail diff origin/main...HEAD what HEAD changed since it branched off origin/main,
                                    like a pull request

Element names are matched with the synonyms in the newer version's architecture.yml
files. Diagrams are matched by path: a renamed file is one removed and one added.
Reading revisions needs git, and in CI the base commit (actions/checkout with
fetch-depth: 0).

Options:
  -f, --format <name>  Output format (default: text):
                         text      one line per change, then a summary
                         json      the whole diff as JSON
                         markdown  for a pull request comment or a job summary
      --json           Same as --format json
      --images <dir>   Also write before and after images of each changed diagram,
                       <id>.before.svg and <id>.after.svg: what did not change fades,
                       added elements are framed NEW, changed ones CHANGED, removed
                       ones REMOVED (on the before image). Needs a renderer:
      --plantuml-jar <path>, --plantuml-server <url>, --kroki <url>,
      --allow-public-server, --cache-dir <dir>, --no-cache
                       as for \`archtrail build\` (see its help)
      --images-url <url>
                       With --format markdown: show the before and after images,
                       published at <url>
      --from-json <file>
                       Print a diff saved with --format json again, in any format,
                       without git; the file is checked field by field
      --ticket-text <text>
                       More text to find issue keys (PAY-123) in, such as the pull request
                       title; with tickets.url in the config file, Markdown links them
      --strict         Exit with 1 when code marked by the strict rules of the config file
                       changed without its diagrams
  -c, --config <file>  Config file (default: archtrail.config.yml, .yaml or .json in the
                       current directory, if present)
  -h, --help           Show this help

Markdown names the owners of each changed diagram (owner metadata, else CODEOWNERS)
and the other diagrams that show a changed element.

In GitHub Actions (GITHUB_STEP_SUMMARY set), the Markdown is also added to the job
summary, whatever the format.`;

const { decisions: _decisions, ...RENDER_OPTIONS } = SOURCE_OPTIONS;

const DIFF_OPTIONS = {
  ...RENDER_OPTIONS,
  format: { type: 'string', short: 'f' },
  json: { type: 'boolean' },
  images: { type: 'string' },
  'images-url': { type: 'string' },
  'from-json': { type: 'string' },
  'ticket-text': { type: 'string', multiple: true },
  strict: { type: 'boolean' },
} as const;

const FORMATS = ['text', 'json', 'markdown'] as const;
type Format = (typeof FORMATS)[number];

/** The two sides of a comparison: a revision, or the working tree when `head` is absent. */
interface Range {
  /** As the user wrote it. */
  spec: string;
  base: string;
  head?: string;
}

export async function diffCommand(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, DIFF_OPTIONS);
  if (values.help) {
    io.stdout(DIFF_HELP);
    return 0;
  }
  const format = outputFormat(values);
  const imagesUrl = values['images-url']?.replace(/\/+$/, '');
  if (values['from-json'] !== undefined) {
    if (positionals.length > 0 || values.images !== undefined) {
      throw new UsageError('--from-json reads a saved diff: pass no range, dir or --images.');
    }
    const saved = parseSavedDiff(
      await readFile(resolve(io.cwd, values['from-json']), 'utf8'),
      values['from-json'],
    );
    const headName = saved.head ?? 'the working tree';
    if (format === 'json') io.stdout(JSON.stringify(saved, null, 2));
    else if (format === 'text') io.stdout(text(saved, saved.range, headName, saved.strict));
    else {
      // Owners and ticket links come from the files here (the default branch, when the
      // Action comments), and from the config file here, never from the saved diff.
      const { config, sourceDir } = await loadSource(values, [], io);
      const context = await reviewContext(saved, {
        sourceDir,
        config,
        ...(saved.tickets && { tickets: saved.tickets }),
        ...(values['ticket-text'] && { ticketText: values['ticket-text'] }),
      });
      io.stdout(markdown(saved, saved.range, headName, imagesUrl, context));
    }
    return saved.strict && saved.strict.length > 0 ? 1 : 0;
  }
  const [spec, ...dirs] = positionals;
  if (spec === undefined) {
    throw new UsageError('Name the version to compare against, e.g. `archtrail diff main`.');
  }

  const { config, sourceDir } = await loadSource(values, dirs, io);
  const options = { ...(config?.ignore && { ignore: config.ignore }) };
  const range = await parseRange(spec, sourceDir);

  const read = (revision: string | undefined): Promise<DiscoveredProject> =>
    revision === undefined
      ? discoverProject(sourceDir, options)
      : discoverProjectAtRevision(sourceDir, revision, options);
  const [base, head] = await Promise.all([read(range.base), read(range.head)]);
  const diff = diffArchitecture(base.diagrams, head.diagrams, { identity: head.identity });

  let images = new Map<string, DiagramImages>();
  if (values.images !== undefined) {
    const dir = resolve(io.cwd, values.images);
    const { plantuml, mermaid, d2 } = createRenderers(values, config, io);
    try {
      images = await writeDiffImages(
        diff,
        {
          dir,
          base: base.diagrams,
          head: head.diagrams,
          identity: head.identity,
          plantuml,
          mermaid,
          d2,
          ...(config?.theme?.color && { accent: config.theme.color }),
        },
        io,
      );
    } finally {
      await mermaid?.close?.();
    }
    const count = [...images.values()].reduce(
      (n, i) => n + (i.before ? 1 : 0) + (i.after ? 1 : 0),
      0,
    );
    if (count > 0) io.stderr(`Wrote ${count} image${count === 1 ? '' : 's'} to ${dir}`);
  }

  const headName = range.head ?? 'the working tree';
  let strict: StrictViolation[] | undefined;
  if (values.strict) {
    if (!config?.strict?.length) {
      io.stderr('warning: --strict, but the config file has no strict rules: nothing to check.');
    }
    strict = await checkStrict(config?.strict ?? [], diff.diagrams, {
      dir: sourceDir,
      base: range.base,
      head: range.head,
    });
  }
  const tickets = await ticketKeys(sourceDir, range, io);
  await markAgents(diff.diagrams, sourceDir, range, config?.agents ?? [], io);
  const context = await reviewContext(diff, {
    sourceDir,
    config,
    tickets,
    ...(values['ticket-text'] && { ticketText: values['ticket-text'] }),
  });
  if (format === 'json') {
    const diagrams = diff.diagrams.map((d) => {
      const files = images.get(d.id);
      return files ? { ...d, images: files } : d;
    });
    io.stdout(
      JSON.stringify(
        {
          range: range.spec,
          base: range.base,
          head: range.head ?? null,
          ...diff,
          diagrams,
          tickets,
          ...(strict && { strict }),
        },
        null,
        2,
      ),
    );
  } else if (format === 'markdown') {
    io.stdout(
      markdown(
        { ...withImages(diff, images), ...(strict && { strict }) },
        range.spec,
        headName,
        imagesUrl,
        context,
      ),
    );
  } else {
    io.stdout(text(diff, range.spec, headName, strict));
  }
  await writeJobSummary(
    markdown({ ...diff, ...(strict && { strict }) }, range.spec, headName, undefined, context),
    io,
  );
  return strict && strict.length > 0 ? 1 : 0;
}

/**
 * Marks each diagram whose file a commit of the range made or co-authored by an AI coding
 * agent changed, so reviewers know where to look. Uncommitted changes have no author.
 */
async function markAgents(
  diagrams: DiagramDiff[],
  sourceDir: string,
  range: Range,
  extra: readonly string[],
  io: CliIo,
): Promise<void> {
  const byFile = new Map<string, string[]>();
  try {
    for (const path of new Set(diagrams.map((d) => d.path))) {
      const commits = await listCommits(sourceDir, range.base, range.head ?? 'HEAD', {
        paths: [path],
      });
      const agents = [...new Set(commits.flatMap((commit) => agentsOf(commit, extra)))];
      if (agents.length > 0) byFile.set(path, agents);
    }
  } catch (error) {
    io.stderr(`warning: could not read who changed the diagrams: ${(error as Error).message}`);
    return;
  }
  for (const diagram of diagrams) {
    const agents = byFile.get(diagram.path);
    if (agents) diagram.agents = agents;
  }
}

/**
 * Issue keys in the messages of the commits the range adds, in any project: the config
 * file that links them may be another one (the default branch's, in the Action).
 */
async function ticketKeys(sourceDir: string, range: Range, io: CliIo): Promise<string[]> {
  try {
    const commits = await listCommits(sourceDir, range.base, range.head ?? 'HEAD');
    return findTicketKeys(commits.map((commit) => commit.message));
  } catch (error) {
    io.stderr(`warning: could not read the commit messages: ${(error as Error).message}`);
    return [];
  }
}

/**
 * `A..B` compares A with B; `A...B` compares where B branched off A with B, like a pull
 * request; `A` alone compares A with the working tree. An empty side of `..` or `...`
 * means HEAD, as in git.
 */
async function parseRange(spec: string, dir: string): Promise<Range> {
  const threeDots = spec.indexOf('...');
  if (threeDots >= 0) {
    const from = spec.slice(0, threeDots) || 'HEAD';
    const head = spec.slice(threeDots + 3) || 'HEAD';
    return { spec, base: await mergeBase(dir, from, head), head };
  }
  const twoDots = spec.indexOf('..');
  if (twoDots >= 0) {
    return {
      spec,
      base: spec.slice(0, twoDots) || 'HEAD',
      head: spec.slice(twoDots + 2) || 'HEAD',
    };
  }
  return { spec, base: spec };
}

function outputFormat(values: { format?: string | undefined; json?: boolean | undefined }): Format {
  if (values.json && values.format !== undefined && values.format !== 'json') {
    throw new UsageError(`--json and --format ${values.format} contradict each other.`);
  }
  const format = values.format ?? (values.json ? 'json' : 'text');
  if (!(FORMATS as readonly string[]).includes(format)) {
    throw new UsageError(`Unknown format "${format}". Use one of: ${FORMATS.join(', ')}.`);
  }
  return format as Format;
}

// ---------------------------------------------------------------------------- text

const MARK = { added: '+', removed: '-', modified: '~' } as const;

function text(
  diff: ArchitectureDiff,
  spec: string,
  headName: string,
  strict?: readonly StrictViolation[],
): string {
  const failures = (strict ?? []).map(
    (v) =>
      `✗ strict: ${v.files.join(', ')} changed, but ${v.diagrams.length > 0 ? `no diagram in ${v.diagrams.join(', ')}` : 'no diagram'} did`,
  );
  if (diff.diagrams.length === 0) {
    return [`No architecture changes between ${spec} and ${headName}.`, ...failures].join('\n');
  }

  const lines: string[] = [];
  for (const diagram of diff.diagrams) {
    const renamed = diagram.previousTitle === undefined ? '' : ` (was "${diagram.previousTitle}")`;
    const agent = diagram.agents?.length ? `  (AI agent: ${diagram.agents.join(', ')})` : '';
    const head = `${MARK[diagram.status]} ${diagram.title}${renamed}  ${diagram.path}${agent}`;
    const model = diagram.model;
    if (!model) {
      lines.push(`${head}: no model (${diagram.unsupported ?? 'unsupported'})`);
    } else if (diagram.status !== 'modified') {
      lines.push(`${head}: ${modelSize(diagram)}`);
    } else if (isEmptyModelDiff(model)) {
      lines.push(`${head}: no model changes`);
    } else {
      lines.push(head, ...modelLines(model).map((line) => `    ${line}`));
    }
  }
  return [...lines, '', summary(diff), ...failures].join('\n');
}

function modelLines(model: ModelDiff): string[] {
  return [
    ...model.elements.added.map((e) => `+ ${elementText(e)}`),
    ...model.elements.removed.map((e) => `- ${elementText(e)}`),
    ...model.elements.changed.map(
      (c) => `~ ${c.element.label}: ${c.changes.map(changeText).join(', ')}`,
    ),
    ...model.relations.added.map((r) => `+ ${relationText(r)}`),
    ...model.relations.removed.map((r) => `- ${relationText(r)}`),
    ...model.relations.changed.map(
      (c) =>
        `~ ${c.relation.fromLabel} → ${c.relation.toLabel}: ${c.changes.map(changeText).join(', ')}`,
    ),
  ];
}

function elementText(element: DiffElement): string {
  return element.kind === 'element' ? element.label : `${element.label} (${element.kind})`;
}

function relationText(relation: DiffRelation): string {
  const label = relation.label === undefined ? '' : `: "${relation.label}"`;
  return `${relation.fromLabel} → ${relation.toLabel}${label}`;
}

function changeText(change: FieldChange): string {
  const show = (value: string | undefined) => (value === undefined ? '(none)' : `"${value}"`);
  return `${change.field} ${show(change.before)} → ${show(change.after)}`;
}

/** Elements and relations of an added or removed diagram. */
function modelSize(diagram: DiagramDiff): string {
  const model = diagram.model as ModelDiff;
  const side = diagram.status === 'added' ? 'added' : 'removed';
  return `${plural(model.elements[side].length, 'element')}, ${plural(model.relations[side].length, 'relation')}`;
}

function summary(diff: ArchitectureDiff): string {
  const count = (status: DiagramDiff['status']) =>
    diff.diagrams.filter((diagram) => diagram.status === status).length;
  const diagrams = `${plural(diff.diagrams.length, 'diagram')} changed (${count('added')} added, ${count('removed')} removed, ${count('modified')} modified)`;
  const elements = `elements: ${diff.elements.added.length} new, ${diff.elements.removed.length} gone`;
  const relations = `relations: ${diff.relations.added.length} new, ${diff.relations.removed.length} gone`;
  return `${diagrams}; across the project, ${elements}, ${relations}.`;
}

// ------------------------------------------------------------------------ markdown

/** Changes listed per diagram in Markdown; the rest are counted. Comments are limited too. */
const MARKDOWN_CHANGE_LIMIT = 30;

/** A diagram diff with the images written for it, if any. */
type DiagramWithImages = DiagramDiff & { images?: DiagramImages };
type DiffWithImages = Omit<ArchitectureDiff, 'diagrams'> & {
  diagrams: DiagramWithImages[];
  strict?: StrictViolation[];
};

function withImages(diff: ArchitectureDiff, images: Map<string, DiagramImages>): DiffWithImages {
  return {
    ...diff,
    diagrams: diff.diagrams.map((d) => {
      const files = images.get(d.id);
      return files ? { ...d, images: files } : d;
    }),
  };
}

/**
 * The diff as Markdown, for a pull request comment or a job summary.
 *
 * @param imagesUrl - Where the images are published: a base URL, or the URL of each file.
 */
export function diffMarkdown(
  diff: DiffWithImages,
  spec: string,
  headName: string,
  imagesUrl?: ImagesUrl,
  context?: ReviewContext,
): string {
  return markdown(diff, spec, headName, imagesUrl, context);
}

/** A base URL the image files are under, or the URL of each file (undefined: not published). */
export type ImagesUrl = string | ((file: string) => string | undefined);

function markdown(
  diff: DiffWithImages,
  spec: string,
  headName: string,
  imagesUrl?: ImagesUrl,
  context?: ReviewContext,
): string {
  const title = '### archtrail diff';
  const range = `\`${code(spec)}\``;
  const tickets = context?.tickets.length
    ? `Tickets: ${context.tickets.map((t) => `[${t.key}](${t.url})`).join(', ')}`
    : '';
  const strict = strictMarkdown(diff.strict);
  if (diff.diagrams.length === 0) {
    return [
      title,
      `No architecture changes between ${range} and ${mdText(headName)}.`,
      strict,
      tickets,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  const sections = diff.diagrams.map((diagram) => {
    const renamed =
      diagram.previousTitle === undefined ? '' : ` (was "${mdText(diagram.previousTitle)}")`;
    const agent = diagram.agents?.length
      ? ` · changed by an AI agent (${diagram.agents.map(mdText).join(', ')})`
      : '';
    const head = `**${mdText(diagram.title)}**${renamed} · \`${code(diagram.path)}\` · ${diagram.status}${agent}`;
    const owners = ownershipLines(context?.ownership.get(diagram.id));
    return [head, owners, diagramBody(diagram), imageTable(diagram, imagesUrl)]
      .filter(Boolean)
      .join('\n\n');
  });

  return [
    title,
    `Comparing ${range} with ${mdText(headName)}.`,
    strict,
    agentNote(diff.diagrams),
    tickets,
    ...sections,
    summary(diff),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A note that AI agents changed some diagrams, so reviewers check them against the code. */
function agentNote(diagrams: readonly DiagramDiff[]): string {
  const changed = diagrams.filter((d) => d.agents?.length);
  if (changed.length === 0) return '';
  const agents = [...new Set(changed.flatMap((d) => d.agents ?? []))];
  const which =
    changed.length === diagrams.length
      ? `${changed.length === 1 ? 'The diagram' : `All ${changed.length} diagrams`}`
      : `${changed.length} of ${diagrams.length} diagrams`;
  return [
    '> [!NOTE]',
    `> ${which} changed by an AI coding agent (${agents.map(mdText).join(', ')}). Check that ${changed.length === 1 ? 'it matches' : 'they match'} what the code now does.`,
  ].join('\n');
}

/** What strict mode found, as a warning block; empty when it found nothing. */
function strictMarkdown(violations: readonly StrictViolation[] | undefined): string {
  if (!violations?.length) return '';
  const items = violations.map((v) => {
    const files = v.files.slice(0, 5).map((file) => `\`${code(file)}\``);
    if (v.files.length > 5) files.push(`and ${v.files.length - 5} more`);
    const where =
      v.diagrams.length > 0
        ? `no diagram in ${v.diagrams.map((p) => `\`${code(p)}\``).join(', ')}`
        : 'no diagram';
    return `- ${files.join(', ')} changed, but ${where} did`;
  });
  return [
    '> [!WARNING]',
    '> **Strict mode:** code that the architecture describes changed without its diagrams. Update them, or explain in the pull request why they still hold.',
    '',
    ...items,
  ].join('\n');
}

/** `Owners: @acme/payments` and the other diagrams the change reaches, one per line. */
function ownershipLines(ownership: DiagramOwnership | undefined): string {
  if (!ownership) return '';
  const lines: string[] = [];
  if (ownership.owners.length > 0) lines.push(`Owners: ${ownership.owners.map(mention).join(' ')}`);
  if (ownership.alsoIn.length > 0) {
    const others = ownership.alsoIn.map((other) => {
      const who = other.owners.length > 0 ? ` (${other.owners.map(mention).join(' ')})` : '';
      return `**${mdText(other.title)}**${who}: ${other.elements.map(mdText).join(', ')}`;
    });
    lines.push(`Also shown in ${others.join('; ')}`);
  }
  return lines.join('  \n');
}

function diagramBody(diagram: DiagramDiff): string {
  const model = diagram.model;
  if (!model) return `No model: ${mdText(diagram.unsupported ?? 'unsupported')}.`;
  if (diagram.status !== 'modified') return `${modelSize(diagram)}.`;
  if (isEmptyModelDiff(model)) return 'No model changes: layout, style or comments only.';
  const items = markdownItems(model);
  const shown = items.slice(0, MARKDOWN_CHANGE_LIMIT).map((item) => `- ${item}`);
  if (items.length > MARKDOWN_CHANGE_LIMIT) {
    shown.push(`- …and ${items.length - MARKDOWN_CHANGE_LIMIT} more`);
  }
  return shown.join('\n');
}

/** Before and after images side by side, when they were published at `imagesUrl`. */
function imageTable(diagram: DiagramWithImages, imagesUrl: ImagesUrl | undefined): string {
  if (imagesUrl === undefined || !diagram.images) return '';
  const cells = (['before', 'after'] as const).flatMap((side) => {
    const file = diagram.images?.[side];
    if (file === undefined) return [];
    const url =
      typeof imagesUrl === 'function'
        ? imagesUrl(file)
        : `${imagesUrl}/${encodeURIComponent(file)}`;
    if (url === undefined) return [];
    const label = side === 'before' ? 'Before' : 'After';
    return [{ label, image: `![${label}: ${mdText(diagram.title)}](${url})` }];
  });
  if (cells.length === 0) return '';
  return [
    `| ${cells.map((c) => c.label).join(' | ')} |`,
    `| ${cells.map(() => '---').join(' | ')} |`,
    `| ${cells.map((c) => c.image).join(' | ')} |`,
  ].join('\n');
}

function markdownItems(model: ModelDiff): string[] {
  const element = (e: DiffElement) =>
    `**${mdText(e.label)}**${e.kind === 'element' ? '' : ` (${e.kind})`}`;
  const ends = (r: DiffRelation) => `**${mdText(r.fromLabel)}** → **${mdText(r.toLabel)}**`;
  const relation = (r: DiffRelation) =>
    `${ends(r)}${r.label === undefined ? '' : `: “${mdText(r.label)}”`}`;
  const change = (c: FieldChange) => {
    const show = (value: string | undefined) =>
      value === undefined ? '_none_' : `“${mdText(value)}”`;
    return `${c.field} ${show(c.before)} → ${show(c.after)}`;
  };
  return [
    ...model.elements.added.map((e) => `Added ${element(e)}`),
    ...model.elements.removed.map((e) => `Removed ${element(e)}`),
    ...model.elements.changed.map(
      (c) => `Changed ${element(c.element)}: ${c.changes.map(change).join(', ')}`,
    ),
    ...model.relations.added.map((r) => `Added ${relation(r)}`),
    ...model.relations.removed.map((r) => `Removed ${relation(r)}`),
    ...model.relations.changed.map(
      (c) => `Changed ${ends(c.relation)}: ${c.changes.map(change).join(', ')}`,
    ),
  ];
}
