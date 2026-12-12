import { cleanLabel, type ElementKind, ModelBuilder, type ModelResult } from './model.js';

/**
 * Model extraction for the supported Mermaid subset: flowcharts (`flowchart`, `graph`)
 * and sequence diagrams. See docs/guide/reference/supported-syntax.md.
 *
 * @param code - Diagram code, as in `DiagramSource.code`.
 * @param firstLine - Line of the source file where `code` starts.
 */
export function extractMermaidModel(code: string, firstLine = 1): ModelResult {
  const lines = blankDirectives(code).split('\n');
  let index = skipFrontmatter(lines);
  while (index < lines.length && isBlankOrComment(lines[index] ?? '')) index++;

  const header = (lines[index] ?? '').trim();
  const type = header.split(/[\s;]+/)[0]?.toLowerCase() ?? '';
  const body = lines.slice(index + 1).map((text, offset) => ({
    text,
    line: firstLine + index + 1 + offset,
  }));

  if (type === 'flowchart' || type === 'graph' || type === 'flowchart-elk') {
    // `graph TD; A-->B` puts statements on the header line.
    const rest = header.replace(/^\S+(?:[ \t]+(?:TB|TD|BT|RL|LR)\b)?[ \t]*;?/i, '');
    return {
      supported: true,
      model: flowchart([{ text: rest, line: firstLine + index }, ...body]),
    };
  }
  if (type === 'sequencediagram') {
    return { supported: true, model: sequence(body) };
  }
  return {
    supported: false,
    reason: type
      ? `Mermaid "${header.split(/[\s;]+/)[0]}" diagrams are outside the supported syntax subset (flowchart, sequenceDiagram)`
      : 'The diagram is empty',
  };
}

interface SourceLine {
  text: string;
  line: number;
}

function skipFrontmatter(lines: readonly string[]): number {
  if (lines[0]?.trim() !== '---') return 0;
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  return end === -1 ? 0 : end + 1;
}

/**
 * Blanks `%%{ … }%%` directives, which may span several lines
 * (`%%{init: {'theme': 'dark',` … `}}%%`), keeping the line count.
 */
export function blankDirectives(code: string): string {
  return code.replace(/%%\{[\s\S]*?\}%%/g, (directive) => directive.replace(/[^\n]/g, ''));
}

function isBlankOrComment(text: string): boolean {
  const trimmed = text.trim();
  return trimmed === '' || trimmed.startsWith('%%');
}

// ---------------------------------------------------------------------------------
// Flowchart

