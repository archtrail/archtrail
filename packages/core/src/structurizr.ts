import {
  type ElementKind,
  ModelBuilder,
  type ModelResult,
  type SkippedStatement,
} from './model.js';

/**
 * Structurizr DSL workspaces (`.dsl`): the model (people, software systems, containers,
 * components and their relationships) and the views that show parts of it. archtrail
 * reads a documented subset (docs/guide/reference/supported-syntax.md), draws each view
 * as C4-PlantUML and models what each view shows.
 */

export type StructurizrElementType = 'person' | 'softwareSystem' | 'container' | 'component';

export interface StructurizrElement {
  /**
   * Identifier in the DSL, with its parents' identifiers first (`shop.api`) when the
   * workspace uses hierarchical identifiers. Elements without one get `#1`, `#2`, ...
   */
  id: string;
  type: StructurizrElementType;
  name: string;
  description?: string;
  technology?: string;
  tags: string[];
  /** Id of the enclosing element: the software system of a container, the container of a component. */
  parent?: string;
  /** Line of the declaration, counting from 1. */
  line: number;
}

export interface StructurizrRelationship {
  /** Element ids. */
  from: string;
  to: string;
  description?: string;
  technology?: string;
  line: number;
}

export type StructurizrViewType =
  | 'systemLandscape'
  | 'systemContext'
  | 'container'
  | 'component'
  | 'dynamic';

export interface StructurizrView {
  type: StructurizrViewType;
  key?: string;
  /** Id of the element the view is about: the software system or container. */
  scope?: string;
  title?: string;
  description?: string;
  /** `*` or element ids. */
  include: string[];
  exclude: string[];
  /** Relationships left out with `exclude "a -> b"`; `*` stands for any element. */
  excludeRelationships?: { from: string; to: string }[];
  autoLayout?: 'tb' | 'bt' | 'lr' | 'rl';
  /** The steps of a dynamic view, in order. */
  steps: StructurizrRelationship[];
  /** First and last line of the view's block, counting from 1. */
  start: number;
  end: number;
}

export interface StructurizrWorkspace {
  name?: string;
  elements: StructurizrElement[];
  relationships: StructurizrRelationship[];
  /** The views archtrail draws; deployment, filtered, custom and image views are left out. */
  views: StructurizrView[];
  /** Shapes set by element styles, by tag (lowercase), e.g. `database` → `cylinder`. */
  shapes: ReadonlyMap<string, string>;
  /** Statements archtrail did not understand. */
  skipped: SkippedStatement[];
}

/** A workspace archtrail cannot read at all: no `workspace` block, unbalanced braces. */
export class StructurizrSyntaxError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(`line ${line}: ${message}`);
    this.name = 'StructurizrSyntaxError';
  }
}

interface Statement {
  /** Words and quoted strings; quoted ones are unquoted. */
  tokens: string[];
  /** Which tokens were quoted. */
  quoted: boolean[];
  line: number;
  text: string;
}

const ELEMENT_KEYWORDS: Readonly<Record<string, StructurizrElementType>> = {
  person: 'person',
  softwaresystem: 'softwareSystem',
  container: 'container',
  component: 'component',
};

/** Where each element type may be declared: the type of its parent. */
const PARENT_TYPE: Readonly<Record<StructurizrElementType, StructurizrElementType | undefined>> = {
  person: undefined,
  softwareSystem: undefined,
  container: 'softwareSystem',
  component: 'container',
};

const VIEW_KEYWORDS: Readonly<Record<string, StructurizrViewType>> = {
  systemlandscape: 'systemLandscape',
  systemcontext: 'systemContext',
  container: 'container',
  component: 'component',
  dynamic: 'dynamic',
};

/** Views taking a scope as their first argument. */
const SCOPED_VIEWS = new Set<StructurizrViewType>([
  'systemContext',
  'container',
  'component',
  'dynamic',
]);

/** Blocks read and ignored: they say nothing about elements, relationships or views. */
const IGNORED_BLOCKS = new Set([
  'properties',
  'perspectives',
  'configuration',
  'users',
  'deploymentenvironment',
  'deployment',
  'filtered',
  'custom',
  'image',
  'branding',
  'terminology',
  'animation',
  'healthcheck',
  'instances',
  '!docs',
  '!adrs',
  '!script',
  '!plugin',
  'archetypes',
]);

/** Statements read and ignored. */
const IGNORED_STATEMENTS = new Set([
  'url',
  'properties',
  'perspectives',
  '!docs',
  '!adrs',
  '!impliedrelationships',
  '!plugin',
  '!script',
  'theme',
  'themes',
  'default',
  'name',
  'visibility',
  'scope',
]);

/**
 * Reads a Structurizr DSL workspace.
 *
 * @throws {@link StructurizrSyntaxError} when the text is not a workspace or its braces
 *   do not balance.
 */
