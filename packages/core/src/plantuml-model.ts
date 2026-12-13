import { cleanLabel, type ElementKind, ModelBuilder, type ModelResult } from './model.js';

/**
 * Model extraction for the supported PlantUML subset: component, deployment and
 * sequence diagrams, and C4-PlantUML. See docs/guide/reference/supported-syntax.md.
 *
 * The three plain diagram types share one grammar here: element declarations
 * (`keyword "Label" as Alias`), nesting with `{ }` and arrows (`A --> B : label`).
 *
 * @param code - Diagram code, as in `DiagramSource.code`.
 * @param firstLine - Line of the source file where `code` starts.
 */
export function extractPlantumlModel(code: string, firstLine = 1): ModelResult {
  const lines = code.split('\n').map((text, offset) => ({ text, line: firstLine + offset }));

  const startTag = lines
    .map(({ text }) => /^\s*@start(\w+)/i.exec(text)?.[1]?.toLowerCase())
    .find((tag) => tag !== undefined);
  if (startTag !== undefined && startTag !== 'uml') {
    return { supported: false, reason: outsideSubset(`@start${startTag}`) };
  }
  for (const { text } of lines) {
    const type = unsupportedType(text.trim());
    if (type) return { supported: false, reason: outsideSubset(type) };
  }
  return { supported: true, model: extract(lines) };
}

function outsideSubset(type: string): string {
  return `PlantUML ${type} diagrams are outside the supported syntax subset (component, deployment, sequence, C4)`;
}

