import { type ElementKind, ModelBuilder, type ModelResult } from './model.js';

/**
 * D2 diagrams (`.d2`, and `d2` blocks in Markdown): archtrail reads a documented subset
 * (docs/guide/reference/supported-syntax.md) into its model: shapes are elements, with a
 * kind from their `shape`, containers are their children's parents, and connections are
 * relations.
 */

/** A shape: its absolute id is its key path, `cloud.api` for `api` inside `cloud`. */
interface Shape {
  id: string;
  label?: string;
  kind?: ElementKind;
  line: number;
}

interface Connection {
  from: string;
  to: string;
  label?: string;
  line: number;
}

/** Keywords that set something on a shape instead of declaring one. */
const RESERVED = new Set([
  'label',
  'shape',
  'style',
  'icon',
  'near',
  'width',
  'height',
  'top',
  'left',
  'tooltip',
  'link',
  'direction',
  'constraint',
  'class',
  'classes',
  'vars',
  'layers',
  'scenarios',
  'steps',
  'source-arrowhead',
  'target-arrowhead',
  'grid-rows',
  'grid-columns',
  'grid-gap',
  'vertical-gap',
  'horizontal-gap',
  'label.near',
  'icon.near',
  'filled',
]);

/** Blocks that hold boards, variables or styles, not shapes: read and ignored. */
/** Shapes whose children are fields (columns, members), not shapes. */
const FIELD_SHAPES = new Set(['sql_table', 'class']);

const SHAPE_KINDS: Readonly<Record<string, ElementKind>> = {
  person: 'person',
  c4_person: 'person',
  cylinder: 'database',
  stored_data: 'database',
  sql_table: 'database',
  queue: 'queue',
  cloud: 'system',
  package: 'boundary',
};

const ARROWS = /\s*(<->|->|<-|--)\s*/;

/** Elements and relations of a D2 diagram. */
export function extractD2Model(code: string, firstLine = 1): ModelResult {
  const parser = new D2Parser(code);
  parser.parse();
  return { supported: true, model: parser.build(firstLine) };
}

class D2Parser {
  private readonly text: string;
  private pos = 0;
  private line = 1;
  private readonly shapes = new Map<string, Shape>();
  /** Shapes with children, unless their `shape` says otherwise. */
  private readonly containers = new Set<string>();
  /** Tables and classes: their children are fields, and connections to a field are the table's. */
  private readonly fieldOwners = new Set<string>();
  private readonly connections: Connection[] = [];
  private readonly skipped: { line: number; text: string }[] = [];

  constructor(code: string) {
    this.text = code.replace(/\r\n?/g, '\n');
  }

  parse(): void {
    this.block(undefined, false);
  }

  build(firstLine: number) {
    const builder = new ModelBuilder();
    const at = (line: number) => firstLine + line - 1;
    const owner = (id: string): string => {
      const parent = parentOf(id);
      return parent !== undefined && this.fieldOwners.has(parent) ? owner(parent) : id;
    };
    for (const shape of this.shapes.values()) {
      if (owner(shape.id) !== shape.id) continue;
      const parent = parentOf(shape.id);
      builder.declare(shape.id, {
        label: shape.label ?? lastSegment(shape.id),
        kind:
          shape.kind ??
          (this.containers.has(shape.id) && !this.fieldOwners.has(shape.id)
            ? 'boundary'
            : 'element'),
        parent: parent !== undefined && this.shapes.has(parent) ? parent : undefined,
        line: at(shape.line),
      });
    }
    for (const connection of this.connections) {
      builder.relate(owner(connection.from), owner(connection.to), {
        label: connection.label,
        line: at(connection.line),
      });
    }
    for (const { line, text } of this.skipped) builder.skip(at(line), text);
    return builder.build();
  }

  /**
   * Reads statements until the `}` that closes the block (or the end of the text).
   *
   * @param scope - Id of the shape whose block this is; undefined at the root.
   * @param ignored - Inside a block archtrail ignores (styles, boards, variables).
   */
  private block(scope: string | undefined, ignored: boolean): void {
    while (this.pos < this.text.length) {
      this.skipSpace(true);
      const char = this.text[this.pos];
      if (char === undefined) return;
      if (char === '}') {
        this.pos++;
        return;
      }
      if (char === ';' || char === '\n') {
        this.advance();
        continue;
      }
      if (char === '#') {
        this.skipLine();
        continue;
      }
      if (this.text.startsWith('"""', this.pos)) {
        this.skipBlockComment();
        continue;
      }
      this.statement(scope, ignored);
    }
  }

  private statement(scope: string | undefined, ignored: boolean): void {
    const line = this.line;
    const start = this.pos;
    const keys = this.keyText();
    this.skipSpace(false);
    let value: string | undefined;
    let hasBlock = false;
    if (this.text[this.pos] === ':') {
      this.pos++;
      this.skipSpace(false);
      if (this.text[this.pos] !== '{') value = this.valueText();
      this.skipSpace(false);
    }
    if (this.text[this.pos] === '{') {
      this.pos++;
      hasBlock = true;
    }
    const raw = this.text.slice(start, this.pos).trim();

    if (ignored) {
      if (hasBlock) this.block(scope, true);
      return;
    }
    // `(a -> b)[0].style…` styles a connection; it declares nothing.
    if (keys.trimStart().startsWith('(')) {
      if (hasBlock) this.block(scope, true);
      return;
    }
    const parts = keys.split(ARROWS);
    if (parts.length > 1) {
      this.connection(parts, scope, value, hasBlock, line, raw);
      return;
    }
    this.assignment(keys.trim(), scope, value, hasBlock, line, raw);
  }