export function parseStructurizr(code: string): StructurizrWorkspace {
  return new Parser(code).parse();
}

class Parser {
  private readonly statements: Statement[];
  private readonly elements: StructurizrElement[] = [];
  private readonly byId = new Map<string, StructurizrElement>();
  private readonly pendingRelations: {
    from: string;
    to: string;
    scope: string | undefined;
    statement: Statement;
    description?: string;
    technology?: string;
    target: StructurizrRelationship[];
  }[] = [];
  private readonly relationships: StructurizrRelationship[] = [];
  private readonly views: StructurizrView[] = [];
  private readonly pendingScopes: { view: StructurizrView; ref: string; statement: Statement }[] =
    [];
  private readonly shapes = new Map<string, string>();
  private readonly skipped: SkippedStatement[] = [];
  private hierarchical = false;
  private generated = 0;
  private name: string | undefined;

  constructor(code: string) {
    this.statements = statementsOf(code);
  }

  parse(): StructurizrWorkspace {
    const first = this.statements[0];
    if (first?.tokens[0]?.toLowerCase() !== 'workspace') {
      throw new StructurizrSyntaxError(
        'a Structurizr DSL file starts with `workspace {`',
        first?.line ?? 1,
      );
    }
    if (first.tokens[1]?.toLowerCase() === 'extends' && !first.quoted[1]) {
      throw new StructurizrSyntaxError(
        '`workspace extends`: no base workspace with that path in the diagrams directory (a URL is not read)',
        first.line,
      );
    }
    if (!opensBlock(first)) throw new StructurizrSyntaxError('`workspace` needs a `{`', first.line);
    const args = argsOf(first, 1);
    this.name = args[0];
    const end = this.block(1, (s) => this.workspaceStatement(s));
    if (end !== this.statements.length) {
      throw new StructurizrSyntaxError(
        'text after the end of the workspace',
        this.statements[end]?.line ?? 1,
      );
    }
    this.resolve();
    return {
      ...(this.name && { name: this.name }),
      elements: this.elements,
      relationships: this.relationships,
      views: this.views,
      shapes: this.shapes,
      skipped: this.skipped.sort((a, b) => a.line - b.line),
    };
  }

  /**
   * Reads statements from `index` up to the `}` that closes the current block, handing
   * each one to `visit`, which returns the index of the next statement. Returns the
   * index after the closing brace.
   */
  private block(index: number, visit: (index: number) => number): number {
    let i = index;
    while (i < this.statements.length) {
      const statement = this.statements[i] as Statement;
      if (isClose(statement)) return i + 1;
      i = visit(i);
    }
    const last = this.statements[this.statements.length - 1];
    throw new StructurizrSyntaxError('a block is not closed: a `}` is missing', last?.line ?? 1);
  }

  /** Skips a block that starts at `index`, returning the index after it. */
  private skipBlock(index: number): number {
    return this.block(index + 1, (i) => {
      const statement = this.statements[i] as Statement;
      return opensBlock(statement) ? this.skipBlock(i) : i + 1;
    });
  }

  /** The statement at `index` is not understood: skip it, and its block if it has one. */
  private unknown(index: number): number {
    const statement = this.statements[index] as Statement;
    this.skipped.push({ line: statement.line, text: statement.text });
    return opensBlock(statement) ? this.skipBlock(index) : index + 1;
  }

  private ignore(index: number): number {
    const statement = this.statements[index] as Statement;
    return opensBlock(statement) ? this.skipBlock(index) : index + 1;
  }

  private workspaceStatement(index: number): number {
    const statement = this.statements[index] as Statement;
    const keyword = statement.tokens[0]?.toLowerCase() ?? '';
    if (keyword === 'model' && opensBlock(statement)) {
      return this.block(index + 1, (i) => this.modelStatement(i, undefined, undefined));
    }
    if (keyword === 'views' && opensBlock(statement)) {
      return this.block(index + 1, (i) => this.viewsStatement(i));
    }
    if (keyword === 'name' || keyword === 'description') {
      if (keyword === 'name') this.name = argsOf(statement, 1)[0] ?? this.name;
      return index + 1;
    }
    if (keyword === '!identifiers') return this.identifiers(index);
    return this.common(index);
  }

  /** Statements allowed anywhere: directives and ignored blocks. */
  private common(index: number): number {
    const statement = this.statements[index] as Statement;
    const keyword = statement.tokens[0]?.toLowerCase() ?? '';
    if (keyword === '!identifiers') return this.identifiers(index);
    if (IGNORED_BLOCKS.has(keyword) && opensBlock(statement)) return this.skipBlock(index);
    if (IGNORED_STATEMENTS.has(keyword)) return this.ignore(index);
    return this.unknown(index);
  }

