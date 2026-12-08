import type { DiagramFormat } from '@archtrail/core';
// The viewer's renderers are imported one by one, not from the package: its entry point
// also brings the site generator and the browser that renders Mermaid on a build machine.
// In the editor, Mermaid is drawn by the preview itself.
import { localD2Renderer } from '../../viewer/src/d2.js';
import { drawioRenderer } from '../../viewer/src/drawio.js';
import {
  type DiagramRenderer,
  javaPlantUmlRenderer,
  krokiRenderer,
} from '../../viewer/src/plantuml.js';
import { structurizrRenderer } from '../../viewer/src/structurizr.js';

/** The extension's settings that say how diagrams are drawn. */
export interface RenderSettings {
  plantumlJar: string;
  javaPath: string;
  krokiUrl: string;
  allowPublicServer: boolean;
  d2Path: string;
  /** Directory PlantUML may `!include` files from: the workspace folder. */
  includeRoot: string;
}

/** What draws a diagram: SVG from the extension, or Mermaid code drawn by the preview. */
export type Drawing = { svg: string } | { mermaid: string };

const PUBLIC_SERVERS = ['kroki.io', 'plantuml.com'];

/** Why the settings cannot draw a format, as a message for the user. */
export class SetupError extends Error {}

/**
 * Turns diagrams into drawings with the renderers the settings choose. Renderers are made
 * once per format and kept until the settings change.
 */
export class Renderers {
  readonly #settings: RenderSettings;
  readonly #fetch: typeof fetch | undefined;
  readonly #cache = new Map<DiagramFormat, DiagramRenderer>();

  constructor(settings: RenderSettings, fetchImpl?: typeof fetch) {
    this.#settings = settings;
    this.#fetch = fetchImpl;
  }

  async draw(format: DiagramFormat, code: string): Promise<Drawing> {
    if (format === 'mermaid') return { mermaid: code };
    return { svg: await this.#renderer(format).render(code) };
  }

  #renderer(format: Exclude<DiagramFormat, 'mermaid'>): DiagramRenderer {
    let renderer = this.#cache.get(format);
    if (!renderer) {
      renderer = this.#create(format);
      this.#cache.set(format, renderer);
    }
    return renderer;
  }

  #create(format: Exclude<DiagramFormat, 'mermaid'>): DiagramRenderer {
    switch (format) {
      case 'drawio':
        return drawioRenderer();
      case 'plantuml':
        return this.#plantuml();
      case 'structurizr':
        return structurizrRenderer(this.#plantuml());
      case 'd2':
        return this.#kroki('d2') ?? this.#d2();
    }
  }

  #d2(): DiagramRenderer {
    const bin = this.#settings.d2Path || 'd2';
    const local = localD2Renderer({ binPath: bin });
    return {
      name: local.name,
      render: async (code) => {
        try {
          return await local.render(code);
        } catch (error) {
          // The renderer's own advice is for the command line.
          if (error instanceof Error && error.message.startsWith('D2 is not installed')) {
            throw new SetupError(
              `D2 is not installed (no "${bin}"): install it from https://d2lang.com, set "archtrail.d2Path" to it, or set "archtrail.krokiUrl".`,
            );
          }
          throw error;
        }
      },
    };
  }

  #plantuml(): DiagramRenderer {
    const { plantumlJar, javaPath, includeRoot } = this.#settings;
    if (plantumlJar) {
      return javaPlantUmlRenderer({
        jarPath: plantumlJar,
        javaPath: javaPath || 'java',
        includeRoot,
      });
    }
    const kroki = this.#kroki('plantuml');
    if (kroki) return kroki;
    throw new SetupError(
      'PlantUML needs a renderer: set "archtrail.plantumlJar" to a plantuml.jar (with Java), or "archtrail.krokiUrl" to your Kroki server.',
    );
  }

  #kroki(diagramType: 'plantuml' | 'd2'): DiagramRenderer | undefined {
    const { krokiUrl, allowPublicServer } = this.#settings;
    if (!krokiUrl) return undefined;
    checkServer(krokiUrl, allowPublicServer);
    return krokiRenderer({
      serverUrl: krokiUrl,
      diagramType,
      ...(this.#fetch && { fetch: this.#fetch }),
    });
  }
}

/** Refuses a server that is not a URL, and a public one unless it is allowed. */
export function checkServer(url: string, allowPublic: boolean): void {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new SetupError(`"archtrail.krokiUrl" is not a URL: ${url}`);
  }
  const isPublic = PUBLIC_SERVERS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  if (isPublic && !allowPublic) {
    throw new SetupError(
      `${host} would receive the source of every diagram. Run your own Kroki server, or turn on "archtrail.allowPublicServer".`,
    );
  }
}