  private assignment(
    key: string,
    scope: string | undefined,
    value: string | undefined,
    hasBlock: boolean,
    line: number,
    raw: string,
  ): void {
    if (key === '' || key.startsWith('...@') || key.startsWith('@')) {
      this.skipped.push({ line, text: raw });
      if (hasBlock) this.block(scope, true);
      return;
    }
    const path = splitPath(key);
    // Globs and references to connections (`*.style`, `(a -> b)[0].style`) style things.
    if (path.some((segment) => segment.includes('*') || segment.startsWith('('))) {
      if (hasBlock) this.block(scope, true);
      return;
    }
    if (value !== undefined && /^\.{3}@|^@/.test(value)) {
      this.skipped.push({ line, text: raw });
      if (hasBlock) this.block(scope, true);
      return;
    }

    const reservedAt = path.findIndex((segment) => RESERVED.has(segment.toLowerCase()));
    if (reservedAt >= 0) {
      const keyword = (path[reservedAt] as string).toLowerCase();
      const target = this.resolve(path.slice(0, reservedAt), scope);
      if (target !== undefined && target !== '' && reservedAt === path.length - 1) {
        if (keyword === 'shape' && value !== undefined) this.setShape(target, value, line);
        if (keyword === 'label' && value !== undefined) this.ensure(target, line).label = value;
      }
      // `style: {…}`, `label: {near: …}`, `vars`, `layers` and the like hold no shapes.
      if (hasBlock) this.block(target, true);
      return;
    }

    const id = this.resolve(path, scope);
    if (id === undefined) {
      this.skipped.push({ line, text: raw });
      if (hasBlock) this.block(scope, true);
      return;
    }
    const shape = this.declarePath(id, line);
    if (value !== undefined && value !== '') shape.label = value;
    if (hasBlock) this.block(id, false);
  }

  private connection(
    parts: string[],
    scope: string | undefined,
    value: string | undefined,
    hasBlock: boolean,
    line: number,
    raw: string,
  ): void {
    // parts: key, arrow, key, arrow, key...
    const ends: string[] = [];
    for (let i = 0; i < parts.length; i += 2) {
      const id = this.resolve(splitPath((parts[i] as string).trim()), scope);
      if (id === undefined || id === '') {
        this.skipped.push({ line, text: raw });
        if (hasBlock) this.block(scope, true);
        return;
      }
      ends.push(id);
    }
    for (const id of ends) this.declarePath(id, line);
    const label = value !== undefined && value !== '' ? value : undefined;
    const added: Connection[] = [];
    for (let i = 0; i + 1 < ends.length; i++) {
      const arrow = parts[2 * i + 1]?.trim();
      const [from, to] =
        arrow === '<-'
          ? [ends[i + 1] as string, ends[i] as string]
          : [ends[i] as string, ends[i + 1] as string];
      const connection = { from, to, ...(label && { label }), line };
      this.connections.push(connection);
      added.push(connection);
    }
    if (hasBlock) this.connectionBlock(added);
  }

  /** A connection's block: its `label` is read, the rest (style, arrowheads) ignored. */
  private connectionBlock(connections: Connection[]): void {
    while (this.pos < this.text.length) {
      this.skipSpace(true);
      const char = this.text[this.pos];
      if (char === undefined) return;
      if (char === '}') {
        this.pos++;
        return;
      }
      if (char === ';' || char === '\n') {
        this.advance();
        continue;
      }
      if (char === '#') {
        this.skipLine();
        continue;
      }
      const key = this.keyText().trim().toLowerCase();
      this.skipSpace(false);
      let value: string | undefined;
      if (this.text[this.pos] === ':') {
        this.pos++;
        this.skipSpace(false);
        if (this.text[this.pos] !== '{') value = this.valueText();
        this.skipSpace(false);
      }
      if (key === 'label' && value) for (const connection of connections) connection.label = value;
      if (this.text[this.pos] === '{') {
        this.pos++;
        this.block(undefined, true);
      }
    }
  }

  private setShape(id: string, value: string, line: number): void {
    const shape = this.ensure(id, line);
    const name = value.trim().toLowerCase();
    if (FIELD_SHAPES.has(name)) this.fieldOwners.add(id);
    const kind = SHAPE_KINDS[name];
    if (kind) shape.kind = kind;
    else delete shape.kind;
  }

  /** Declares a shape and every container on its path, returning the shape. */
  private declarePath(id: string, line: number): Shape {
    const segments = splitPath(id);
    for (let i = 1; i < segments.length; i++) {
      const parent = joinPath(segments.slice(0, i));
      this.ensure(parent, line);
      this.containers.add(parent);
    }
    return this.ensure(id, line);
  }

