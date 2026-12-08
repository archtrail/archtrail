import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { type ChangeSide, fileChanges } from './changes.js';
import { diagramAt, diagramsOf, isDiagramFile } from './diagrams.js';
import { readBaseFile } from './git.js';
import { type ChangeItem, type PanelMessage, type Picture, pageHtml } from './page.js';
import { problemsOf } from './problems.js';
import { Renderers } from './render.js';

const DEBOUNCE_MS = 300;

export function activate(context: vscode.ExtensionContext): void {
  const problems = vscode.languages.createDiagnosticCollection('archtrail');
  let renderers = createRenderers();
  const panel = new Panel(context.extensionUri);

  const check = (document: vscode.TextDocument) => {
    if (!isDiagram(document)) return;
    if (!setting('validateOnSave', true)) {
      problems.delete(document.uri);
      return;
    }
    problems.set(document.uri, diagnosticsOf(document));
  };

  const updateContext = (editor: vscode.TextEditor | undefined) =>
    vscode.commands.executeCommand(
      'setContext',
      'archtrail.isDiagram',
      editor !== undefined && isDiagram(editor.document),
    );

  let timer: NodeJS.Timeout | undefined;
  const refreshSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void panel.refresh(renderers), DEBOUNCE_MS);
  };

  context.subscriptions.push(
    problems,
    panel,
    { dispose: () => clearTimeout(timer) },
    vscode.commands.registerCommand('archtrail.preview', () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !isDiagram(editor.document)) {
        void vscode.window.showInformationMessage('Open a diagram file to preview it.');
        return;
      }
      void panel.show('preview', editor, renderers);
    }),
    vscode.commands.registerCommand('archtrail.diff', () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !isDiagram(editor.document)) {
        void vscode.window.showInformationMessage('Open a diagram file to see what changed in it.');
        return;
      }
      void panel.show('changes', editor, renderers);
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      void updateContext(editor);
      if (editor && isDiagram(editor.document) && panel.follow(editor)) refreshSoon();
    }),
    vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => {
      if (panel.isShowing(textEditor.document) && panel.follow(textEditor)) refreshSoon();
    }),
    vscode.workspace.onDidChangeTextDocument(({ document }) => {
      if (panel.isShowing(document)) refreshSoon();
    }),
    vscode.workspace.onDidOpenTextDocument(check),
    vscode.workspace.onDidSaveTextDocument(check),
    vscode.workspace.onDidCloseTextDocument((document) => problems.delete(document.uri)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('archtrail')) return;
      renderers = createRenderers();
      for (const document of vscode.workspace.textDocuments) check(document);
      void panel.refresh(renderers);
    }),
  );

  for (const document of vscode.workspace.textDocuments) check(document);
  void updateContext(vscode.window.activeTextEditor);
}

export function deactivate(): void {}

/** The preview panel: one, beside the editor, following the diagram being edited. */
class Panel implements vscode.Disposable {
  #panel: vscode.WebviewPanel | undefined;
  #mode: 'preview' | 'changes' = 'preview';
  #editor: vscode.TextEditor | undefined;
  #ready = false;
  #pending: PanelMessage | undefined;
  /** Id of the diagram shown in preview mode, to redraw only when the cursor leaves it. */
  #shown: string | undefined;

  constructor(private readonly extensionUri: vscode.Uri) {}

  isShowing(document: vscode.TextDocument): boolean {
    return this.#panel !== undefined && this.#editor?.document === document;
  }