const FLOWCHART_IGNORED = /^(?:classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/;

/** Node id: letters, digits and underscores; single dashes or dots may join parts. */
const NODE_ID = /^[\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*/u;

interface Shape {
  open: string;
  close: readonly string[];
  kind?: ElementKind;
}

/** Longest openers first, so `[(` wins over `[`. */
const SHAPES: readonly Shape[] = [
  { open: '(((', close: [')))'] },
  { open: '([', close: ['])'] },
  { open: '[[', close: [']]'] },
  { open: '[(', close: [')]'], kind: 'database' },
  { open: '((', close: ['))'] },
  { open: '{{', close: ['}}'] },
  { open: '[/', close: ['/]', '\\]'] },
  { open: '[\\', close: ['\\]', '/]'] },
  { open: '(', close: [')'] },
  { open: '[', close: [']'] },
  { open: '{', close: ['}'] },
  { open: '>', close: [']'] },
];

const DATABASE_SHAPES = new Set(['cyl', 'cylinder', 'database', 'db', 'das', 'h-cyl', 'lin-cyl']);

/** Optional edge id (`e1@`) in front of a link. */
const EDGE_ID = String.raw`(?:[\p{L}\p{N}_]+@)?`;
/** Not followed by an id character: `--o` is a link head, `--orders` is not. */
const HEAD = String.raw`(?:>|[ox](?![\p{L}\p{N}_]))?`;
/** `-- text -->`, `== text ==>`, `-. text .->`. */
const TEXT_LINK = new RegExp(
  String.raw`^\s*${EDGE_ID}[<ox]?(?:--|==|-\.)(?![-=>.])\s*(.*?)\s*(?:-{2,}|={2,}|\.+-)${HEAD}`,
  'u',
);
/** `-->`, `---`, `==>`, `-.->`, `<-->`, `~~~`, `--x`, `o--o`. */
const PLAIN_LINK = new RegExp(
  String.raw`^\s*${EDGE_ID}[<ox]?(?:-{2,}|={2,}|-\.+-|~{3,})${HEAD}`,
  'u',
);
const PIPE_LABEL = /^\s*\|([^|]*)\|/;

interface NodeRef {
  id: string;
  label?: string;
  kind?: ElementKind;
}

function flowchart(lines: readonly SourceLine[]) {
  const model = new ModelBuilder();
  const subgraphs: string[] = [];

  for (const { text, line } of joinContinuations(lines)) {
    if (isBlankOrComment(text)) continue;
    for (const statement of splitStatements(text)) {
      const trimmed = statement.trim();
      if (trimmed === '' || FLOWCHART_IGNORED.test(trimmed)) continue;
      const parent = subgraphs.at(-1);

      if (trimmed === 'end') {
        if (subgraphs.pop() === undefined) model.skip(line, trimmed);
        continue;
      }
      if (/^subgraph\b/.test(trimmed)) {
        const subgraph = parseSubgraph(trimmed.slice('subgraph'.length).trim());
        if (!subgraph) {
          model.skip(line, trimmed);
          continue;
        }
        model.declare(subgraph.id, { label: subgraph.label, kind: 'boundary', parent, line });
        subgraphs.push(subgraph.id);
        continue;
      }

      const chain = parseChain(trimmed);
      if (!chain) {
        model.skip(line, trimmed);
        continue;
      }
      for (const group of chain.groups) {
        for (const node of group) {
          model.declare(node.id, {
            label: node.label,
            kind: node.kind,
            // A subgraph used as an edge end keeps its own parent.
            parent: node.id === parent ? undefined : parent,
            line,
          });
        }
      }
      chain.links.forEach((label, i) => {
        for (const from of chain.groups[i] ?? []) {
          for (const to of chain.groups[i + 1] ?? []) model.relate(from.id, to.id, { label, line });
        }
      });
    }
  }
  return model.build();
}

/** A line that ends with a link, its target on the next line: `a -->`, `a -- text -->`. */
const OPEN_LINK = /(?:-{2,}|={2,}|-\.+-|~{3,})(?:>|[ox])?\s*$/;

/** Most lines one statement may span; past that, an unclosed bracket is a typo. */
const MAX_CONTINUATION = 12;

/**
 * Joins statements that span lines, keeping the line where they start: Markdown strings
 * (``a("`**Title**`` … ``text`")``), labels that go on past the end of the line
 * (`a(("Awaiting` … `header"))`) and links whose target is on the next line.
 */
function joinContinuations(lines: readonly SourceLine[]): SourceLine[] {
  const joined: SourceLine[] = [];
  let open: { text: string; line: number; parts: SourceLine[] } | undefined;
  for (const current of lines) {
    if (open) {
      open = {
        text: `${open.text}\n${current.text}`,
        line: open.line,
        parts: [...open.parts, current],
      };
    } else if (isBlankOrComment(current.text)) {
      joined.push(current);
      continue;
    } else {
      open = { ...current, parts: [current] };
    }
    if (!openMarkdownString(open.text) && !OPEN_LINK.test(open.text) && !openLabel(open.text)) {
      joined.push({ text: open.text, line: open.line });
      open = undefined;
    } else if (open.parts.length >= MAX_CONTINUATION) {
      // Never closed: read the lines one by one, as written.
      joined.push(...open.parts);
      open = undefined;
    }
  }
  // Still open at the end: a label never closed is read line by line, as written.
  if (open && openLabel(open.text)) joined.push(...open.parts);
  else if (open) joined.push({ text: open.text, line: open.line });
  return joined;
}

/** A quote or a bracket still open at the end of the text: the label goes on. */
function openLabel(text: string): boolean {
  let depth = 0;
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (char === '[' || char === '(' || char === '{') depth++;
    else if ((char === ']' || char === ')' || char === '}') && depth > 0) depth--;
  }
  return quoted || depth > 0;
}

/** More ``"` `` openers than `` `" `` closers: a Markdown string continues on the next line. */
function openMarkdownString(text: string): boolean {
  return (text.match(/"`/g)?.length ?? 0) > (text.match(/`"/g)?.length ?? 0);
}

/** Splits a line on `;` outside quotes and brackets. */
function splitStatements(text: string): string[] {
  const statements: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (char === '[' || char === '(' || char === '{') depth++;
    else if ((char === ']' || char === ')' || char === '}') && depth > 0) depth--;
    else if (char === ';' && depth === 0) {
      statements.push(text.slice(start, i));
      start = i + 1;
    }
  }
  statements.push(text.slice(start));
  return statements;
}