  private identifiers(index: number): number {
    const statement = this.statements[index] as Statement;
    this.hierarchical = statement.tokens[1]?.toLowerCase() === 'hierarchical';
    return index + 1;
  }

  /**
   * A statement in the model, a group, or an element's block.
   *
   * @param parent - The element whose block this is.
   * @param group - Name of the enclosing group, if any; groups do not nest elements.
   */
  private modelStatement(
    index: number,
    parent: StructurizrElement | undefined,
    group: string | undefined,
  ): number {
    const statement = this.statements[index] as Statement;
    const { tokens, quoted } = statement;
    let identifier: string | undefined;
    let at = 0;
    if (tokens[1] === '=' && !quoted[1] && !quoted[0]) {
      identifier = tokens[0];
      at = 2;
    }
    const keyword = quoted[at] ? '' : (tokens[at]?.toLowerCase() ?? '');

    if (tokens[at + 1] === '->' && !quoted[at + 1]) {
      return this.relationship(index, tokens[at] as string, at + 2, parent);
    }
    if (keyword === '->') return this.relationship(index, parent ? 'this' : '', at + 1, parent);

    const type = ELEMENT_KEYWORDS[keyword];
    if (type) {
      if (PARENT_TYPE[type] !== parent?.type) return this.unknown(index);
      return this.element(index, type, identifier, at + 1, parent);
    }
    if (keyword === 'group' && opensBlock(statement)) {
      const name = argsOf(statement, at + 1)[0] ?? group;
      return this.block(index + 1, (i) => this.modelStatement(i, parent, name));
    }
    if (keyword === 'enterprise' && opensBlock(statement) && !parent) {
      return this.block(index + 1, (i) => this.modelStatement(i, parent, group));
    }
    // `!extend` and `!ref` are older names of `!element`.
    if (
      (keyword === '!element' || keyword === '!extend' || keyword === '!ref') &&
      opensBlock(statement)
    ) {
      const ref = tokens[at + 1] ?? '';
      const existing = this.lookup(ref, parent?.id);
      if (!existing) return this.unknown(index);
      return this.block(index + 1, (i) => this.modelStatement(i, existing, undefined));
    }
    if (parent && (keyword === 'description' || keyword === 'technology')) {
      const value = argsOf(statement, at + 1)[0];
      if (value !== undefined) parent[keyword] = value;
      return index + 1;
    }
    // `tag` is accepted by Structurizr as well, and written in the wild.
    if (parent && (keyword === 'tags' || keyword === 'tag')) {
      parent.tags.push(...argsOf(statement, at + 1).flatMap(splitTags));
      return index + 1;
    }
    if (keyword === '!include') return this.unknown(index);
    // Named like elements (`live = deploymentEnvironment "Live" {`), ignored all the same.
    if (identifier && IGNORED_BLOCKS.has(keyword) && opensBlock(statement)) {
      return this.skipBlock(index);
    }
    return this.common(index);
  }

  private element(
    index: number,
    type: StructurizrElementType,
    identifier: string | undefined,
    from: number,
    parent: StructurizrElement | undefined,
  ): number {
    const statement = this.statements[index] as Statement;
    const args = argsOf(statement, from);
    const name = args[0];
    if (name === undefined) return this.unknown(index);
    const technical = type === 'container' || type === 'component';
    const description = args[1];
    const technology = technical ? args[2] : undefined;
    const tags = (technical ? args[3] : args[2]) ?? '';
    const local = identifier ?? `#${++this.generated}`;
    const id = identifier && this.hierarchical && parent ? `${parent.id}.${identifier}` : local;
    const element: StructurizrElement = {
      id,
      type,
      name,
      ...(description && { description }),
      ...(technology && { technology }),
      tags: splitTags(tags),
      ...(parent && { parent: parent.id }),
      line: statement.line,
    };
    this.elements.push(element);
    this.byId.set(id, element);
    if (!opensBlock(statement)) return index + 1;
    return this.block(index + 1, (i) => this.modelStatement(i, element, undefined));
  }

  private relationship(
    index: number,
    from: string,
    at: number,
    parent: StructurizrElement | undefined,
  ): number {
    const statement = this.statements[index] as Statement;
    const to = statement.tokens[at];
    if (!from || to === undefined || statement.quoted[at]) return this.unknown(index);
    const [description, technology] = argsOf(statement, at + 1);
    this.pendingRelations.push({
      from,
      to,
      scope: parent?.id,
      statement,
      ...(description && { description }),
      ...(technology && { technology }),
      target: this.relationships,
    });
    // A relationship's block holds tags, url and properties: nothing archtrail reads.
    return opensBlock(statement) ? this.skipBlock(index) : index + 1;
  }

