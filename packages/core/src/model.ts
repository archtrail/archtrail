import { toId } from './parse.js';

/**
 * The element kinds this version writes. The list may grow in a minor release: readers
 * of `architecture.json` treat a kind they do not know as `element`.
 */
export const ELEMENT_KINDS = [
  'person',
  'system',
  'container',
  'component',
  'database',
  'queue',
  'node',
  'boundary',
  'element',
] as const;

/**
 * What an element is. Extractors map each diagram language's shapes and keywords onto
 * this small set; `element` is used when the source says nothing more specific.
 */
export type ElementKind = (typeof ELEMENT_KINDS)[number];

/** A box, participant or actor in a diagram. */
export interface ModelElement {
  /**
   * Identity across diagrams: the normalized label (`toId`). "Payment Service" in one
   * diagram and "payment service" in another share the key `payment-service`.
   */
  key: string;
  /** Label as written in the diagram, without quotes or markup. */
  label: string;
  /** Id used inside the diagram source, when it differs from the label. */
  alias?: string;
  kind: ElementKind;
  /** Key of the enclosing boundary (subgraph, package, system boundary). */
  parent?: string;
  /** Technology, when the diagram states one (C4 `$techn`). */
  technology?: string;
  description?: string;
  /** Line of the source file where the element first appears. */
  line: number;
}

/** An arrow between two elements: a dependency, a call or a message. */
export interface ModelRelation {
  /** Key of the source element. */
  from: string;
  /** Key of the target element. */
  to: string;
  label?: string;
  technology?: string;
  /**
   * A reply in a sequence diagram (a dashed arrow back): the answer to a call, not a
   * dependency of the sender on the receiver.
   */
  reply?: boolean;
  /** Line of the source file where the relation is declared. */
  line: number;
}

/** A statement in a supported diagram that the extractor did not understand. */
export interface SkippedStatement {
  line: number;
  text: string;
  /**
   * The statement may be drawing only, such as a draw.io arrow with an end on no labelled
   * shape: worth a note, not a warning.
   */
  drawing?: boolean;
  /**
   * File the statement is in, relative to the scanned root, when it is a file the diagram
   * includes; `line` is then a line of that file.
   */
  path?: string;
}

/** Elements and relations extracted from one diagram. */
export interface DiagramModel {
  elements: ModelElement[];
  relations: ModelRelation[];
  /** Statements left out of the model; the diagram still renders as written. */
  skipped: SkippedStatement[];
}

/**
 * Result of model extraction. Diagrams outside the supported syntax subset (a Gantt
 * chart, a class diagram) have no model; `reason` says why.
 */
export type ModelResult =
  | { supported: true; model: DiagramModel }
  | { supported: false; reason: string };

export interface Declaration {
  label?: string | undefined;
  kind?: ElementKind | undefined;
  /** Local id of the enclosing boundary. */
  parent?: string | undefined;
  technology?: string | undefined;
  description?: string | undefined;
  line: number;
}

export interface RelationDetails {
  label?: string | undefined;
  technology?: string | undefined;
  reply?: boolean | undefined;
  line: number;
}

type NodeDraft = Declaration & { id: string };
type RelationDraft = RelationDetails & { from: string; to: string };

/**
 * Collects elements by their local id (the id used inside one diagram) and resolves
 * them to label-based keys at the end, once every label is known: a node may be used
 * bare (`a --> b`) before or after it gets a label (`a[Web App]`).
 */
export class ModelBuilder {
  private readonly nodes = new Map<string, NodeDraft>();
  private readonly relations: RelationDraft[] = [];
  private readonly skipped: SkippedStatement[] = [];

  /** Declares an element, or adds what is new to an existing one. Returns the local id. */
  declare(id: string, declaration: Declaration): string {
    const existing = this.nodes.get(id);
    if (!existing) {
      this.nodes.set(id, { id, ...withoutUndefined(declaration) });
      return id;
    }
    if (declaration.label !== undefined) existing.label = declaration.label;
    if (declaration.kind !== undefined) existing.kind = declaration.kind;
    existing.parent ??= declaration.parent;
    existing.technology ??= declaration.technology;
    existing.description ??= declaration.description;
    return id;
  }

  has(id: string): boolean {
    return this.nodes.has(id);
  }

  /** Adds a relation between two local ids, declaring either end if it is new. */
  relate(from: string, to: string, details: RelationDetails): void {
    if (!this.nodes.has(from)) this.declare(from, { line: details.line });
    if (!this.nodes.has(to)) this.declare(to, { line: details.line });
    this.relations.push({ from, to, ...details });
  }

  skip(line: number, text: string, options: { drawing?: boolean } = {}): void {
    this.skipped.push({ line, text: text.trim(), ...(options.drawing && { drawing: true }) });
  }

  build(): DiagramModel {
    const keyOf = new Map<string, string>();
    const elements = new Map<string, ModelElement>();
    const parents = new Map<string, string>();

    for (const node of this.nodes.values()) {
      const label = node.label ?? node.id;
      const key = toId(label);
      keyOf.set(node.id, key);
      if (node.parent !== undefined && !parents.has(key)) parents.set(key, node.parent);
      if (elements.has(key)) continue;
      elements.set(key, {
        key,
        label,
        ...(node.id !== label && { alias: node.id }),
        kind: node.kind ?? 'element',
        ...(node.technology && { technology: node.technology }),
        ...(node.description && { description: node.description }),
        line: node.line,
      });
    }

    for (const [key, parentId] of parents) {
      const parent = keyOf.get(parentId);
      const element = elements.get(key);
      if (parent !== undefined && parent !== key && element) element.parent = parent;
    }

    return {
      elements: [...elements.values()],
      relations: this.relations.map(({ from, to, label, technology, reply, line }) => ({
        from: keyOf.get(from) ?? toId(from),
        to: keyOf.get(to) ?? toId(to),
        ...(label && { label }),
        ...(technology && { technology }),
        ...(reply && { reply: true }),
        line,
      })),
      skipped: this.skipped,
    };
  }
}

/**
 * Turns a label as written in a diagram into plain text: strips surrounding quotes,
 * Markdown-string backticks and HTML, and turns line breaks into spaces.
 */
export function cleanLabel(raw: string): string {
  let text = raw.trim();
  if (/^"[\s\S]*"$/.test(text)) text = text.slice(1, -1).trim();
  if (/^`[\s\S]*`$/.test(text)) {
    // Mermaid Markdown string: drop emphasis markers.
    text = text
      .slice(1, -1)
      .replace(/(\*{1,2}|_{1,2})(\S[\s\S]*?)\1/g, '$2')
      .trim();
  }
  return text
    .replace(/<br\s*\/?>|\\n/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}