  /** Points the panel at another editor, or at another diagram of the same file. */
  follow(editor: vscode.TextEditor): boolean {
    if (!this.#panel) return false;
    if (this.#editor !== editor) {
      this.#editor = editor;
      return true;
    }
    return this.#mode === 'preview' && this.#diagram(editor)?.id !== this.#shown;
  }

  async show(mode: 'preview' | 'changes', editor: vscode.TextEditor, renderers: Renderers) {
    this.#mode = mode;
    this.#editor = editor;
    this.#shown = undefined;
    if (this.#panel) this.#panel.reveal(vscode.ViewColumn.Beside, true);
    else this.#open();
    await this.refresh(renderers);
  }

  async refresh(renderers: Renderers): Promise<void> {
    const editor = this.#editor;
    if (!this.#panel || !editor || editor.document.isClosed) return;
    const message =
      this.#mode === 'preview'
        ? await this.#preview(editor, renderers)
        : await this.#changes(editor, renderers);
    // The editor may have changed while drawing; a newer refresh will post its own.
    if (message && this.#editor === editor) this.#post(message);
  }

  dispose(): void {
    this.#panel?.dispose();
  }

  #diagram(editor: vscode.TextEditor) {
    return diagramAt(diagramsFor(editor.document), editor.selection.active.line + 1);
  }

  async #preview(editor: vscode.TextEditor, renderers: Renderers): Promise<PanelMessage> {
    const diagram = this.#diagram(editor);
    this.#shown = diagram?.id;
    if (!diagram) {
      return { type: 'preview', title: fileName(editor), picture: { error: 'No diagram here.' } };
    }
    this.#setTitle(`Preview: ${diagram.title}`);
    return {
      type: 'preview',
      title: diagram.title,
      picture: await draw(renderers, diagram.format, diagram.code),
    };
  }

  async #changes(
    editor: vscode.TextEditor,
    renderers: Renderers,
  ): Promise<PanelMessage | undefined> {
    const document = editor.document;
    this.#setTitle(`Changes: ${fileName(editor)}`);
    let base: Awaited<ReturnType<typeof readBaseFile>>;
    try {
      base = await readBaseFile(document.uri.fsPath, setting('baseRef', ''));
    } catch (error) {
      void vscode.window.showWarningMessage(messageOf(error));
      return undefined;
    }
    const changes = fileChanges(relativePath(document), base.text, document.getText());
    const items = await Promise.all(
      changes.map(async (change): Promise<ChangeItem> => {
        const side = async (drawn: ChangeSide | undefined) =>
          drawn && {
            picture: await draw(renderers, change.format, drawn.code),
            marks: drawn.marks,
          };
        const [before, after] = await Promise.all([side(change.before), side(change.after)]);
        return {
          title: change.title,
          status: change.status,
          lines: change.lines,
          ...(change.unsupported !== undefined && { unsupported: change.unsupported }),
          ...(before && { before }),
          ...(after && { after }),
        };
      }),
    );
    return { type: 'changes', title: fileName(editor), base: base.base, items };
  }

  #open(): void {
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
    const panel = vscode.window.createWebviewPanel(
      'archtrail.preview',
      'archtrail',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, localResourceRoots: [media, dist], retainContextWhenHidden: true },
    );
    const webview = panel.webview;
    webview.html = pageHtml(
      {
        cspSource: webview.cspSource,
        script: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'webview.js')).toString(),
        mermaid: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'mermaid.min.js')).toString(),
        style: webview.asWebviewUri(vscode.Uri.joinPath(media, 'panel.css')).toString(),
      },
      randomBytes(16).toString('base64'),
    );
    webview.onDidReceiveMessage((message: { type?: string }) => {
      if (message.type !== 'ready') return;
      this.#ready = true;
      if (this.#pending) void webview.postMessage(this.#pending);
      this.#pending = undefined;
    });
    panel.onDidDispose(() => {
      this.#panel = undefined;
      this.#editor = undefined;
      this.#ready = false;
      this.#pending = undefined;
    });
    this.#panel = panel;
  }

  #post(message: PanelMessage): void {
    if (this.#ready) void this.#panel?.webview.postMessage(message);
    else this.#pending = message;
  }

  #setTitle(title: string): void {
    if (this.#panel) this.#panel.title = title;
  }
}

async function draw(
  renderers: Renderers,
  format: Parameters<Renderers['draw']>[0],
  code: string,
): Promise<Picture> {
  try {
    return await renderers.draw(format, code);
  } catch (error) {
    return { error: messageOf(error) };
  }
}

function diagnosticsOf(document: vscode.TextDocument): vscode.Diagnostic[] {
  return problemsOf(diagramsFor(document)).map((problem) => {
    const line = Math.min(problem.line, Math.max(0, document.lineCount - 1));
    const diagnostic = new vscode.Diagnostic(
      document.lineAt(line).range,
      problem.message,
      problem.severity === 'error'
        ? vscode.DiagnosticSeverity.Error
        : problem.severity === 'warning'
          ? vscode.DiagnosticSeverity.Warning
          : vscode.DiagnosticSeverity.Information,
    );
    diagnostic.source = 'archtrail';
    diagnostic.code = problem.rule;
    return diagnostic;
  });
}

function diagramsFor(document: vscode.TextDocument) {
  return diagramsOf(relativePath(document), document.getText());
}

/** A file with diagrams in it: Markdown files count only when they have some. */
function isDiagram(document: vscode.TextDocument): boolean {
  return (
    document.uri.scheme === 'file' &&
    isDiagramFile(document.uri.fsPath) &&
    diagramsFor(document).length > 0
  );
}

function relativePath(document: vscode.TextDocument): string {
  return vscode.workspace.asRelativePath(document.uri, false);
}

function fileName(editor: vscode.TextEditor): string {
  return editor.document.uri.path.split('/').pop() ?? 'diagram';
}

function createRenderers(): Renderers {
  const folder = vscode.workspace.workspaceFolders?.[0];
  return new Renderers({
    plantumlJar: setting('plantumlJar', ''),
    javaPath: setting('javaPath', 'java'),
    krokiUrl: setting('krokiUrl', ''),
    allowPublicServer: setting('allowPublicServer', false),
    d2Path: setting('d2Path', 'd2'),
    includeRoot: folder?.uri.fsPath ?? process.cwd(),
  });
}

function setting<T>(key: string, fallback: T): T {
  return vscode.workspace.getConfiguration('archtrail').get<T>(key, fallback);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