  private viewsStatement(index: number): number {
    const statement = this.statements[index] as Statement;
    const keyword = statement.tokens[0]?.toLowerCase() ?? '';
    const type = VIEW_KEYWORDS[keyword];
    if (type && opensBlock(statement)) return this.view(index, type);
    if (keyword === 'styles' && opensBlock(statement)) {
      return this.block(index + 1, (i) => this.styleStatement(i));
    }
    return this.common(index);
  }

  private view(index: number, type: StructurizrViewType): number {
    const statement = this.statements[index] as Statement;
    const scoped = SCOPED_VIEWS.has(type);
    const args = argsOf(statement, 1);
    const scopeRef = scoped ? statement.tokens[1] : undefined;
    const rest = scoped ? args.slice(1) : args;
    const view: StructurizrView = {
      type,
      ...(rest[0] && { key: rest[0] }),
      ...(rest[1] && { description: rest[1] }),
      include: [],
      exclude: [],
      steps: [],
      start: statement.line,
      end: statement.line,
    };
    if (scoped) {
      if (scopeRef === undefined) return this.unknown(index);
      if (!(type === 'dynamic' && scopeRef === '*')) {
        this.pendingScopes.push({ view, ref: scopeRef, statement });
      }
    }
    const next = this.block(index + 1, (i) => this.viewStatement(i, view));
    view.end = this.statements[next - 1]?.line ?? statement.line;
    this.views.push(view);
    return next;
  }

  private viewStatement(index: number, view: StructurizrView): number {
    const statement = this.statements[index] as Statement;
    const { tokens, quoted } = statement;
    const keyword = quoted[0] ? '' : (tokens[0]?.toLowerCase() ?? '');
    if (keyword === 'include' || keyword === 'exclude') {
      const pair = /^\s*([^\s>=]+?)\s*->\s*([^\s>=]+?)\s*$/.exec(tokens.slice(1).join(' '));
      if (keyword === 'exclude' && pair?.[1] && pair[2]) {
        view.excludeRelationships = [
          ...(view.excludeRelationships ?? []),
          { from: pair[1], to: pair[2] },
        ];
        return index + 1;
      }
      for (const [position, token] of tokens.slice(1).entries()) {
        if (/==|->|\bis\b/.test(token) || quoted[position + 1]) {
          // Expressions (`element.tag==X`, `a->b`) select by rule: not read.
          this.skipped.push({ line: statement.line, text: statement.text });
          return index + 1;
        }
      }
      view[keyword].push(...tokens.slice(1));
      return index + 1;
    }
    if (keyword === 'autolayout') {
      const direction = tokens[1]?.toLowerCase();
      view.autoLayout =
        direction === 'bt' || direction === 'lr' || direction === 'rl' ? direction : 'tb';
      return index + 1;
    }
    if (keyword === 'title' || keyword === 'description') {
      const value = argsOf(statement, 1)[0];
      if (value !== undefined) view[keyword] = value;
      return index + 1;
    }
    if (view.type === 'dynamic') {
      if (tokens[1] === '->' && !quoted[1]) {
        const [description, technology] = argsOf(statement, 3);
        this.pendingRelations.push({
          from: tokens[0] as string,
          to: tokens[2] ?? '',
          scope: undefined,
          statement,
          ...(description && { description }),
          ...(technology && { technology }),
          target: view.steps,
        });
        return index + 1;
      }
      // Parallel sequences: `{` ... `}` around steps.
      if (tokens.length === 1 && tokens[0] === '{') {
        return this.block(index + 1, (i) => this.viewStatement(i, view));
      }
    }
    return this.common(index);
  }

  private styleStatement(index: number): number {
    const statement = this.statements[index] as Statement;
    if (statement.tokens[0]?.toLowerCase() === 'element' && opensBlock(statement)) {
      const tag = argsOf(statement, 1)[0]?.toLowerCase();
      return this.block(index + 1, (i) => {
        const inner = this.statements[i] as Statement;
        const shape = inner.tokens[1]?.toLowerCase();
        if (tag && inner.tokens[0]?.toLowerCase() === 'shape' && shape) this.shapes.set(tag, shape);
        return this.ignore(i);
      });
    }
    return this.ignore(index);
  }

  /** Resolves relationship ends and view scopes once every element is known. */
  private resolve(): void {
    for (const pending of this.pendingRelations) {
      const from = this.endpoint(pending.from, pending.scope);
      const to = this.endpoint(pending.to, pending.scope);
      if (!from || !to) {
        this.skipped.push({ line: pending.statement.line, text: pending.statement.text });
        continue;
      }
      pending.target.push({
        from: from.id,
        to: to.id,
        ...(pending.description && { description: pending.description }),
        ...(pending.technology && { technology: pending.technology }),
        line: pending.statement.line,
      });
    }
    for (const { view, ref, statement } of this.pendingScopes) {
      const scope = this.lookup(ref, undefined);
      if (scope) view.scope = scope.id;
      else this.skipped.push({ line: statement.line, text: statement.text });
    }
    // Steps were collected in source order per view; relationships across the file.
    for (const view of this.views) view.steps.sort((a, b) => a.line - b.line);
  }