function parseSubgraph(rest: string): { id: string; label: string } | undefined {
  if (rest === '') return undefined;
  const withLabel = /^([\p{L}\p{N}_-]+)\s*\[(.*)\]$/u.exec(rest);
  if (withLabel?.[1] && withLabel[2] !== undefined) {
    return { id: withLabel[1], label: cleanLabel(withLabel[2]) || withLabel[1] };
  }
  const label = cleanLabel(rest);
  return label ? { id: label, label } : undefined;
}

interface Chain {
  groups: NodeRef[][];
  /** Label of the link between `groups[i]` and `groups[i + 1]`. */
  links: (string | undefined)[];
}

/** Parses `a[A] & b --> |x| c -- y --> d`. Returns undefined unless the whole text parses. */
function parseChain(text: string): Chain | undefined {
  const chain: Chain = { groups: [], links: [] };
  let rest = text;

  const first = parseGroup(rest);
  if (!first) return undefined;
  chain.groups.push(first.nodes);
  rest = first.rest;

  while (rest.trim() !== '') {
    const link = parseLink(rest);
    if (!link) return undefined;
    const next = parseGroup(link.rest);
    if (!next) return undefined;
    chain.links.push(link.label);
    chain.groups.push(next.nodes);
    rest = next.rest;
  }
  return chain;
}

function parseGroup(text: string): { nodes: NodeRef[]; rest: string } | undefined {
  const nodes: NodeRef[] = [];
  let rest = text;
  for (;;) {
    const node = parseNode(rest);
    if (!node) return undefined;
    nodes.push(node.node);
    rest = node.rest;
    const amp = /^\s*&/.exec(rest);
    if (!amp) return { nodes, rest };
    rest = rest.slice(amp[0].length);
  }
}

function parseNode(text: string): { node: NodeRef; rest: string } | undefined {
  const leading = text.length - text.trimStart().length;
  const id = NODE_ID.exec(text.slice(leading))?.[0];
  if (!id) return undefined;
  let rest = text.slice(leading + id.length);
  const node: NodeRef = { id };

  const shape = rest.startsWith('@{') ? parseShapeObject(rest) : parseShape(rest);
  if (shape) {
    if (shape.label !== undefined) node.label = shape.label;
    if (shape.kind) node.kind = shape.kind;
    rest = shape.rest;
  }
  const className = /^:::[\w-]+/.exec(rest);
  if (className) rest = rest.slice(className[0].length);
  return { node, rest };
}

function parseShape(
  text: string,
): { label: string | undefined; kind?: ElementKind; rest: string } | undefined {
  const shape = SHAPES.find((candidate) => text.startsWith(candidate.open));
  if (!shape) return undefined;
  const inner = text.slice(shape.open.length);

  let labelEnd: number;
  let raw: string;
  const quoted = /^\s*"([^"]*)"\s*/.exec(inner);
  if (quoted) {
    raw = quoted[1] ?? '';
    labelEnd = quoted[0].length;
    if (!shape.close.some((close) => inner.startsWith(close, labelEnd))) return undefined;
  } else {
    const ends = shape.close.map((close) => inner.indexOf(close)).filter((i) => i >= 0);
    if (ends.length === 0) return undefined;
    labelEnd = Math.min(...ends);
    raw = inner.slice(0, labelEnd);
  }
  const close = shape.close.find((candidate) => inner.startsWith(candidate, labelEnd)) ?? '';
  const label = cleanLabel(raw);
  return {
    label: label || undefined,
    ...(shape.kind && { kind: shape.kind }),
    rest: inner.slice(labelEnd + close.length),
  };
}