  private ensure(id: string, line: number): Shape {
    let shape = this.shapes.get(id);
    if (!shape) {
      shape = { id, line };
      this.shapes.set(id, shape);
    }
    return shape;
  }

  /**
   * The absolute id of a key path written inside `scope`: `_` is the scope's parent.
   * Undefined when `_` climbs above the root.
   */
  private resolve(path: readonly string[], scope: string | undefined): string | undefined {
    const segments = scope === undefined ? [] : splitPath(scope);
    for (const segment of path) {
      if (segment === '_') {
        if (segments.length === 0) return undefined;
        segments.pop();
      } else segments.push(segment);
    }
    return joinPath(segments);
  }

  /** The keys of a statement: everything up to `:`, `{`, `;`, a newline or a comment. */
  private keyText(): string {
    let out = '';
    while (this.pos < this.text.length) {
      const char = this.text[this.pos] as string;
      if (char === '"' || char === "'") {
        out += `"${this.quoted(char).replaceAll('"', '\\"')}"`;
        continue;
      }
      if (char === ':' || char === '{' || char === ';' || char === '\n' || char === '}') break;
      if (char === '#' && /\s/.test(this.text[this.pos - 1] ?? ' ')) break;
      out += char;
      this.pos++;
    }
    return out;
  }

  /** A value after `:`: a quoted string, a `|...|` block string, or the rest of the line. */
  private valueText(): string {
    const char = this.text[this.pos];
    if (char === '"' || char === "'") return this.quoted(char);
    if (char === '|') return this.blockString();
    let out = '';
    while (this.pos < this.text.length) {
      const next = this.text[this.pos] as string;
      if (next === '{' || next === ';' || next === '\n' || next === '}') break;
      if (next === '#' && /\s/.test(this.text[this.pos - 1] ?? ' ')) break;
      out += next;
      this.pos++;
    }
    return out.trim();
  }

  private quoted(quote: string): string {
    this.pos++;
    let out = '';
    while (this.pos < this.text.length && this.text[this.pos] !== quote) {
      const char = this.text[this.pos] as string;
      if (char === '\\' && this.pos + 1 < this.text.length) {
        const next = this.text[this.pos + 1] as string;
        out += next === 'n' ? ' ' : next;
        this.pos += 2;
        continue;
      }
      if (char === '\n') break;
      out += char;
      this.pos++;
    }
    this.pos++;
    return out;
  }

  /**
   * A block string (`|md # Title|`, `|||code|||`, `` |`js …`| ``): Markdown or code drawn as
   * text. Its first line stands for the label.
   */
  private blockString(): string {
    const open = /^\|+`*/.exec(this.text.slice(this.pos))?.[0] ?? '|';
    const close = [...open].reverse().join('');
    this.pos += open.length;
    const end = this.text.indexOf(close, this.pos);
    const body = this.text.slice(this.pos, end < 0 ? this.text.length : end);
    for (const char of body) if (char === '\n') this.line++;
    this.pos = end < 0 ? this.text.length : end + close.length;
    const content = body.replace(/^[a-z]+\s/i, '');
    const first = content
      .split('\n')
      .map((l) => l.trim().replace(/^#+\s*/, ''))
      .find((l) => l !== '');
    return first ?? '';
  }

  private skipSpace(newlines: boolean): void {
    while (this.pos < this.text.length) {
      const char = this.text[this.pos] as string;
      if (char === '\n' ? !newlines : !/\s/.test(char)) return;
      this.advance();
    }
  }

  private skipLine(): void {
    while (this.pos < this.text.length && this.text[this.pos] !== '\n') this.pos++;
  }

  private skipBlockComment(): void {
    const end = this.text.indexOf('"""', this.pos + 3);
    const stop = end < 0 ? this.text.length : end + 3;
    for (let i = this.pos; i < stop; i++) if (this.text[i] === '\n') this.line++;
    this.pos = stop;
  }

  private advance(): void {
    if (this.text[this.pos] === '\n') this.line++;
    this.pos++;
  }
}

/** Splits `a."b.c".d` into `a`, `b.c`, `d`, unquoting. */
function splitPath(key: string): string[] {
  const segments: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < key.length; i++) {
    const char = key[i] as string;
    if (char === '\\' && quoted && i + 1 < key.length) {
      current += key[++i];
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === '.' && !quoted) {
      segments.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  segments.push(current.trim());
  return segments.filter((segment) => segment !== '');
}

/** An id from its segments, quoting those with a dot, so that {@link splitPath} undoes it. */
function joinPath(segments: readonly string[]): string {
  return segments
    .map((segment) => (/[."]/.test(segment) ? `"${segment.replaceAll('"', '\\"')}"` : segment))
    .join('.');
}

function parentOf(id: string): string | undefined {
  const segments = splitPath(id);
  return segments.length > 1 ? joinPath(segments.slice(0, -1)) : undefined;
}

function lastSegment(id: string): string {
  return splitPath(id).at(-1) ?? id;
}