  /** One end of a relationship: `this` is the element whose block holds it. */
  private endpoint(ref: string, scope: string | undefined): StructurizrElement | undefined {
    if (ref === 'this') return scope === undefined ? undefined : this.byId.get(scope);
    return this.lookup(ref, scope);
  }

  /**
   * An element by the identifier written in the DSL. With hierarchical identifiers, a
   * short identifier inside an element's block is tried against that element's children
   * first, then against its parents'.
   */
  private lookup(ref: string, scope: string | undefined): StructurizrElement | undefined {
    if (ref.startsWith('#')) return undefined;
    let prefix = scope;
    while (prefix !== undefined) {
      const found = this.byId.get(`${prefix}.${ref}`);
      if (found) return found;
      prefix = this.byId.get(prefix)?.parent;
    }
    return this.byId.get(ref);
  }
}

/** Splits the code into statements: one per line, comments and blank lines left out. */
function statementsOf(code: string): Statement[] {
  const statements: Statement[] = [];
  const constants = new Map<string, string>();
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  let inComment = false;
  let pending: { text: string; line: number } | undefined;
  // A text block: """ opens it, and the next line with """ closes it.
  let block: { text: string; line: number } | undefined;

  for (const [index, raw] of lines.entries()) {
    if (block) {
      block.text += `\n${raw}`;
      if (!raw.includes('"""')) continue;
      const { text, line } = block;
      block = undefined;
      pushStatement(text.trim(), line);
      continue;
    }
    let text = raw;
    if (inComment) {
      const close = text.indexOf('*/');
      if (close < 0) continue;
      inComment = false;
      text = text.slice(close + 2);
    }
    let trimmed = text.trim();
    if (trimmed.startsWith('/*')) {
      const close = trimmed.indexOf('*/', 2);
      if (close < 0) {
        inComment = true;
        continue;
      }
      trimmed = trimmed.slice(close + 2).trim();
    }
    if (pending) {
      trimmed = `${pending.text} ${trimmed}`;
    }
    const line = pending?.line ?? index + 1;
    pending = undefined;
    if (trimmed.endsWith('\\')) {
      pending = { text: trimmed.slice(0, -1).trim(), line };
      continue;
    }
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;
    if (countOf(trimmed, '"""') % 2 === 1) {
      block = { text: trimmed, line };
      continue;
    }
    pushStatement(trimmed, line);
  }
  return statements;

  function pushStatement(trimmed: string, line: number): void {
    const substituted = trimmed.replace(
      /\$\{(\w+)\}/g,
      (match, name: string) => constants.get(name) ?? match,
    );
    const { tokens, quoted } = tokenize(substituted);
    const directive = tokens[0]?.toLowerCase();
    if (
      (directive === '!const' || directive === '!constant' || directive === '!var') &&
      tokens[1]
    ) {
      constants.set(tokens[1], tokens[2] ?? '');
      return;
    }
    // `} {`-style lines do not occur in the DSL; a lone `}` is its own statement.
    statements.push({ tokens, quoted, line, text: substituted });
  }
}

function countOf(text: string, part: string): number {
  return text.split(part).length - 1;
}

function tokenize(text: string): { tokens: string[]; quoted: boolean[] } {
  const tokens: string[] = [];
  const quoted: boolean[] = [];
  let i = 0;
  while (i < text.length) {
    const char = text[i] as string;
    if (/\s/.test(char)) {
      i++;
      continue;
    }
    if (text.startsWith('"""', i)) {
      const close = text.indexOf('"""', i + 3);
      const end = close < 0 ? text.length : close;
      // Indentation and the blank first and last lines are layout, not text.
      const lines = text.slice(i + 3, end).split('\n');
      tokens.push(
        lines
          .map((line) => line.trim())
          .join('\n')
          .trim(),
      );
      quoted.push(true);
      i = end + 3;
      continue;
    }
    if (char === '"') {
      let value = '';
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < text.length) {
          const next = text[i + 1] as string;
          value += next === 'n' ? '\n' : next;
          i += 2;
          continue;
        }
        value += text[i];
        i++;
      }
      i++;
      tokens.push(value);
      quoted.push(true);
      continue;
    }
    // `a --https-> b`: a relationship with an archetype, read as `->`.
    const archetype = /^--[\w.-]+->/.exec(text.slice(i));
    if (archetype) {
      tokens.push('->');
      quoted.push(false);
      i += archetype[0].length;
      continue;
    }
    if (text.startsWith('->', i)) {
      tokens.push('->');
      quoted.push(false);
      i += 2;
      continue;
    }
    let j = i;
    while (
      j < text.length &&
      !/\s/.test(text[j] as string) &&
      text[j] !== '"' &&
      !text.startsWith('->', j)
    )
      j++;
    tokens.push(text.slice(i, j));
    quoted.push(false);
    i = j;
  }
  return { tokens, quoted };
}