/** Mermaid 11 shape syntax: `id@{ shape: cyl, label: "Orders DB" }`. */
function parseShapeObject(
  text: string,
): { label: string | undefined; kind?: ElementKind; rest: string } | undefined {
  const end = text.indexOf('}');
  if (end === -1) return undefined;
  const body = text.slice(2, end);
  const label = /\blabel:\s*(?:"([^"]*)"|([^,]*))/.exec(body);
  const shape = /\bshape:\s*([\w-]+)/.exec(body)?.[1]?.toLowerCase();
  const cleaned = cleanLabel(label?.[1] ?? label?.[2] ?? '');
  return {
    label: cleaned || undefined,
    ...(shape && DATABASE_SHAPES.has(shape) && { kind: 'database' as const }),
    rest: text.slice(end + 1),
  };
}

function parseLink(text: string): { label: string | undefined; rest: string } | undefined {
  const withText = TEXT_LINK.exec(text);
  const plain = withText ? undefined : PLAIN_LINK.exec(text);
  const match = withText ?? plain;
  if (!match) return undefined;
  let rest = text.slice(match[0].length);
  let label = withText ? cleanLabel(withText[1] ?? '') : '';
  const pipe = PIPE_LABEL.exec(rest);
  if (pipe) {
    label = cleanLabel(pipe[1] ?? '');
    rest = rest.slice(pipe[0].length);
  }
  return { label: label || undefined, rest };
}

// ---------------------------------------------------------------------------------
// Sequence diagram

const PARTICIPANT = /^(?:create\s+)?(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/i;
const SEQUENCE_IGNORED =
  /^(?:autonumber|activate|deactivate|destroy|loop|alt|else|opt|par|and|critical|option|break|rect|end|box|note|links?|properties|details|title|accTitle|accDescr)\b/i;
const MESSAGE =
  /^(.+?)\s*(<<-->>|<<->>|-->>|->>|-->|->|--x|-x|--\)|-\))\s*[+-]?\s*([^:]+?)\s*(?::(.*))?$/;

const PARTICIPANT_TYPES: Readonly<Record<string, ElementKind>> = {
  actor: 'person',
  database: 'database',
  queue: 'queue',
  boundary: 'boundary',
};

function sequence(lines: readonly SourceLine[]) {
  const model = new ModelBuilder();

  for (const { text, line } of lines) {
    if (isBlankOrComment(text)) continue;
    const trimmed = text.trim();

    const participant = PARTICIPANT.exec(trimmed);
    if (participant?.[1] && participant[2]) {
      const { id, type } = splitParticipantType(participant[2]);
      const keyword = participant[1].toLowerCase();
      const kind =
        (type && PARTICIPANT_TYPES[type]) || (keyword === 'actor' ? 'person' : 'element');
      const label = cleanLabel(participant[3] ?? '') || cleanLabel(id);
      model.declare(id, { label, kind, line });
      continue;
    }
    if (SEQUENCE_IGNORED.test(trimmed)) continue;

    const message = MESSAGE.exec(trimmed);
    if (message?.[1] && message[2] && message[3]) {
      const label = cleanLabel(message[4] ?? '');
      // Dotted arrows are replies by convention: the answer, not a call.
      const reply = message[2].startsWith('--');
      model.relate(message[1], message[3], { label: label || undefined, reply, line });
      continue;
    }
    model.skip(line, trimmed);
  }
  return model.build();
}

/** `Orders@{ "type": "database" }` → id `Orders`, type `database`. */
function splitParticipantType(text: string): { id: string; type?: string } {
  const at = text.indexOf('@{');
  if (at === -1) return { id: text.trim() };
  const type = /"type"\s*:\s*"([^"]+)"/.exec(text.slice(at))?.[1]?.toLowerCase();
  return { id: text.slice(0, at).trim(), ...(type && { type }) };
}
