import { access, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  Browser,
  computeExecutablePath,
  detectBrowserPlatform,
  getInstalledBrowsers,
  install,
  resolveBuildId,
} from '@puppeteer/browsers';
import type { Page, Browser as PuppeteerBrowser } from 'puppeteer-core';
import type { DiagramRenderer } from './plantuml.js';

const MERMAID_DIR = dirname(createRequire(import.meta.url).resolve('mermaid/package.json'));

/**
 * The light Redline palette the site draws Mermaid with (viewer.js), for images made at
 * build time: graphite ink on paper, so the red marks of a diff are the only colour.
 */
const REDLINE_THEME = {
  background: '#f7f8f5',
  primaryColor: '#fbfbf9',
  primaryBorderColor: '#1d2124',
  primaryTextColor: '#1d2124',
  secondaryColor: '#eeeeec',
  secondaryBorderColor: '#1d2124',
  tertiaryColor: '#f1f2ef',
  tertiaryBorderColor: '#9aa0a3',
  clusterBkg: '#f2f3f0',
  clusterBorder: '#9aa0a3',
  lineColor: '#61686c',
  textColor: '#1d2124',
  titleColor: '#1d2124',
  edgeLabelBackground: '#f7f8f5',
  actorBkg: '#fbfbf9',
  actorBorder: '#1d2124',
  actorTextColor: '#1d2124',
  actorLineColor: '#9aa0a3',
  signalColor: '#1d2124',
  signalTextColor: '#1d2124',
  labelBoxBkgColor: '#fbfbf9',
  labelBoxBorderColor: '#1d2124',
  noteBkgColor: '#fbfbf9',
  noteBorderColor: '#61686c',
  noteTextColor: '#1d2124',
  sequenceNumberColor: '#fbfbf9',
};

export interface BrowserMermaidOptions {
  /**
   * Chrome, Chromium or Edge to run. Without it, a browser installed on the machine is
   * used, or Chrome Headless Shell is downloaded on first use.
   */
  executablePath?: string;
  /** Where a downloaded browser is kept. @defaultValue `~/.cache/archtrail/browsers` */
  downloadDir?: string;
  /** Told when a browser download starts, so the user knows why the first run is slow. */
  onDownload?: (message: string) => void;
}

/** A renderer that holds a resource, such as a browser, until it is closed. */
export interface ClosableRenderer extends DiagramRenderer {
  close(): Promise<void>;
}

/**
 * Renders Mermaid at build time in a headless browser, with the Mermaid version bundled
 * with the viewer: the same SVG the site shows. Diagrams never leave the machine. The
 * browser starts on the first render; call `close()` when done.
 */
export function browserMermaidRenderer(options: BrowserMermaidOptions = {}): ClosableRenderer {
  let session: Promise<{ browser: PuppeteerBrowser; page: Page }> | undefined;
  // Mermaid renders into the page's DOM: one diagram at a time.
  let queue: Promise<unknown> = Promise.resolve();
  let count = 0;

  const start = async () => {
    const executablePath = await findBrowser(options);
    const { launch } = await import('puppeteer-core');
    const browser = await launch({
      executablePath,
      headless: true,
      // Chrome's sandbox needs user namespaces: it refuses to run as root, the default user
      // in containers, and Docker's seccomp profile blocks it for other users. The image
      // sets ARCHTRAIL_BROWSER_NO_SANDBOX, so it also runs as any user (`docker run -u`).
      args:
        process.getuid?.() === 0 || process.env.ARCHTRAIL_BROWSER_NO_SANDBOX === '1'
          ? ['--no-sandbox']
          : [],
    });
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({
      content: await readFile(join(MERMAID_DIR, 'dist', 'mermaid.min.js'), 'utf8'),
    });
    await page.evaluate((themeVariables) => {
      // biome-ignore lint/suspicious/noExplicitAny: Mermaid is a global inside the page.
      (globalThis as any).mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables,
      });
    }, REDLINE_THEME);
    return { browser, page };
  };

  const renderOnce = async (code: string): Promise<string> => {
    session ??= start();
    const { page } = await session;
    const id = `archtrail-mermaid-${++count}`;
    const result = await page.evaluate(
      async (diagramId, source) => {
        try {
          // biome-ignore lint/suspicious/noExplicitAny: Mermaid is a global inside the page.
          const { svg } = await (globalThis as any).mermaid.render(diagramId, source);
          return { svg: svg as string };
        } catch (error) {
          // Mermaid leaves its error drawing in the page; remove it before the next render.
          // biome-ignore lint/suspicious/noExplicitAny: the page DOM, not typed in Node.
          (globalThis as any).document.getElementById(`d${diagramId}`)?.remove();
          return { error: error instanceof Error ? error.message : String(error) };
        }
      },
      id,
      code,
    );
    if ('error' in result) throw new Error(`Mermaid: ${result.error}`);
    return result.svg;
  };

  return {
    name: 'mermaid-browser',
    cacheKey: async () => `mermaid-browser:${await mermaidVersion()}:redline`,
    render: (code) => {
      const next = queue.then(() => renderOnce(code));
      queue = next.catch(() => {});
      return next;
    },
    close: async () => {
      const current = session;
      session = undefined;
      if (current) await (await current.catch(() => undefined))?.browser.close();
    },
  };
}

async function mermaidVersion(): Promise<string> {
  return JSON.parse(await readFile(join(MERMAID_DIR, 'package.json'), 'utf8')).version;
}

/** Browsers looked for when none is given, per platform. */
const SYSTEM_BROWSERS: Readonly<Record<string, readonly string[]>> = {
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
};

/** Chrome, Chromium or Edge installed in its usual place on this machine, if any. */
export async function systemBrowser(): Promise<string | undefined> {
  for (const path of SYSTEM_BROWSERS[process.platform] ?? []) {
    if (await exists(path)) return path;
  }
  return undefined;
}

/** The browser to run: the one given, one on the machine, or a downloaded one. */
export async function findBrowser(options: BrowserMermaidOptions = {}): Promise<string> {
  if (options.executablePath) return options.executablePath;
  const system = await systemBrowser();
  if (system) return system;

  const platform = detectBrowserPlatform();
  if (!platform) throw new Error(`No browser download for ${process.platform}/${process.arch}.`);
  const browser = Browser.CHROMEHEADLESSSHELL;
  const cacheDir = options.downloadDir ?? join(homedir(), '.cache', 'archtrail', 'browsers');
  // A browser downloaded earlier is used as is, without asking the network for a newer one.
  const installed = (await getInstalledBrowsers({ cacheDir }).catch(() => [])).find(
    (candidate) => candidate.browser === browser && candidate.platform === platform,
  );
  if (installed && (await exists(installed.executablePath))) return installed.executablePath;

  const buildId = await resolveBuildId(browser, platform, 'stable');
  const executablePath = computeExecutablePath({ browser, buildId, cacheDir });
  if (!(await exists(executablePath))) {
    options.onDownload?.(
      `Downloading Chrome Headless Shell ${buildId} to ${cacheDir} to render Mermaid (first use only)`,
    );
    await install({ browser, buildId, cacheDir });
  }
  return executablePath;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