function opensBlock(statement: Statement): boolean {
  const last = statement.tokens.length - 1;
  return last >= 0 && statement.tokens[last] === '{' && !statement.quoted[last];
}

function isClose(statement: Statement): boolean {
  return statement.tokens.length === 1 && statement.tokens[0] === '}' && !statement.quoted[0];
}

/** The arguments of a statement from token `from`, without a trailing `{`. */
function argsOf(statement: Statement, from: number): string[] {
  const end = opensBlock(statement) ? statement.tokens.length - 1 : statement.tokens.length;
  return statement.tokens.slice(from, end);
}

function splitTags(value: string): string[] {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '');
}

/** What one view shows. */
export interface StructurizrViewContent {
  type: StructurizrViewType;
  title: string;
  /** The software system of a container view, the container of a component view: drawn as a frame. */
  boundary?: StructurizrElement;
  /** Elements drawn, in the order of the model. */
  elements: StructurizrElement[];
  /** Relationships drawn, between drawn elements; the steps, in order, for a dynamic view. */
  relationships: StructurizrRelationship[];
  autoLayout?: StructurizrView['autoLayout'];
}

const VIEW_TITLES: Readonly<Record<StructurizrViewType, string>> = {
  systemLandscape: 'System Landscape',
  systemContext: 'System Context',
  container: 'Container',
  component: 'Component',
  dynamic: 'Dynamic',
};

/** The view a workspace without views gets: every person and software system. */
const LANDSCAPE: StructurizrView = {
  type: 'systemLandscape',
  include: ['*'],
  exclude: [],
  steps: [],
  start: 0,
  end: 0,
};

/** A view's title: its own, else Structurizr's (`[Container] Online Shop`). */
export function structurizrViewTitle(
  workspace: StructurizrWorkspace,
  view: StructurizrView,
): string {
  if (view.title) return view.title;
  const scope = view.scope ? workspace.elements.find((e) => e.id === view.scope) : undefined;
  return scope ? `[${VIEW_TITLES[view.type]}] ${scope.name}` : `[${VIEW_TITLES[view.type]}]`;
}

/**
 * Works out what a view shows, as Structurizr does for `include *`: the elements in its
 * scope and those directly connected to them, with relationships between elements that
 * are not drawn moved up to the nearest drawn parent (a container's relationship becomes
 * its software system's).
 *
 * @param view - A view of `workspace`; omitted, the system landscape.
 */
