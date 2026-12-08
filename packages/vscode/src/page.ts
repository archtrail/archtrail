import type { DiagramChangeStatus, DiagramMarks } from '@archtrail/core';
import type { Drawing } from './render.js';

/** A drawing for the panel, or why there is none. */
export type Picture = Drawing | { error: string };

/** Messages the extension sends to the panel. */
export type PanelMessage =
  | { type: 'preview'; title: string; picture: Picture }
  | {
      type: 'changes';
      title: string;
      base: string;
      items: ChangeItem[];
    };

/** A changed diagram in the panel: what changed, and the two drawings with their marks. */
export interface ChangeItem {
  title: string;
  status: DiagramChangeStatus;
  lines: string[];
  unsupported?: string;
  before?: { picture: Picture; marks: DiagramMarks };
  after?: { picture: Picture; marks: DiagramMarks };
}

/** The URIs the panel's page loads, as the webview serves them. */
export interface PageAssets {
  /** `webview.cspSource`. */
  cspSource: string;
  script: string;
  mermaid: string;
  style: string;
}

/**
 * The panel's page: an empty frame that draws what the extension posts to it. Only the
 * extension's own scripts run (by nonce); drawings are SVG and Mermaid's strict mode keeps
 * scripts and links in diagrams from running.
 */
export function pageHtml(assets: PageAssets, nonce: string): string {
  const csp = [
    "default-src 'none'",
    `img-src ${assets.cspSource} https: data:`,
    // Mermaid and PlantUML put style attributes and <style> elements in their SVG.
    `style-src ${assets.cspSource} 'unsafe-inline'`,
    `font-src ${assets.cspSource}`,
    `script-src 'nonce-${nonce}'`,
  ].join('; ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${assets.style}">
<title>archtrail</title>
</head>
<body>
<main id="root"><p class="note">Loading…</p></main>
<script nonce="${nonce}" src="${assets.mermaid}"></script>
<script nonce="${nonce}" src="${assets.script}"></script>
</body>
</html>`;
}