/** Statements that only appear in diagram types outside the subset. */
const UNSUPPORTED_TYPES: readonly [RegExp, string][] = [
  [/^(?:abstract\s+class|class|enum|annotation|struct|exception|metaclass|protocol)\s/, 'class'],
  [/^(?:state\s|\[\*\])/, 'state'],
  [
    // New syntax (`start`, `:action;`) and the legacy one (`(*) --> "Action"`).
    /^(?:start|stop|kill|detach)$|^(?:if|while|repeat|fork|switch)\s*\(|^:[^:]*;$|^\(\*(?:top)?\)/,
    'activity',
  ],
  [/^(?:object|map|json)\s/, 'object'],
  [/^(?:robust|concise|clock|binary)\s/, 'timing'],
];

function unsupportedType(text: string): string | undefined {
  return UNSUPPORTED_TYPES.find(([pattern]) => pattern.test(text))?.[1];
}

interface SourceLine {
  text: string;
  line: number;
}

/** Multi-line constructs that carry no model: skipped from start to end. */
const BLOCKS: readonly [RegExp, RegExp][] = [
  [/^\/'/, /'\/\s*$/],
  // Another diagram in the same file (`@startmindmap` … `@endmindmap`).
  [/^@start(?!uml\b)\w+/i, /^@end\w+/i],
  // `note left of A` without `: text` and without a quoted text runs to `end note`.
  [/^[hr]?note\b[^:"]*$/i, /^end\s?[hr]?note\b/i],
  [
    /^(?:legend|(?:(?:left|right|center)\s+)?(?:header|footer))(?:\s+(?:left|right|center|top|bottom))*\s*$/i,
    /^end\s?(?:legend|header|footer)\b/i,
  ],
  [/^title\s*$/i, /^end\s?title\b/i],
  [/^ref\s+over\b(?!.*:)/i, /^end\s?ref\b/i],
  [/^skinparam\b.*\{\s*$/i, /^\}/],
  // A sprite's pixels: `sprite $name [48x48/16] {` … `}`.
  [/^sprite\b.*\{\s*$/i, /^\}/],
  [/^<style>/i, /^<\/style>/i],
  // Preprocessor definitions: their body runs only where they are called. A one-line
  // `!function $f($x) !return …` has no body.
  [
    /^!(?:unquoted\s+)?(?:procedure|function)\b(?!.*!(?:return|end(?:procedure|function))\b)/i,
    /^!end(?:procedure|function)\b/i,
  ],
];

const IGNORED = new RegExp(
  [
    String.raw`^@(?:start|end)\w+`,
    "^'",
    String.raw`^\/'.*'\/$`,
    '^!',
    String.raw`^(?:skinparam|hide|show|scale|caption|newpage|autonumber|autoactivate|mainframe|title|header|footer|legend|left to right direction|top to bottom direction|allowmixing|sprite|set)\b`,
    String.raw`^(?:[hr]?note|ref\s+over)\b`,
    // Commands that print PlantUML's own resources instead of a diagram.
    String.raw`^(?:listsprites?|listfonts|listopeniconic|colors|help|license|version|stdlib)\b`,
    // Sequence: grouping, activation, separators, delays.
    String.raw`^(?:alt|else|opt|loop|par|par2|break|critical|group|end|box|activate|deactivate|destroy|create|return)\b`,
    String.raw`^(?:\.\.\.|\|\|\||\|\|\d+\|\||==.*==$)`,
    // Sequence: messages from or to outside the diagram (`[-> A`, `A ->]`).
    String.raw`^\[[-<ox.=]|^[^:\[]*[-.]>{0,2}[ox]?\]\s*(?::|$)`,
    // C4: layout, legend and style macros.
    String.raw`^(?:LAYOUT_\w*|SHOW_\w*|HIDE_\w*|Add\w*|Update\w*|Set\w*|Lay_\w*|Reset\w*|increment|setIndex)\s*\(`,
  ].join('|'),
  'i',
);

/** Statements only sequence diagrams have. */
const SEQUENCE_ONLY =
  /^(?:participant|boundary|control|entity|collections|autonumber|activate|deactivate|return)\b/i;

function extract(lines: readonly SourceLine[]) {
  const model = new ModelBuilder();
  const sequence = lines.some(({ text }) => SEQUENCE_ONLY.test(text.trim()));
  /** Open `{` scopes: the local id of a container, or undefined for an anonymous group. */
  const scopes: (string | undefined)[] = [];
  let block: RegExp | undefined;

  const parentOf = () => scopes.findLast((scope) => scope !== undefined);
  /** A declaration whose `[` description runs over several lines, until a line `]`. */
  let described: { declaration: ParsedDeclaration; line: number; text: string[] } | undefined;

  const declare = (declaration: ParsedDeclaration, line: number, description?: string) => {
    if (declaration.id !== undefined) {
      model.declare(declaration.id, {
        label: declaration.label,
        kind: declaration.kind,
        parent: parentOf(),
        line,
        ...(description && { description }),
      });
    }
    if (declaration.opens) scopes.push(declaration.id);
  };

  for (const { text, line } of lines) {
    const trimmed = text.trim();
    if (described) {
      if (/^\]/.test(trimmed)) {
        declare(described.declaration, described.line, description(described.text));
        described = undefined;
      } else {
        described.text.push(trimmed);
      }
      continue;
    }
    if (block) {
      if (block.test(trimmed)) block = undefined;
      continue;
    }
    if (trimmed === '') continue;
    const opened = BLOCKS.find(([start, end]) => start.test(trimmed) && !end.test(trimmed));
    if (opened) {
      block = opened[1];
      continue;
    }

    if (/^\}/.test(trimmed)) {
      if (scopes.length === 0) model.skip(line, trimmed);
      else scopes.pop();
      continue;
    }
    if (IGNORED.test(trimmed)) continue;

    const c4 = c4Statement(trimmed);
    if (c4) {
      if (c4.type === 'element') {
        model.declare(c4.id, { ...c4.declaration, parent: parentOf(), line });
        if (c4.opens) scopes.push(c4.id);
      } else {
        model.relate(c4.from, c4.to, { label: c4.label, technology: c4.technology, line });
      }
      continue;
    }

    const declaration = parseDeclaration(trimmed);
    if (declaration) {
      if (declaration.description === OPEN_DESCRIPTION) {
        described = { declaration, line, text: [] };
      } else {
        declare(declaration, line, declaration.description);
      }
      continue;
    }

    const relation = parseRelation(trimmed);
    if (relation) {
      for (const end of [relation.from, relation.to]) {
        if (end.label !== undefined || end.kind !== undefined) {
          model.declare(end.id, { label: end.label, kind: end.kind, line });
        }
      }
      model.relate(relation.from.id, relation.to.id, {
        label: relation.label,
        // In a sequence diagram a dashed arrow is a reply; elsewhere it is only a style.
        reply: sequence && relation.dashed,
        line,
      });
      continue;
    }

    model.skip(line, trimmed);
  }
  // A description never closed: keep the element, without it.
  if (described) declare(described.declaration, described.line);
  return model.build();
}

/** Lines of a `[ … ]` description as plain text, without `===`, `---` or `...` separators. */
function description(lines: readonly string[]): string | undefined {
  const text = lines
    .filter((line) => !/^(?:={2,}|-{2,}|\.{2,}|_{2,})$/.test(line))
    .map((line) => cleanLabel(line))
    .filter((line) => line !== '')
    .join(' ');
  return text || undefined;
}

// ---------------------------------------------------------------------------------
// Declarations: `component "Order Service" as Orders <<service>> #lightblue {`

const KEYWORD_KINDS: Readonly<Record<string, ElementKind>> = {
  actor: 'person',
  person: 'person',
  participant: 'element',
  boundary: 'element',
  control: 'element',
  entity: 'element',
  collections: 'element',
  database: 'database',
  queue: 'queue',
  component: 'component',
  interface: 'element',
  node: 'node',
  cloud: 'element',
  rectangle: 'element',
  package: 'boundary',
  folder: 'boundary',
  frame: 'boundary',
  artifact: 'element',
  storage: 'database',
  card: 'element',
  file: 'element',
  agent: 'element',
  stack: 'element',
  usecase: 'element',
  hexagon: 'element',
  process: 'element',
  together: 'boundary',
};

/** Keywords that become boundaries when they enclose other elements. */
const CONTAINERS = new Set([
  'rectangle',
  'cloud',
  'package',
  'folder',
  'frame',
  'card',
  'together',
]);

const KEYWORD = new RegExp(`^(${Object.keys(KEYWORD_KINDS).join('|')})(?=\\s|\\{|$)`, 'i');
/** A name: quoted label, `[bracketed]` component, or a bare identifier. */
const NAME = /^(?:"([^"]*)"|\[([^\]]*)\]|([\p{L}\p{N}_][\p{L}\p{N}_.]*))/u;
/** Decorations after the names: stereotypes, colors, tags, links, sequence order. */
const DECORATIONS = /^(?:\s*(?:<<[^>]*>>|#[\w#:;/.\\-]+|\$\w+|\[\[[^\]]*\]\]|order\s+-?\d+))*/;

interface ParsedDeclaration {
  /** Undefined for anonymous groups: `rectangle {`, `together {`. */
  id: string | undefined;
  label: string | undefined;
  kind: ElementKind;
  opens: boolean;
  /** Text of `node db [ PostgreSQL ]`, or {@link OPEN_DESCRIPTION} when `[` ends the line. */
  description?: string | undefined;
}

/** A `[` description that continues on the next lines. */
const OPEN_DESCRIPTION = '\u0000open';

function parseDeclaration(text: string): ParsedDeclaration | undefined {
  const shorthand = shorthandDeclaration(text);
  if (shorthand) return shorthand;

  const keyword = KEYWORD.exec(text)?.[1]?.toLowerCase();
  if (!keyword) return undefined;
  let rest = text.slice(keyword.length).trim();
  // An anonymous group can have a color or stereotype: `cloud #Azure {`.
  const undecorated = rest.replace(DECORATIONS, '').trim();
  if (undecorated.startsWith('{')) rest = undecorated;

  let first: Name | undefined;
  let second: Name | undefined;
  if (!rest.startsWith('{')) {
    first = readName(rest);
    if (!first) return undefined;
    // Stereotypes and colors may also come before the alias: `frame "X" <<$docker>> as x`.
    rest = first.rest.replace(DECORATIONS, '').trim();
    const as = /^as\s+/i.exec(rest);
    if (as) {
      second = readName(rest.slice(as[0].length));
      if (!second) return undefined;
      rest = second.rest;
    }
  }
  rest = rest.replace(DECORATIONS, '').trim();

  // `node db [ PostgreSQL ]`: a description in brackets, on this line or the next ones.
  let description: string | undefined;
  if (first && rest.startsWith('[')) {
    const close = rest.indexOf(']');
    if (close === -1) {
      if (rest.slice(1).trim() !== '') return undefined;
      description = OPEN_DESCRIPTION;
      rest = '';
    } else {
      description = cleanLabel(rest.slice(1, close)) || undefined;
      rest = rest
        .slice(close + 1)
        .replace(DECORATIONS, '')
        .trim();
    }
  }
  const opens = rest === '{';
  if (rest !== '' && !opens) return undefined;

  const { id, label } = names(first, second);
  const container = opens && CONTAINERS.has(keyword);
  return {
    id,
    label,
    kind: container ? 'boundary' : (KEYWORD_KINDS[keyword] ?? 'element'),
    opens,
    ...(description !== undefined && { description }),
  };
}

/** `[Web App] as Web` (component) and `() "Payments API" as PayApi` (interface). */
function shorthandDeclaration(text: string): ParsedDeclaration | undefined {
  const component =
    /^\[([^\]]+)\](?:\s+as\s+([\p{L}\p{N}_]+))?((?:\s*(?:<<[^>]*>>|#\S+))*)\s*(\{)?$/u.exec(text);
  if (component?.[1]) {
    const label = cleanLabel(component[1]);
    return { id: component[2] ?? label, label, kind: 'component', opens: component[4] === '{' };
  }
  const iface = /^\(\)\s*(?:"([^"]+)"|([\p{L}\p{N}_]+))(?:\s+as\s+([\p{L}\p{N}_]+))?\s*$/u.exec(
    text,
  );
  if (iface) {
    const label = cleanLabel(iface[1] ?? iface[2] ?? '');
    return { id: iface[3] ?? label, label, kind: 'element', opens: false };
  }
  return undefined;
}

interface Name {
  value: string;
  /** Quoted or bracketed: a display label rather than an id. */
  isLabel: boolean;
  rest: string;
}

function readName(text: string): Name | undefined {
  const match = NAME.exec(text.trimStart());
  if (!match) return undefined;
  const rest = text.trimStart().slice(match[0].length);
  if (match[3] !== undefined) return { value: match[3], isLabel: false, rest };
  return { value: cleanLabel(match[1] ?? match[2] ?? ''), isLabel: true, rest };
}

/**
 * `"Label" as Alias`, `Alias as "Label"` and `Name as Alias`: the quoted part is the
 * label; with two bare names, the first is the label and the second the alias.
 */
function names(first?: Name, second?: Name): { id?: string; label?: string } {
  if (!first) return {};
  if (!second) return { id: first.value, label: first.value };
  if (second.isLabel && !first.isLabel) return { id: first.value, label: second.value };
  return { id: second.value, label: first.value };
}

// ---------------------------------------------------------------------------------
// Relations: `Orders -[#red]up-> Payments : authorize`, `Web ->> Orders ++ : POST`

/** Aliases may contain dots: `Center.Client -> Storage.Endpoint`. */
const ENDPOINT = String.raw`(\[[^\]]+\]|\(\)\s*"[^"]+"|\(\)\s*[\p{L}\p{N}_]+|:[^:]+:|"[^"]+"|[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*)`;
const ARROW_TAIL = String.raw`(?:<<|<\|?|[*#+^}(]|[ox0](?=[-.=~])|\\\\|//)?`;
const ARROW_BODY = String.raw`[-.=~]+(?:\[[^\]]*\])?(?:(?:up|down|left|right|u|d|l|r)(?=[-.]))?[-.=~]*`;
/** `>`, `>>`, `|>`, optionally followed by a lost-message `x` or `o` (`->x`). */
const ARROW_HEAD = String.raw`(?:(?:>>|\|?>)(?:[ox](?![\p{L}\p{N}_]))?|[*#+^{)]|[ox0](?![\p{L}\p{N}_])|\\\\|//)?`;
const RELATION = new RegExp(
  String.raw`^${ENDPOINT}\s*(${ARROW_TAIL}${ARROW_BODY}${ARROW_HEAD})\s*${ENDPOINT}\s*(?:\+\+|--|\*\*|!!)?\s*(?::\s*(.*))?$`,
  'u',
);

interface Endpoint {
  id: string;
  label?: string;
  kind?: ElementKind;
}

function parseRelation(
  text: string,
): { from: Endpoint; to: Endpoint; label: string | undefined; dashed: boolean } | undefined {
  const match = RELATION.exec(text);
  if (!match?.[1] || !match[2] || !match[3]) return undefined;
  const left = endpoint(match[1]);
  const right = endpoint(match[3]);
  const arrow = match[2];
  const reversed = arrow.startsWith('<') && !arrow.endsWith('>');
  const label = cleanLabel(match[4] ?? '') || undefined;
  const dashed = arrow.includes('--') || arrow.includes('..');
  return reversed
    ? { from: right, to: left, label, dashed }
    : { from: left, to: right, label, dashed };
}

function endpoint(text: string): Endpoint {
  if (text.startsWith('[')) {
    const label = cleanLabel(text.slice(1, -1));
    return { id: label, label, kind: 'component' };
  }
  if (text.startsWith('()')) {
    const label = cleanLabel(text.slice(2));
    return { id: label, label };
  }
  if (text.startsWith(':')) {
    const label = cleanLabel(text.slice(1, -1));
    return { id: label, label, kind: 'person' };
  }
  if (text.startsWith('"')) {
    const label = cleanLabel(text);
    return { id: label, label };
  }
  return { id: text };
}

// ---------------------------------------------------------------------------------
// C4-PlantUML: `Container(api, "API", "Java", "Handles orders")`, `Rel(web, api, "Uses")`

const C4_ELEMENT_KINDS: readonly [RegExp, ElementKind][] = [
  [/^Person(?:_Ext)?$/, 'person'],
  [/^(?:System|Container|Component)Db(?:_Ext)?$/, 'database'],
  [/^(?:System|Container|Component)Queue(?:_Ext)?$/, 'queue'],
  [/^System(?:_Ext)?$/, 'system'],
  [/^Container(?:_Ext)?$/, 'container'],
  [/^Component(?:_Ext)?$/, 'component'],
  [/^(?:Deployment_Node|Node)(?:_[LR])?$/, 'node'],
  [/^(?:Enterprise_|System_|Container_)?Boundary$/, 'boundary'],
];

/** Positional arguments after alias and label: technology, then description. */
const C4_TECHNOLOGY_FIRST = new Set<ElementKind>([
  'container',
  'component',
  'node',
  'database',
  'queue',
]);

const C4_CALL = /^([A-Z][A-Za-z_]*)\s*\((.*)\)\s*(\{)?\s*$/;
const C4_REL = /^(Bi)?Rel(?:_(Back|Neighbor|Back_Neighbor|[UDLR]|Up|Down|Left|Right))?$/;

type C4Statement =
  | {
      type: 'element';
      id: string;
      declaration: { label: string; kind: ElementKind; technology?: string; description?: string };
      opens: boolean;
    }
  | { type: 'relation'; from: string; to: string; label?: string; technology?: string };

function c4Statement(text: string): C4Statement | undefined {
  const call = C4_CALL.exec(text);
  if (!call?.[1]) return undefined;
  const macro = call[1];
  const { positional, named } = c4Arguments(call[2] ?? '');

  const relation = C4_REL.exec(macro);
  if (relation) {
    const [from, to, label, technology] = positional;
    if (!from || !to) return undefined;
    const back = relation[2]?.startsWith('Back');
    return {
      type: 'relation',
      from: back ? to : from,
      to: back ? from : to,
      ...optional('label', label),
      ...optional('technology', technology ?? named.techn),
    };
  }

  const kind = C4_ELEMENT_KINDS.find(([pattern]) => pattern.test(macro))?.[1];
  if (!kind) return undefined;
  const [id, label, third, fourth] = positional;
  if (!id) return undefined;
  const technologyFirst = C4_TECHNOLOGY_FIRST.has(kind) || kind === 'node';
  const technology = named.techn ?? named.type ?? (technologyFirst ? third : undefined);
  const description = named.descr ?? (technologyFirst ? fourth : third);
  return {
    type: 'element',
    id,
    declaration: {
      label: label ?? named.label ?? id,
      kind,
      ...optional('technology', technology),
      ...optional('description', description),
    },
    opens: call[3] === '{',
  };
}

function optional<K extends string>(key: K, value: string | undefined): { [P in K]?: string } {
  return value ? ({ [key]: value } as { [P in K]: string }) : {};
}

/** Splits `a, "b, c", $techn="d"` into positional and named (`$name=`) arguments. */
function c4Arguments(text: string): { positional: string[]; named: Record<string, string> } {
  const positional: string[] = [];
  const named: Record<string, string> = {};
  const parts: string[] = [];
  let quoted = false;
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (char === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));

  for (const part of parts) {
    const trimmed = part.trim();
    const assignment = /^\$(\w+)\s*=\s*(.*)$/.exec(trimmed);
    if (assignment?.[1]) named[assignment[1]] = cleanLabel(assignment[2] ?? '');
    else positional.push(cleanLabel(trimmed));
  }
  return { positional, named };
}