export function resolveStructurizrView(
  workspace: StructurizrWorkspace,
  view: StructurizrView = LANDSCAPE,
): StructurizrViewContent {
  const byId = new Map(workspace.elements.map((element) => [element.id, element]));
  const ancestors = (id: string): string[] => {
    const chain: string[] = [];
    for (
      let current = byId.get(id);
      current;
      current = current.parent ? byId.get(current.parent) : undefined
    ) {
      chain.push(current.id);
    }
    return chain;
  };
  const top = (id: string): string => ancestors(id).at(-1) ?? id;
  const scope = view.scope ? byId.get(view.scope) : undefined;
  const title = structurizrViewTitle(workspace, view);
  const common = {
    type: view.type,
    title,
    ...(view.autoLayout && { autoLayout: view.autoLayout }),
  };

  if (view.type === 'dynamic') {
    const ids = new Set(view.steps.flatMap((step) => [step.from, step.to]));
    const elements = workspace.elements.filter((element) => ids.has(element.id));
    const framed = scope && elements.some((element) => element.parent === scope.id);
    const relationships = view.steps.map((step) => {
      const known = workspace.relationships.find((r) => r.from === step.from && r.to === step.to);
      return {
        ...step,
        ...(!step.description && known?.description && { description: known.description }),
        ...(!step.technology && known?.technology && { technology: known.technology }),
      };
    });
    return { ...common, ...(framed && { boundary: scope }), elements, relationships };
  }

  const shown = new Set<string>();
  const inside = (id: string, container: string) => ancestors(id).includes(container);
  if (view.include.includes('*')) {
    if (view.type === 'systemLandscape') {
      for (const element of workspace.elements) if (!element.parent) shown.add(element.id);
    } else if (scope) {
      const level = view.type === 'systemContext' ? 0 : view.type === 'container' ? 1 : 2;
      // Inside the scope: the scope itself (context), or its children (container, component).
      if (level === 0) shown.add(scope.id);
      else
        for (const element of workspace.elements)
          if (element.parent === scope.id) shown.add(element.id);
      const system = top(scope.id);
      for (const relationship of workspace.relationships) {
        for (const [near, far] of [
          [relationship.from, relationship.to],
          [relationship.to, relationship.from],
        ] as const) {
          // Beyond the context view, what counts is a connection to the scope's
          // children: the scope's own relationships are drawn one level up.
          if (!inside(near, scope.id) || inside(far, scope.id)) continue;
          if (level > 0 && near === scope.id) continue;
          // Outside the scope, the nearest level drawn: containers of the same software
          // system in a component view, software systems and people otherwise.
          const chain = ancestors(far).reverse();
          const sameSystem = level === 2 && chain[0] === system;
          shown.add((sameSystem ? chain[1] : chain[0]) ?? far);
        }
      }
    }
  }
  for (const id of view.include) if (byId.has(id)) shown.add(id);
  for (const id of view.exclude) shown.delete(id);
  if (scope && view.type !== 'systemContext') shown.delete(scope.id);

  const nearestShown = (id: string) => ancestors(id).find((candidate) => shown.has(candidate));
  const relationships: StructurizrRelationship[] = [];
  const byPair = new Map<string, { relationship: StructurizrRelationship; exact: boolean }>();
  const matches = (pattern: string, ...ids: string[]) => pattern === '*' || ids.includes(pattern);
  for (const relationship of workspace.relationships) {
    const from = nearestShown(relationship.from);
    const to = nearestShown(relationship.to);
    if (!from || !to || from === to) continue;
    if (
      view.excludeRelationships?.some(
        (excluded) =>
          matches(excluded.from, relationship.from, from) &&
          matches(excluded.to, relationship.to, to),
      )
    ) {
      continue;
    }
    const exact = from === relationship.from && to === relationship.to;
    const pair = `${from}\u0000${to}`;
    const existing = byPair.get(pair);
    if (existing && (existing.exact || !exact)) continue;
    const drawn = { ...relationship, from, to };
    if (existing) relationships.splice(relationships.indexOf(existing.relationship), 1, drawn);
    else relationships.push(drawn);
    byPair.set(pair, { relationship: drawn, exact });
  }

  const framed = scope && (view.type === 'container' || view.type === 'component');
  return {
    ...common,
    ...(framed && { boundary: scope }),
    elements: workspace.elements.filter((element) => shown.has(element.id)),
    relationships,
  };
}

/** person, system, container or component; a database or queue when its style's shape says so. */
export function structurizrKind(
  workspace: StructurizrWorkspace,
  element: StructurizrElement,
): ElementKind {
  if (element.type === 'person') return 'person';
  const shapes = element.tags.map((tag) => workspace.shapes.get(tag.toLowerCase()));
  if (shapes.includes('cylinder')) return 'database';
  if (shapes.includes('pipe')) return 'queue';
  const tags = element.tags.map((tag) => tag.toLowerCase());
  if (tags.includes('database')) return 'database';
  if (tags.some((tag) => tag === 'queue' || tag === 'message bus' || tag === 'topic'))
    return 'queue';
  return element.type === 'softwareSystem' ? 'system' : element.type;
}

/**
 * Whether the file is a workspace (it starts with `workspace`), not a fragment that a
 * workspace pulls in with `!include`: a model, views or styles on their own.
 */
export function isStructurizrWorkspace(code: string): boolean {
  return statementsOf(code)[0]?.tokens[0]?.toLowerCase() === 'workspace';
}

/** The views of a workspace and the lines each one spans, for splitting a file into diagrams. */
export function structurizrViews(
  code: string,
): { key?: string; title: string; start: number; end: number }[] {
  const workspace = parseStructurizr(code);
  const titles = workspace.views.map((view) => structurizrViewTitle(workspace, view));
  return workspace.views.map((view, index) => {
    const title = titles[index] as string;
    // Two untitled views of one scope (two dynamic views of a system) would share
    // Structurizr's default title, which the author never wrote and cannot see.
    const shared = !view.title && titles.filter((other) => other === title).length > 1;
    return {
      ...(view.key && { key: view.key }),
      title: shared ? `${title} (${view.key ?? index + 1})` : title,
      start: view.start,
      end: view.end,
    };
  });
}

/** The view a diagram's code draws: its only view, or the system landscape when it has none. */
function viewOf(workspace: StructurizrWorkspace): StructurizrView | undefined {
  return workspace.views[0];
}

/**
 * Elements and relationships of the view a diagram's code draws (see
 * {@link structurizrViews}): the elements it shows and the relationships between them.
 */
