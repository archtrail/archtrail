// Runs in the preview panel, not in the extension host: draws what the extension posts.
import { markSvg } from '../../../viewer/src/svg-diff.js';
import type { ChangeItem, PanelMessage, Picture } from '../page.js';

interface Mermaid {
  initialize(config: Record<string, unknown>): void;
  render(id: string, code: string): Promise<{ svg: string }>;
}
interface VsCodeApi {
  postMessage(message: unknown): void;
}

declare const mermaid: Mermaid;
declare function acquireVsCodeApi(): VsCodeApi;

const STATUS: Record<ChangeItem['status'], string> = {
  added: 'New diagram',
  removed: 'Diagram removed',
  modified: 'Changed',
};

const vscode = acquireVsCodeApi();
const root = document.getElementById('root') as HTMLElement;
let drawings = 0;
/** Each message replaces the panel; a slow render must not overwrite a newer one. */
let generation = 0;

mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral' });

window.addEventListener('message', (event: MessageEvent<PanelMessage>) => {
  void show(event.data);
});
vscode.postMessage({ type: 'ready' });

async function show(message: PanelMessage): Promise<void> {
  const current = ++generation;
  const parts = message.type === 'preview' ? await preview(message) : await changes(message);
  if (current === generation) root.replaceChildren(...parts);
}

async function preview(message: Extract<PanelMessage, { type: 'preview' }>): Promise<Node[]> {
  return [element('h1', message.title), await figure(message.picture)];
}

async function changes(message: Extract<PanelMessage, { type: 'changes' }>): Promise<Node[]> {
  const header = [
    element('h1', message.title),
    element('p', `Compared with ${message.base}`, 'note'),
  ];
  if (message.items.length === 0) {
    return [...header, element('p', 'No diagram in this file changed.', 'note')];
  }
  const sections = await Promise.all(message.items.map(change));
  return [...header, ...sections];
}

async function change(item: ChangeItem): Promise<Node> {
  const section = element('section', undefined, 'change');
  const heading = element('h2', item.title);
  heading.append(element('span', STATUS[item.status], `status ${item.status}`));
  section.append(heading);
  if (item.unsupported) section.append(element('p', item.unsupported, 'note'));
  if (item.lines.length > 0) {
    const list = element('ul', undefined, 'lines');
    for (const line of item.lines) list.append(element('li', line));
    section.append(list);
  } else if (item.status === 'modified' && !item.unsupported) {
    section.append(element('p', 'Layout or styling only: the model is the same.', 'note'));
  }
  const pair = element('div', undefined, 'pair');
  if (item.before) pair.append(await side('Before', item.before));
  if (item.after) pair.append(await side('After', item.after));
  section.append(pair);
  return section;
}

async function side(
  label: string,
  { picture, marks }: NonNullable<ChangeItem['before']>,
): Promise<Node> {
  const box = element('div', undefined, 'side');
  box.append(element('h3', label), await figure(picture, marks));
  return box;
}

async function figure(picture: Picture, marks?: Parameters<typeof markSvg>[1]): Promise<Node> {
  const paper = element('div', undefined, 'paper');
  try {
    let svg = await svgOf(picture);
    if (marks) svg = markSvg(svg, marks, { idPrefix: `archtrail-${drawings}` }).svg;
    paper.innerHTML = svg;
  } catch (error) {
    paper.className = 'paper failed';
    paper.append(element('p', error instanceof Error ? error.message : String(error)));
  }
  return paper;
}

async function svgOf(picture: Picture): Promise<string> {
  if ('error' in picture) throw new Error(picture.error);
  if ('svg' in picture) return picture.svg;
  const { svg } = await mermaid.render(`archtrail-mermaid-${++drawings}`, picture.mermaid);
  return svg;
}

function element(tag: string, text?: string, className?: string): HTMLElement {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