export function extractStructurizrModel(code: string, firstLine = 1): ModelResult {
  let workspace: StructurizrWorkspace;
  try {
    workspace = parseStructurizr(code);
  } catch (error) {
    return { supported: false, reason: (error as Error).message };
  }
  const at = (line: number) => firstLine + line - 1;
  const content = resolveStructurizrView(workspace, viewOf(workspace));
  const builder = new ModelBuilder();
  const drawn = new Set([
    ...content.elements.map((e) => e.id),
    ...(content.boundary ? [content.boundary.id] : []),
  ]);
  const declare = (element: StructurizrElement) =>
    builder.declare(element.id, {
      label: element.name,
      kind: structurizrKind(workspace, element),
      parent: element.parent && drawn.has(element.parent) ? element.parent : undefined,
      technology: element.technology,
      description: element.description,
      line: at(element.line),
    });
  if (content.boundary) declare(content.boundary);
  for (const element of content.elements) declare(element);
  for (const relationship of content.relationships) {
    builder.relate(relationship.from, relationship.to, {
      label: relationship.description,
      technology: relationship.technology,
      line: at(relationship.line),
    });
  }
  for (const { line, text } of workspace.skipped) builder.skip(at(line), text);
  return { supported: true, model: builder.build() };
}

const C4_LIBRARIES: Readonly<Record<StructurizrViewType, string>> = {
  systemLandscape: 'C4_Context',
  systemContext: 'C4_Context',
  container: 'C4_Container',
  component: 'C4_Component',
  dynamic: 'C4_Dynamic',
};

/**
 * The C4-PlantUML diagram for the view a diagram's code draws: archtrail renders
 * Structurizr views with the PlantUML renderer it already has (a local jar or Kroki).
 *
 * @throws {@link StructurizrSyntaxError} when the code cannot be read.
 */
export function structurizrToPlantuml(code: string): string {
  const workspace = parseStructurizr(code);
  const content = resolveStructurizrView(workspace, viewOf(workspace));
  const aliases = new Map<string, string>();
  const aliasOf = (id: string): string => {
    let alias = aliases.get(id);
    if (alias === undefined) {
      const base = id.startsWith('#')
        ? `element_${id.slice(1)}`
        : id.replace(/[^A-Za-z0-9_]/g, '_');
      alias = /^[A-Za-z_]/.test(base) ? base : `e_${base}`;
      while ([...aliases.values()].includes(alias)) alias = `${alias}_`;
      aliases.set(id, alias);
    }
    return alias;
  };

  const lines = ['@startuml', `!include <C4/${C4_LIBRARIES[content.type]}>`];
  if (content.autoLayout === 'lr' || content.autoLayout === 'rl') lines.push('LAYOUT_LEFT_RIGHT()');
  else lines.push('LAYOUT_TOP_DOWN()');
  lines.push(`title ${content.title.replace(/\n/g, ' ')}`, '');

  const box = (element: StructurizrElement, indent: string): string => {
    const kind = structurizrKind(workspace, element);
    const external = element.tags.some((tag) => tag.toLowerCase() === 'external') ? '_Ext' : '';
    const suffix = kind === 'database' ? 'Db' : kind === 'queue' ? 'Queue' : '';
    const alias = aliasOf(element.id);
    const name = quote(element.name);
    const description = quote(element.description ?? '');
    switch (element.type) {
      case 'person':
        return `${indent}Person${external}(${alias}, ${name}, ${description})`;
      case 'softwareSystem':
        return `${indent}System${suffix}${external}(${alias}, ${name}, ${description})`;
      case 'container':
        return `${indent}Container${suffix}${external}(${alias}, ${name}, ${quote(element.technology ?? '')}, ${description})`;
      case 'component':
        return `${indent}Component${suffix}${external}(${alias}, ${name}, ${quote(element.technology ?? '')}, ${description})`;
    }
  };

  const boundary = content.boundary;
  const framed = boundary ? content.elements.filter((e) => e.parent === boundary.id) : [];
  for (const element of content.elements)
    if (!framed.includes(element)) lines.push(box(element, ''));
  if (boundary) {
    const macro = boundary.type === 'container' ? 'Container_Boundary' : 'System_Boundary';
    lines.push(`${macro}(${aliasOf(boundary.id)}, ${quote(boundary.name)}) {`);
    for (const element of framed) lines.push(box(element, '  '));
    lines.push('}');
  }
  lines.push('');
  for (const relationship of content.relationships) {
    const technology = relationship.technology ? `, ${quote(relationship.technology)}` : '';
    lines.push(
      `Rel(${aliasOf(relationship.from)}, ${aliasOf(relationship.to)}, ${quote(relationship.description ?? '')}${technology})`,
    );
  }
  lines.push('@enduml');
  return lines.join('\n');
}

/** A C4-PlantUML macro argument: double quotes are not escapable there. */
function quote(value: string): string {
  return `"${value.replace(/"/g, "'").replace(/\n/g, '\\n')}"`;
}
